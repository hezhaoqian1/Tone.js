import "../clock/Transport.js";

import { expect } from "chai";

import { TestAudioBuffer } from "../../../test/helper/compare/TestAudioBuffer.js";
import { ToneOscillatorNode } from "../../source/oscillator/ToneOscillatorNode.js";
import type { TransportInstance } from "../clock/Transport.js";
import { getContext } from "../Global.js";
import { noOp } from "../util/Interface.js";
import type { BaseContext } from "./BaseContext.js";
import { Offline } from "./Offline.js";
import type { OfflineContext } from "./OfflineContext.js";
import { ToneAudioBuffer } from "./ToneAudioBuffer.js";

describe("Offline", () => {
	it("accepts a callback and a duration", () => {
		return Offline(noOp, 0.01);
	});

	it("returns a promise", () => {
		const ret = Offline(noOp, 0.01);
		expect(ret).to.have.property("then");
		return ret;
	});

	it("generates a buffer", async () => {
		const buffer = await Offline(noOp, 0.01);
		expect(buffer).to.be.instanceOf(ToneAudioBuffer);
	});

	it("silent by default", async () => {
		const buffer = await Offline(noOp, 0.01, 1);
		const isSilent = buffer.toArray().every((sample) => sample === 0);
		expect(isSilent).to.equal(true);
	});

	it("records the master output", async () => {
		const buffer = await Offline(() => {
			new ToneOscillatorNode().toDestination().start();
		}, 0.01);
		const testBuff = new TestAudioBuffer(buffer.get() as AudioBuffer);
		expect(testBuff.isSilent()).is.equal(false);
	});

	it("returning a promise defers the rendering till the promise resolves", async () => {
		let wasInvoked = false;
		const buffer = await Offline(() => {
			new ToneOscillatorNode().toDestination().start();
			return new Promise((done) => {
				setTimeout(done, 100);
			}).then(() => {
				wasInvoked = true;
			});
		}, 0.01);
		const testBuff = new TestAudioBuffer(buffer.get() as AudioBuffer);
		expect(wasInvoked).is.equal(true);
		expect(testBuff.isSilent()).to.equal(false);
	});

	it("can schedule specific timing outputs", async () => {
		const buffer = await Offline(() => {
			new ToneOscillatorNode().toDestination().start(0.05);
		}, 0.1);
		const testBuff = new TestAudioBuffer(buffer.get() as AudioBuffer);
		expect(testBuff.getTimeOfFirstSound()).to.be.closeTo(0.05, 0.0001);
	});

	it("nodes created in transport scheduleRepeat callbacks use the offline context", async () => {
		// Addresses #781
		// When transport callbacks fire during offline rendering, any nodes
		// created inside them must use the offline context.
		const buffer = await Offline(
			({ transport }) => {
				transport.scheduleRepeat((time) => {
					new ToneOscillatorNode().toDestination().start(time);
				}, 0.1);
				transport.start(0);
			},
			0.5,
			1
		);
		const testBuff = new TestAudioBuffer(buffer.get() as AudioBuffer);
		expect(testBuff.isSilent()).to.equal(false);
	});

	it("restores original context before rendering completes and disposes OfflineContext afterward", async () => {
		const original = getContext();
		let offlineCtx!: OfflineContext;
		let transport!: TransportInstance;
		let ctxWhileRendering: BaseContext | undefined;
		await Offline((ctx) => {
			offlineCtx = ctx;
			transport = ctx.transport;
			expect(getContext()).to.equal(ctx);
			const origRender = ctx.render.bind(ctx);
			ctx.render = async (asynchronous) => {
				const check = Promise.resolve().then(() => {
					ctxWhileRendering = getContext();
				});
				const res = await origRender(asynchronous);
				await check;
				return res;
			};
		}, 0.05);
		expect(ctxWhileRendering).to.equal(original);
		expect(getContext()).to.equal(original);
		expect(offlineCtx.disposed).to.be.true;
		expect(transport.disposed).to.be.true;
	});

	it("restores original context and disposes OfflineContext when callback rejects", async () => {
		const original = getContext();
		let offlineCtx!: OfflineContext;
		let threw = false;
		try {
			await Offline(async (ctx) => {
				offlineCtx = ctx;
				ctx.transport;
				throw new Error("callback failure");
			}, 0.05);
		} catch {
			threw = true;
		}
		expect(threw).to.be.true;
		expect(getContext()).to.equal(original);
		expect(offlineCtx.disposed).to.be.true;
	});

	it("restores original context and disposes OfflineContext when a tick callback throws", async () => {
		const originalContext = getContext();
		let offlineCtx!: OfflineContext;
		let caughtError: unknown;
		try {
			await Offline((context) => {
				offlineCtx = context;
				context.setTimeout(() => {
					throw new Error("tick boom");
				}, 0.01);
			}, 0.05);
		} catch (err) {
			caughtError = err;
		}
		expect(caughtError).to.be.instanceOf(Error);
		expect((caughtError as Error).message).to.equal("tick boom");
		expect(getContext()).to.equal(originalContext);
		expect(getContext().disposed).to.be.false;
		expect(offlineCtx.disposed).to.be.true;
	});
});
