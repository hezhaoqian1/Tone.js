import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { FeedbackCombFilter } from "../component/filter/FeedbackCombFilter.js";
import { Context } from "../core/context/Context.js";
import { OfflineContext } from "../core/context/OfflineContext.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { BitCrusher } from "./BitCrusher.js";

describe("BitCrusher", () => {
	BasicTests(BitCrusher);
	EffectTests(BitCrusher);

	context("API", () => {
		it("matches a file", () => {
			return CompareToFile(
				() => {
					const crusher = new BitCrusher({ bits: 4 }).toDestination();
					const osc = new Oscillator(110).connect(crusher);
					osc.start(0);
				},
				"bitCrusher.wav",
				0.01
			);
		});

		it("can pass in options in the constructor", () => {
			const crusher = new BitCrusher({
				bits: 3,
			});
			expect(crusher.bits.value).to.equal(3);
			crusher.dispose();
		});

		it("can get/set the options", () => {
			const crusher = new BitCrusher(4);
			expect(crusher.bits.value).to.equal(4);
			crusher.set({
				bits: 5,
			});
			expect(crusher.get().bits).to.equal(5);
			crusher.dispose();
		});
	});

	it("should be usable with the FeedbackCombFilter", (done) => {
		new BitCrusher(4);
		new FeedbackCombFilter();

		const handle = setTimeout(() => {
			window.onunhandledrejection = null;
			done();
		}, 100);

		window.onunhandledrejection = (event) => {
			done(event.reason);
			clearTimeout(handle);
		};
	});

	it("creates and revokes a single worklet Blob URL per context across multiple worklet nodes", async () => {
		const ctx = new OfflineContext(1, 0.05, 44100);
		let crusher: BitCrusher | undefined;
		let comb: FeedbackCombFilter | undefined;
		try {
			const createSpy = sinon.spy(URL, "createObjectURL");
			const revokeSpy = sinon.spy(URL, "revokeObjectURL");
			const addSpy = sinon.spy(ctx, "addAudioWorkletModule");
			crusher = new BitCrusher({ context: ctx, bits: 4 }).toDestination();
			comb = new FeedbackCombFilter({ context: ctx }).toDestination();
			const buffer = await ctx.render(false);
			buffer.dispose();
			const createdUrls = createSpy
				.getCalls()
				.map((call) => call.returnValue);
			const revokedUrls = revokeSpy
				.getCalls()
				.map((call) => call.args[0]);
			const toneBlobCalls = createSpy
				.getCalls()
				.filter(
					(call) =>
						call.args[0] instanceof Blob &&
						call.args[0].type === "text/javascript"
				);
			expect(addSpy.callCount).to.equal(1);
			const toneBlobUrl = addSpy.firstCall.args[0];
			expect(createdUrls).to.include(toneBlobUrl);
			expect(revokedUrls).to.include(toneBlobUrl);
			expect(toneBlobCalls.length).to.equal(1);
			expect(revokeSpy.callCount).to.equal(createSpy.callCount);
			expect(new Set(revokedUrls)).to.deep.equal(new Set(createdUrls));
		} finally {
			sinon.restore();
			crusher?.dispose();
			comb?.dispose();
			await ctx.close();
			ctx.dispose();
		}
	});

	it("revokes the Blob URL and allows clean retry when worklet module loading rejects", async () => {
		const ctx = new OfflineContext(1, 0.05, 44100);
		const unhandled: unknown[] = [];
		const onUnhandled = (event: PromiseRejectionEvent) => {
			unhandled.push(event.reason);
		};
		window.addEventListener("unhandledrejection", onUnhandled);
		let first: BitCrusher | undefined;
		let second: BitCrusher | undefined;
		let osc: Oscillator | undefined;
		try {
			const createSpy = sinon.spy(URL, "createObjectURL");
			const revokeSpy = sinon.spy(URL, "revokeObjectURL");
			const addStub = sinon
				.stub(ctx, "addAudioWorkletModule")
				.rejects(new Error("worklet load failed"));

			first = new BitCrusher({ context: ctx, bits: 4 });
			await new Promise((resolve) => setTimeout(resolve, 20));

			expect(unhandled.length).to.equal(0);
			expect(createSpy.callCount).to.equal(1);
			expect(revokeSpy.callCount).to.equal(1);
			const firstBlobUrl = addStub.firstCall.args[0];
			expect(revokeSpy.firstCall.args[0]).to.equal(firstBlobUrl);

			addStub.restore();
			first.dispose();
			first = undefined;

			const retryAddSpy = sinon.spy(ctx, "addAudioWorkletModule");
			second = new BitCrusher({ context: ctx, bits: 4 }).toDestination();
			osc = new Oscillator({ context: ctx, frequency: 220 })
				.connect(second)
				.start(0);
			const buffer = await ctx.render(false);
			try {
				const samples = buffer.getChannelData(0);
				let peak = 0;
				for (let i = 0; i < samples.length; i++) {
					const a = Math.abs(samples[i]);
					if (a > peak) {
						peak = a;
					}
				}
				expect(peak).to.be.greaterThan(0.05);

				const steadyStart = Math.floor(samples.length * 0.2);
				const quantizedLevels = new Set<number>();
				for (let i = steadyStart; i < samples.length; i++) {
					quantizedLevels.add(Math.round(samples[i] * 1e4));
				}
				expect(quantizedLevels.size).to.be.at.least(3);
				expect(quantizedLevels.size).to.be.at.most(25);
			} finally {
				buffer.dispose();
			}
			expect(retryAddSpy.callCount).to.equal(1);
			const retryBlobUrl = retryAddSpy.firstCall.args[0];
			expect(retryBlobUrl).to.not.equal(firstBlobUrl);
			const createdUrls = createSpy
				.getCalls()
				.map((call) => call.returnValue);
			const revokedUrls = revokeSpy
				.getCalls()
				.map((call) => call.args[0]);
			expect(createdUrls).to.include(retryBlobUrl);
			expect(revokedUrls).to.include(retryBlobUrl);
			expect(revokeSpy.callCount).to.equal(createSpy.callCount);
			expect(new Set(revokedUrls)).to.deep.equal(new Set(createdUrls));
			expect(unhandled.length).to.equal(0);
		} finally {
			window.removeEventListener("unhandledrejection", onUnhandled);
			sinon.restore();
			osc?.dispose();
			first?.dispose();
			second?.dispose();
			await ctx.close();
			ctx.dispose();
		}
	});

	it("avoids unhandled rejections and recovers when rawContext.audioWorklet.addModule rejects", async () => {
		const ctx = new OfflineContext(1, 0.05, 44100);
		const unhandled: unknown[] = [];
		const onUnhandled = (event: PromiseRejectionEvent) => {
			unhandled.push(event.reason);
		};
		window.addEventListener("unhandledrejection", onUnhandled);
		let first: BitCrusher | undefined;
		let second: BitCrusher | undefined;
		let osc: Oscillator | undefined;
		try {
			const createSpy = sinon.spy(URL, "createObjectURL");
			const revokeSpy = sinon.spy(URL, "revokeObjectURL");
			const rawAddStub = sinon
				.stub(ctx.rawContext.audioWorklet, "addModule")
				.rejects(new Error("raw audioWorklet addModule failed"));

			first = new BitCrusher({ context: ctx, bits: 4 });
			await new Promise((resolve) => setTimeout(resolve, 20));

			expect(unhandled.length).to.equal(0);
			expect(rawAddStub.callCount).to.equal(1);
			expect(createSpy.callCount).to.equal(1);
			expect(revokeSpy.callCount).to.equal(1);
			const firstBlobUrl = rawAddStub.firstCall.args[0];
			expect(revokeSpy.firstCall.args[0]).to.equal(firstBlobUrl);

			rawAddStub.restore();
			first.dispose();
			first = undefined;

			const retryAddSpy = sinon.spy(ctx, "addAudioWorkletModule");
			second = new BitCrusher({ context: ctx, bits: 4 }).toDestination();
			osc = new Oscillator({ context: ctx, frequency: 220 })
				.connect(second)
				.start(0);
			const buffer = await ctx.render(false);
			try {
				const samples = buffer.getChannelData(0);
				let peak = 0;
				for (let i = 0; i < samples.length; i++) {
					const a = Math.abs(samples[i]);
					if (a > peak) {
						peak = a;
					}
				}
				expect(peak).to.be.greaterThan(0.05);

				const steadyStart = Math.floor(samples.length * 0.2);
				const quantizedLevels = new Set<number>();
				for (let i = steadyStart; i < samples.length; i++) {
					quantizedLevels.add(Math.round(samples[i] * 1e4));
				}
				expect(quantizedLevels.size).to.be.at.least(3);
				expect(quantizedLevels.size).to.be.at.most(25);
			} finally {
				buffer.dispose();
			}
			expect(retryAddSpy.callCount).to.equal(1);
			const retryBlobUrl = retryAddSpy.firstCall.args[0];
			expect(retryBlobUrl).to.not.equal(firstBlobUrl);
			const createdUrls = createSpy
				.getCalls()
				.map((call) => call.returnValue);
			const revokedUrls = revokeSpy
				.getCalls()
				.map((call) => call.args[0]);
			expect(createdUrls).to.include(retryBlobUrl);
			expect(revokedUrls).to.include(retryBlobUrl);
			expect(revokeSpy.callCount).to.equal(createSpy.callCount);
			expect(new Set(revokedUrls)).to.deep.equal(new Set(createdUrls));
			expect(unhandled.length).to.equal(0);
		} finally {
			window.removeEventListener("unhandledrejection", onUnhandled);
			sinon.restore();
			osc?.dispose();
			first?.dispose();
			second?.dispose();
			await ctx.close();
			ctx.dispose();
		}
	});

	it("clears onprocessorerror and posts dispose only once on double dispose", async () => {
		const ctx = new OfflineContext(1, 0.05, 44100);
		let crusher: BitCrusher | undefined;
		try {
			const createWorkletSpy = sinon.spy(ctx, "createAudioWorkletNode");
			crusher = new BitCrusher({ context: ctx, bits: 4 }).toDestination();
			const buffer = await ctx.render(false);
			buffer.dispose();

			expect(createWorkletSpy.callCount).to.equal(1);
			const workletNode = createWorkletSpy.firstCall.returnValue;
			expect(workletNode.onprocessorerror).to.be.a("function");
			const postMessageSpy = sinon.spy(workletNode.port, "postMessage");

			crusher.dispose();
			expect(crusher.disposed).to.be.true;
			expect(workletNode.onprocessorerror).to.equal(null);
			expect(postMessageSpy.callCount).to.equal(1);
			expect(postMessageSpy.firstCall.args[0]).to.equal("dispose");

			crusher.dispose();
			expect(workletNode.onprocessorerror).to.equal(null);
			expect(postMessageSpy.callCount).to.equal(1);
		} finally {
			sinon.restore();
			crusher?.dispose();
			await ctx.close();
			ctx.dispose();
		}
	});

	it("causes no unhandled rejection when the context is disposed before worklet loading settles", async () => {
		const ctx = new Context();
		const unhandled: unknown[] = [];
		const onUnhandled = (event: PromiseRejectionEvent) => {
			unhandled.push(event.reason);
		};
		window.addEventListener("unhandledrejection", onUnhandled);
		let crusher: BitCrusher | undefined;
		try {
			let resolveModule!: () => void;
			const modulePromise = new Promise<void>((resolve) => {
				resolveModule = resolve;
			});
			sinon.stub(ctx, "addAudioWorkletModule").returns(modulePromise);
			const createWorkletSpy = sinon.spy(ctx, "createAudioWorkletNode");

			crusher = new BitCrusher({ context: ctx, bits: 4 });
			ctx.dispose();
			await ctx.close();

			resolveModule();
			await new Promise((resolve) => setTimeout(resolve, 20));

			expect(createWorkletSpy.callCount).to.equal(0);
			expect(unhandled.length).to.equal(0);
		} finally {
			window.removeEventListener("unhandledrejection", onUnhandled);
			sinon.restore();
			crusher?.dispose();
			ctx.dispose();
			await ctx.close();
		}
	});

	it("causes no unhandled rejection if createAudioWorkletNode throws when workletPromise resolves", async () => {
		const ctx = new OfflineContext(1, 0.05, 44100);
		const unhandled: unknown[] = [];
		const onUnhandled = (event: PromiseRejectionEvent) => {
			unhandled.push(event.reason);
		};
		window.addEventListener("unhandledrejection", onUnhandled);
		let crusher: BitCrusher | undefined;
		try {
			sinon.stub(ctx, "addAudioWorkletModule").resolves();
			const createStub = sinon
				.stub(ctx, "createAudioWorkletNode")
				.throws(new Error("context closed mid-flight"));

			crusher = new BitCrusher({ context: ctx, bits: 4 });
			await new Promise((resolve) => setTimeout(resolve, 20));

			expect(createStub.callCount).to.equal(1);
			expect(unhandled.length).to.equal(0);
		} finally {
			window.removeEventListener("unhandledrejection", onUnhandled);
			sinon.restore();
			crusher?.dispose();
			await ctx.close();
			ctx.dispose();
		}
	});
});
