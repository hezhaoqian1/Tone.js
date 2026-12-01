import "../clock/Transport.js";

import { expect } from "chai";

import { TestAudioBuffer } from "../../../test/helper/compare/TestAudioBuffer.js";
import { ToneOscillatorNode } from "../../source/oscillator/ToneOscillatorNode.js";
import type { TransportInstance } from "../clock/Transport.js";
import { getContext, setContext } from "../Global.js";
import { noOp } from "../util/Interface.js";
import type { BaseContext } from "./BaseContext.js";
import { Context } from "./Context.js";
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

	it("restores original context synchronously for sync callbacks and handles concurrent Promise.all sync renders", async () => {
		const original = getContext();
		let syncPromise: Promise<ToneAudioBuffer> | undefined;
		let syncPromise2: Promise<ToneAudioBuffer> | undefined;
		try {
			syncPromise = Offline(
				({ transport }) => {
					transport.scheduleRepeat((time) => {
						new ToneOscillatorNode().toDestination().start(time);
					}, 0.02);
					transport.start(0);
				},
				0.05,
				1,
				22050
			);
			expect(getContext()).to.equal(original);

			let secondRate = 0;
			syncPromise2 = Offline((ctx) => {
				secondRate = ctx.sampleRate;
				new ToneOscillatorNode().toDestination().start(0);
			}, 0.05);
			expect(getContext()).to.equal(original);
			expect(secondRate).to.equal(original.sampleRate);

			const [buf1, buf2] = await Promise.all([syncPromise, syncPromise2]);
			expect(new TestAudioBuffer(buf1.get() as AudioBuffer).isSilent()).to
				.be.false;
			expect(new TestAudioBuffer(buf2.get() as AudioBuffer).isSilent()).to
				.be.false;
			expect(getContext()).to.equal(original);
			expect(getContext().disposed).to.be.false;
		} finally {
			await Promise.allSettled([syncPromise, syncPromise2]);
			setContext(original);
		}
	});

	it("handles concurrent async Offline calls finishing out-of-order without leaking a disposed context", async () => {
		const original = getContext();
		let resolveFirst!: () => void;
		let resolveSecond!: () => void;
		let secondCtx!: OfflineContext;
		let first: Promise<ToneAudioBuffer> | undefined;
		let second: Promise<ToneAudioBuffer> | undefined;
		try {
			const firstGate = new Promise<void>((resolve) => {
				resolveFirst = resolve;
			});
			const secondGate = new Promise<void>((resolve) => {
				resolveSecond = resolve;
			});
			first = Offline(async (ctx) => {
				new ToneOscillatorNode({ context: ctx })
					.toDestination()
					.start(0);
				await firstGate;
			}, 0.05);
			second = Offline(async (ctx) => {
				secondCtx = ctx;
				new ToneOscillatorNode({ context: ctx })
					.toDestination()
					.start(0);
				await secondGate;
			}, 0.05);

			// Finish first BEFORE second (out-of-order relative to stack)
			resolveFirst();
			await first;
			expect(getContext()).to.equal(secondCtx);

			resolveSecond();
			await second;
			expect(getContext()).to.equal(original);
			expect(getContext().disposed).to.be.false;
		} finally {
			resolveFirst?.();
			resolveSecond?.();
			await Promise.allSettled([first, second]);
			setContext(original);
		}
	});

	it("preserves explicit external setContext() made while an async Offline callback is suspended", async () => {
		const original = getContext();
		const customCtx = new Context();
		let releaseAsync!: () => void;
		let pending: Promise<ToneAudioBuffer> | undefined;
		try {
			const asyncGate = new Promise<void>((resolve) => {
				releaseAsync = resolve;
			});
			pending = Offline(async () => {
				await asyncGate;
			}, 0.02);
			setContext(customCtx);
			releaseAsync();
			await pending;
			expect(getContext()).to.equal(customCtx);
		} finally {
			releaseAsync?.();
			await Promise.allSettled([pending]);
			setContext(original);
			customCtx.dispose();
			await customCtx.close();
		}
	});

	it("restores outer OfflineContext for nested Offline calls", async () => {
		const original = getContext();
		let ctxAfterNested: BaseContext | undefined;
		let outerCtx!: OfflineContext;
		try {
			await Offline(async (ctx) => {
				outerCtx = ctx;
				await Offline(() => {
					new ToneOscillatorNode().toDestination().start(0);
				}, 0.02);
				ctxAfterNested = getContext();
			}, 0.05);
			expect(ctxAfterNested).to.equal(outerCtx);
			expect(getContext()).to.equal(original);
		} finally {
			setContext(original);
		}
	});

	it("restores context synchronously on synchronous callback throw and rejects cleanly on invalid arguments", async () => {
		const original = getContext();
		let syncOfflineCtx!: OfflineContext;
		try {
			const rejected = Offline((ctx) => {
				syncOfflineCtx = ctx;
				throw new Error("sync boom");
			}, 0.05);
			expect(getContext()).to.equal(original);
			let syncCaught: unknown;
			try {
				await rejected;
			} catch (err) {
				syncCaught = err;
			}
			expect(syncCaught).to.be.instanceOf(Error);
			expect((syncCaught as Error).message).to.equal("sync boom");
			expect(syncOfflineCtx.disposed).to.be.true;
			expect(getContext()).to.equal(original);

			// Invalid constructor arguments reject asynchronously without clobbering getContext()
			const badPromise = Offline(noOp, 0);
			expect(getContext()).to.equal(original);
			let badCaught = false;
			try {
				await badPromise;
			} catch {
				badCaught = true;
			}
			expect(badCaught).to.be.true;
			expect(getContext()).to.equal(original);
		} finally {
			setContext(original);
		}
	});
});
