import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { Offline } from "../../test/helper/Offline.js";
import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { OfflineContext } from "../core/context/OfflineContext.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { Reverb } from "./Reverb.js";

describe("Reverb", () => {
	BasicTests(Reverb);

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const reverb = new Reverb({
				decay: 2,
				preDelay: 0.1,
			});
			expect(reverb.decay).to.be.closeTo(2, 0.001);
			expect(reverb.preDelay).to.be.closeTo(0.1, 0.001);
			reverb.dispose();
		});

		it("can get/set values", () => {
			const reverb = new Reverb();
			reverb.decay = 0.5;
			expect(reverb.decay).to.be.closeTo(0.5, 0.001);
			reverb.preDelay = 0.05;
			expect(reverb.preDelay).to.be.closeTo(0.05, 0.001);
			reverb.dispose();
		});

		it("can get/set the options", () => {
			const reverb = new Reverb();
			reverb.set({
				decay: 0.4,
			});
			expect(reverb.get().decay).to.be.closeTo(0.4, 0.001);
			reverb.dispose();
		});

		it("can generate an IR", async () => {
			const reverb = new Reverb();
			const promise = reverb.generate();
			expect(promise).to.have.property("then");
			await promise;
			reverb.dispose();
		});

		it.skip("is silent before the reverb is generated", async () => {
			const buffer = await Offline(() => {
				const osc = new Oscillator();
				osc.start(0).stop(0.1);
				const reverb = new Reverb(0.2).toDestination();
				osc.connect(reverb);
			});
			expect(buffer.isSilent()).to.be.true;
		});

		it("passes audio from input to output", async () => {
			const buffer = await Offline(async () => {
				const osc = new Oscillator();
				osc.start(0).stop(0.1);
				const reverb = new Reverb(0.2).toDestination();
				osc.connect(reverb);
				await reverb.ready;
			}, 0.3);
			expect(buffer.getRmsAtTime(0.05)).to.be.greaterThan(0);
			expect(buffer.getRmsAtTime(0.1)).to.be.greaterThan(0);
			expect(buffer.getRmsAtTime(0.2)).to.be.greaterThan(0);
		});

		it("parses number from string in input", () => {
			// @ts-ignore
			const reverb = new Reverb("1");
			expect(reverb.decay).to.equal(1);
			reverb.dispose();
		});

		it("throws an error with invalid input", () => {
			expect(
				() =>
					new Reverb({
						decay: 0,
						preDelay: -1,
					})
			).to.throw(Error);
		});

		it("sets _convolver.buffer before ready resolves when fast decay follows slow decay, ignores stale completions, and disposes temporary OfflineContext", async () => {
			const disposeSpy = sinon.spy(OfflineContext.prototype, "dispose");
			const rev = new Reverb(2.5);
			try {
				const first = rev.ready;
				rev.decay = 0.05;
				await rev.ready;

				const convolver = (
					rev as unknown as { _convolver: ConvolverNode }
				)._convolver;
				expect(convolver.buffer).to.not.be.null;
				expect(
					(convolver.buffer as AudioBuffer).duration
				).to.be.closeTo(0.06, 0.005);

				await first;
				expect(convolver.buffer).to.not.be.null;
				expect(
					(convolver.buffer as AudioBuffer).duration
				).to.be.closeTo(0.06, 0.005);
				expect(disposeSpy.callCount).to.be.at.least(2);
			} finally {
				rev.dispose();
				sinon.restore();
			}
		});

		it("does not assign _convolver.buffer after dispose", async () => {
			const rev = new Reverb(0.2);
			const readyPromise = rev.ready;
			rev.dispose();
			await readyPromise;
			const convolver = (rev as unknown as { _convolver: ConvolverNode })
				._convolver;
			expect(convolver.buffer).to.be.null;
		});

		it("rejects non-finite decay and preDelay at 0 BPM without corrupting state or unhandled rejections", async () => {
			const ctx = new OfflineContext(2, 0.1, 44100);
			ctx.transport.bpm.value = 0;
			let reverb: Reverb | undefined;
			const unhandled: unknown[] = [];
			const onUnhandledRejection = (event: PromiseRejectionEvent) => {
				unhandled.push(event.reason);
			};
			window.addEventListener("unhandledrejection", onUnhandledRejection);
			try {
				expect(
					() =>
						new Reverb({
							context: ctx,
							decay: "4n" as unknown as number,
						})
				).to.throw(RangeError);
				expect(
					() =>
						new Reverb({
							context: ctx,
							decay: Infinity,
						})
				).to.throw(RangeError);
				expect(
					() =>
						new Reverb({
							context: ctx,
							decay: 0.2,
							preDelay: "4n" as unknown as number,
						})
				).to.throw(RangeError);
				expect(
					() =>
						new Reverb({
							context: ctx,
							decay: 0.2,
							preDelay: Infinity,
						})
				).to.throw(RangeError);
				expect(
					() =>
						new Reverb({
							context: ctx,
							decay: 1e305,
						})
				).to.throw(RangeError);
				expect(
					() =>
						new Reverb({
							context: ctx,
							decay: 3e303,
							preDelay: 3e303,
						})
				).to.throw(RangeError);

				const validReverb = new Reverb({
					context: ctx,
					decay: 0.2,
					preDelay: 0.02,
				});
				reverb = validReverb;
				await validReverb.ready;

				expect(() => {
					validReverb.decay = "4n";
				}).to.throw(RangeError);
				expect(() => {
					validReverb.decay = Infinity;
				}).to.throw(RangeError);
				expect(() => {
					validReverb.decay = 1e305;
				}).to.throw(RangeError);
				expect(validReverb.decay).to.equal(0.2);

				expect(() => {
					validReverb.preDelay = "4n";
				}).to.throw(RangeError);
				expect(() => {
					validReverb.preDelay = Infinity;
				}).to.throw(RangeError);
				expect(() => {
					validReverb.preDelay = 1e305;
				}).to.throw(RangeError);
				expect(validReverb.preDelay).to.equal(0.02);

				const generated = await validReverb.generate();
				expect(generated === validReverb).to.be.true;
				await validReverb.ready;
				const convolver = (
					validReverb as unknown as { _convolver: ConvolverNode }
				)._convolver;
				expect(convolver.buffer !== null).to.be.true;
				expect(
					(convolver.buffer as AudioBuffer).duration
				).to.be.closeTo(0.22, 0.005);

				await new Promise((resolve) => setTimeout(resolve, 0));
				expect(unhandled.length).to.equal(0);
			} finally {
				window.removeEventListener(
					"unhandledrejection",
					onUnhandledRejection
				);
				reverb?.dispose();
				ctx.dispose();
			}
		});

		it("disposes inherited Effect resources without leaking statechange listeners when constructor throws", async () => {
			const rawContext = createAudioContext();
			await rawContext.suspend();
			const suspendedCtx = new Context(rawContext);
			const createConstantSourceSpy = sinon.spy(
				suspendedCtx,
				"createConstantSource"
			);
			try {
				expect(suspendedCtx.state).to.equal("suspended");
				const listenerCount = () =>
					(
						suspendedCtx as unknown as {
							_events?: { statechange?: unknown[] };
						}
					)._events?.statechange?.length ?? 0;

				expect(listenerCount()).to.equal(0);
				expect(
					() =>
						new Reverb({
							context: suspendedCtx,
							decay: 0,
						})
				).to.throw(RangeError);
				expect(listenerCount()).to.equal(0);

				expect(
					() =>
						new Reverb({
							context: suspendedCtx,
							decay: Infinity,
						})
				).to.throw(RangeError);
				expect(listenerCount()).to.equal(0);

				expect(
					() =>
						new Reverb({
							context: suspendedCtx,
							preDelay: -1,
						})
				).to.throw(RangeError);
				expect(listenerCount()).to.equal(0);

				await suspendedCtx.resume();
				expect(createConstantSourceSpy.callCount).to.equal(0);
			} finally {
				createConstantSourceSpy.restore();
				await suspendedCtx.close();
				suspendedCtx.dispose();
			}
		});

		it("treats decay, preDelay, and generate as no-ops after dispose without creating an OfflineContext", async () => {
			const reverb = new Reverb({
				decay: 0.05,
				preDelay: 0.01,
			});
			let renderSpy: sinon.SinonSpy | undefined;
			let disposeSpy: sinon.SinonSpy | undefined;
			try {
				await reverb.ready;
				reverb.dispose();

				renderSpy = sinon.spy(OfflineContext.prototype, "render");
				disposeSpy = sinon.spy(OfflineContext.prototype, "dispose");

				reverb.decay = 20;
				reverb.preDelay = 1;
				expect(reverb.decay).to.equal(0.05);
				expect(reverb.preDelay).to.equal(0.01);

				const result = await reverb.generate();
				expect(result === reverb).to.be.true;
				await reverb.ready;

				expect(renderSpy.callCount).to.equal(0);
				expect(disposeSpy.callCount).to.equal(0);
			} finally {
				renderSpy?.restore();
				disposeSpy?.restore();
				reverb.dispose();
			}
		});
	});
});
