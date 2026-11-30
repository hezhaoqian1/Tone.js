import { expect } from "chai";

import { ConstantOutput } from "../../../test/helper/ConstantOutput.js";
import { Offline } from "../../../test/helper/Offline.js";
import { TransportInstance } from "../clock/Transport.js";
import { getContext } from "../Global.js";
import { DrawInstance } from "../util/Draw.js";
import { createAudioContext } from "./AudioContext.js";
import { Context } from "./Context.js";
import { DestinationInstance } from "./Destination.js";
import { ListenerInstance } from "./Listener.js";
import { OfflineContext } from "./OfflineContext.js";
import { connect } from "./ToneAudioNode.js";

describe("Context", () => {
	it("creates and disposes the classes attached to the context", async () => {
		const ac = createAudioContext();
		const context = new Context(ac);
		const ctxDest = context.destination;
		const ctxDraw = context.draw;
		const ctxTransport = context.transport;
		const ctxListener = context.listener;
		expect(context.destination).is.instanceOf(DestinationInstance);
		expect(context.draw).is.instanceOf(DrawInstance);
		expect(context.listener).is.instanceOf(ListenerInstance);
		await context.close();
		expect(ctxDest.disposed).to.be.true;
		expect(ctxDraw.disposed).to.be.true;
		expect(ctxTransport.disposed).to.be.true;
		expect(ctxListener.disposed).to.be.true;
		context.dispose();
	});

	it("synchronously disposes attached submodules on dispose() and resolves close() cleanly", async () => {
		const ac = createAudioContext();
		const context = new Context(ac);
		const ctxDest = context.destination;
		const ctxDraw = context.draw;
		const ctxTransport = context.transport;
		const ctxListener = context.listener;
		expect(ctxDest.disposed).to.be.false;
		expect(ctxDraw.disposed).to.be.false;
		expect(ctxTransport.disposed).to.be.false;
		expect(ctxListener.disposed).to.be.false;
		context.dispose();
		expect(context.disposed).to.be.true;
		expect(ctxDest.disposed).to.be.true;
		expect(ctxDraw.disposed).to.be.true;
		expect(ctxTransport.disposed).to.be.true;
		expect(ctxListener.disposed).to.be.true;
		await context.close();
	});

	it("disposes submodules and avoids unhandled rejections if rawContext.close() rejects on dispose()", async () => {
		const ac = createAudioContext();
		const origClose = ac.close.bind(ac);
		const unhandled: unknown[] = [];
		const onUnhandled = (event: PromiseRejectionEvent) => {
			unhandled.push(event.reason);
		};
		window.addEventListener("unhandledrejection", onUnhandled);
		try {
			ac.close = () => Promise.reject(new Error("close boom"));
			const context = new Context(ac);
			const ctxDest = context.destination;
			const ctxDraw = context.draw;
			const ctxTransport = context.transport;
			const ctxListener = context.listener;

			context.dispose();
			expect(ctxDest.disposed).to.be.true;
			expect(ctxDraw.disposed).to.be.true;
			expect(ctxTransport.disposed).to.be.true;
			expect(ctxListener.disposed).to.be.true;

			await new Promise((resolve) => setTimeout(resolve, 20));
			expect(unhandled.length).to.equal(0);
			await context.close();
		} finally {
			window.removeEventListener("unhandledrejection", onUnhandled);
			ac.close = origClose;
			if (ac.state !== "closed") {
				await origClose();
			}
		}
	});

	it("disposes submodules in close() finally even when rawContext.close() rejects", async () => {
		const ac = createAudioContext();
		const origClose = ac.close.bind(ac);
		let context: Context | undefined;
		try {
			ac.close = () => Promise.reject(new Error("close failure"));
			context = new Context(ac);
			const ctxDest = context.destination;
			const ctxDraw = context.draw;
			const ctxTransport = context.transport;
			const ctxListener = context.listener;

			let caughtError: unknown;
			try {
				await context.close();
			} catch (err) {
				caughtError = err;
			}
			expect(caughtError).to.be.instanceOf(Error);
			expect((caughtError as Error).message).to.equal("close failure");
			expect(ctxDest.disposed).to.be.true;
			expect(ctxDraw.disposed).to.be.true;
			expect(ctxTransport.disposed).to.be.true;
			expect(ctxListener.disposed).to.be.true;
		} finally {
			ac.close = origClose;
			context?.dispose();
			if (ac.state !== "closed") {
				await origClose();
			}
		}
	});

	context("AudioContext", () => {
		it("extends the AudioContext methods", () => {
			const ctx = new Context(createAudioContext());
			expect(ctx).to.have.property("createGain");
			expect(ctx.createGain()).to.have.property("gain");
			expect(ctx).to.have.property("createOscillator");
			expect(ctx.createOscillator()).to.be.have.property("frequency");
			expect(ctx).to.have.property("createDelay");
			expect(ctx.createDelay()).to.be.have.property("delayTime");
			expect(ctx).to.have.property("createConstantSource");
			ctx.dispose();
			return ctx.close();
		});

		it("can be stringified", () => {
			const ctx = new Context(createAudioContext());
			expect(JSON.stringify(ctx)).to.equal("{}");
			ctx.dispose();
			return ctx.close();
		});

		it("clock is running", (done) => {
			const interval = setInterval(() => {
				if (getContext().currentTime > 0.5) {
					clearInterval(interval);
					done();
				}
			}, 20);
		});

		it("has a rawContext", () => {
			const ctx = new Context(createAudioContext());
			expect(ctx.rawContext).has.property("destination");
			expect(ctx.rawContext).has.property("sampleRate");
			ctx.dispose();
			return ctx.close();
		});

		it("can be constructed with an options object", () => {
			const ctx = new Context({
				clockSource: "timeout",
				latencyHint: "playback",
				lookAhead: 0.2,
				updateInterval: 0.1,
				sampleRate: 32000,
			});
			expect(ctx.lookAhead).to.equal(0.2);
			expect(ctx.updateInterval).to.equal(0.1);
			expect(ctx.latencyHint).to.equal("playback");
			expect(ctx.clockSource).to.equal("timeout");
			expect(ctx.sampleRate).to.equal(32000);
			ctx.dispose();
			return ctx.close();
		});

		it("returns 'now' and 'immediate' time", () => {
			const ctx = new Context();
			expect(ctx.now()).to.be.a("number");
			expect(ctx.immediate()).to.be.a("number");
			ctx.dispose();
			return ctx.close();
		});
	});

	context("state", () => {
		it("can suspend and resume the state", async () => {
			const ac = createAudioContext();
			const context = new Context(ac);
			expect(context.rawContext).to.equal(ac);
			await ac.suspend();
			expect(context.state).to.equal("suspended");
			await context.resume();
			expect(context.state).to.equal("running");
			context.dispose();
			return context.close();
		});

		it("invokes the statechange event", async () => {
			const ac = createAudioContext();
			const context = new Context(ac);
			let triggerChange = false;
			context.on("statechange", (state) => {
				if (!triggerChange) {
					triggerChange = true;
					expect(state).to.equal("running");
				}
			});
			await context.resume();
			await new Promise<void>((done) => setTimeout(() => done(), 10));
			expect(triggerChange).to.equal(true);
			return context.dispose();
		});
	});

	context("clockSource", () => {
		let ctx;
		beforeEach(() => {
			ctx = new Context();
			return ctx.resume();
		});

		afterEach(() => {
			ctx.dispose();
			return ctx.close();
		});

		it("defaults to 'worker'", () => {
			expect(ctx.clockSource).to.equal("worker");
		});

		it("provides callback", (done) => {
			expect(ctx.clockSource).to.equal("worker");
			ctx.setTimeout(() => {
				done();
			}, 0.1);
		});

		it("can be set to 'timeout'", (done) => {
			ctx.clockSource = "timeout";
			expect(ctx.clockSource).to.equal("timeout");
			ctx.setTimeout(() => {
				done();
			}, 0.1);
		});

		it("can be set to 'offline'", (done) => {
			ctx.clockSource = "offline";
			expect(ctx.clockSource).to.equal("offline");
			// provides no callback
			ctx.setTimeout(() => {
				throw new Error("shouldn't be called");
			}, 0.1);
			setTimeout(() => {
				done();
			}, 200);
		});
	});
	context("setTimeout", () => {
		let ctx;
		beforeEach(() => {
			ctx = new Context();
			return ctx.resume();
		});

		afterEach(() => {
			ctx.dispose();
			return ctx.close();
		});

		it("can set a timeout", (done) => {
			ctx.setTimeout(() => {
				done();
			}, 0.1);
		});

		it("returns an id", () => {
			expect(ctx.setTimeout(() => {}, 0.1)).to.be.a("number");
			// try clearing a random ID, shouldn't cause any errors
			ctx.clearTimeout(-2);
		});

		it("timeout is not invoked when cancelled", (done) => {
			const id = ctx.setTimeout(() => {
				throw new Error("shouldn't be invoked");
			}, 0.01);
			ctx.clearTimeout(id);
			ctx.setTimeout(() => {
				done();
			}, 0.02);
		});

		it("order is maintained", (done) => {
			let wasInvoked = false;
			ctx.setTimeout(() => {
				expect(wasInvoked).to.equal(true);
				done();
			}, 0.02);
			ctx.setTimeout(() => {
				wasInvoked = true;
			}, 0.01);
		});

		it("is invoked in the offline context", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.context.setTimeout(() => {
					expect(transport.now()).to.be.closeTo(0.01, 0.005);
				}, 0.01);
			}, 0.05);
		});

		it("can efficiently add and remove 10k timeouts", () => {
			const ids: number[] = [];
			for (let i = 0; i < 10_000; i++) {
				ids.push(ctx.setTimeout(() => {}, i * 0.001));
			}
			for (const id of ids) {
				ctx.clearTimeout(id);
			}
		}).timeout(100);

		it("is robust against altering the timeline within the callback fn", (done) => {
			let invokeCount = 0;
			function checkDone(id: number) {
				// clearing the current event alters the timeline and should not cause an issue
				ctx.clearTimeout(id);
				invokeCount++;
				if (invokeCount === 3) {
					done();
				}
			}
			const id0 = ctx.setTimeout(() => checkDone(id0), 0.01);
			const id1 = ctx.setTimeout(() => checkDone(id1), 0.01);
			const id2 = ctx.setTimeout(() => checkDone(id2), 0.01);
		});

		it("skips sibling timeouts/intervals cleared or disposed during the same tick and prevents re-entrant double-firing", async () => {
			let siblingTimeoutFired = false;
			let siblingIntervalFired = false;
			await Offline((context) => {
				let timeoutId = -1;
				let intervalId = -1;
				context.setTimeout(() => {
					context.clearTimeout(timeoutId);
					context.clearInterval(intervalId);
				}, 0.01);
				timeoutId = context.setTimeout(() => {
					siblingTimeoutFired = true;
				}, 0.01);
				intervalId = context.setInterval(() => {
					siblingIntervalFired = true;
				}, 0.01);
			}, 0.05);
			expect(siblingTimeoutFired).to.equal(false);
			expect(siblingIntervalFired).to.equal(false);

			const disposeCtx = new Context({
				clockSource: "offline",
				lookAhead: 0,
			});
			let afterDisposeFired = false;
			try {
				disposeCtx.setTimeout(() => {
					disposeCtx.dispose();
				}, 0);
				disposeCtx.setTimeout(() => {
					afterDisposeFired = true;
				}, 0);
				disposeCtx.emit("tick");
				expect(afterDisposeFired).to.equal(false);
			} finally {
				disposeCtx.dispose();
				await disposeCtx.close();
			}

			const reentrantCtx = new Context({
				clockSource: "offline",
				lookAhead: 0,
			});
			let reentrantCount = 0;
			try {
				reentrantCtx.setTimeout(() => {
					reentrantCount++;
					if (reentrantCount === 1) {
						reentrantCtx.emit("tick");
					}
				}, 0);
				reentrantCtx.emit("tick");
				expect(reentrantCount).to.equal(1);
			} finally {
				reentrantCtx.dispose();
				await reentrantCtx.close();
			}
		});
	});

	context("setInterval", () => {
		let ctx;
		beforeEach(() => {
			ctx = new Context();
			return ctx.resume();
		});

		afterEach(() => {
			ctx.dispose();
			return ctx.close();
		});

		it("can set an interval", (done) => {
			ctx.setInterval(() => {
				done();
			}, 0.1);
		});

		it("returns an id", () => {
			expect(ctx.setInterval(() => {}, 0.1)).to.be.a("number");
			// try clearing a random ID, shouldn't cause any errors
			ctx.clearInterval(-2);
		});

		it("timeout is not invoked when cancelled", (done) => {
			const id = ctx.setInterval(() => {
				throw new Error("shouldn't be invoked");
			}, 0.01);
			ctx.clearInterval(id);
			ctx.setInterval(() => {
				done();
			}, 0.02);
		});

		it("order is maintained", (done) => {
			let wasInvoked = false;
			ctx.setInterval(() => {
				expect(wasInvoked).to.equal(true);
				done();
			}, 0.02);
			ctx.setInterval(() => {
				wasInvoked = true;
			}, 0.01);
		});

		it("is invoked in the offline context", async () => {
			let invocationCount = 0;
			await Offline((context) => {
				context.setInterval(() => {
					invocationCount++;
				}, 0.01);
			}, 0.051);
			expect(invocationCount).to.equal(4);
		});

		it("is invoked with the right interval", async () => {
			let numberOfInvocations = 0;
			await Offline((context) => {
				let intervalTime = context.now();
				context.setInterval(() => {
					expect(context.now() - intervalTime).to.be.closeTo(
						0.01,
						0.005
					);
					intervalTime = context.now();
					numberOfInvocations++;
				}, 0.01);
			}, 0.051);
			expect(numberOfInvocations).to.equal(4);
		});

		it("does not reschedule when clearInterval is called inside its callback", async () => {
			let invocationCount = 0;
			await Offline((context) => {
				const id = context.setInterval(() => {
					invocationCount++;
					context.clearInterval(id);
				}, 0.01);
			}, 0.1);
			expect(invocationCount).to.equal(1);
		});
	});

	context("get/set", () => {
		let ctx;
		beforeEach(() => {
			ctx = new Context();
			return ctx.resume();
		});

		afterEach(() => {
			ctx.dispose();
			return ctx.close();
		});

		it("can set the lookAhead", () => {
			ctx.lookAhead = 0.05;
			expect(ctx.lookAhead).to.equal(0.05);
		});

		it("can set the updateInterval", () => {
			ctx.updateInterval = 0.05;
			expect(ctx.updateInterval).to.equal(0.05);
		});

		it("gets a constant signal", () => {
			return ConstantOutput((context) => {
				const bufferSrc = context.getConstant(1);
				connect(bufferSrc, context.destination);
			}, 1);
		});

		it("multiple calls return the same buffer source", () => {
			const bufferA = ctx.getConstant(2);
			const bufferB = ctx.getConstant(2);
			expect(bufferA).to.equal(bufferB);
		});

		it("stops and disconnects cached constants, clears onstatechange, and is double-dispose safe", async () => {
			const testCtx = new Context();
			const constant = testCtx.getConstant(1);
			let stopped = false;
			let disconnected = false;
			const origStop = constant.stop.bind(constant);
			const origDisconnect = constant.disconnect.bind(constant);
			constant.stop = (...args: Parameters<typeof constant.stop>) => {
				stopped = true;
				return origStop(...args);
			};
			constant.disconnect = () => {
				disconnected = true;
				origDisconnect();
			};
			expect(testCtx.rawContext.onstatechange).to.be.a("function");
			testCtx.dispose();
			expect(stopped).to.be.true;
			expect(disconnected).to.be.true;
			expect(testCtx.rawContext.onstatechange).to.equal(null);
			// Double dispose and subsequent close must be idempotent no-ops
			testCtx.dispose();
			await testCtx.close();
		});

		it("cleans up ticker, timeouts, cached constants, and onstatechange on close() without dispose()", async () => {
			const createdUrls: string[] = [];
			const revokedUrls: string[] = [];
			const origCreate = URL.createObjectURL;
			const origRevoke = URL.revokeObjectURL;
			URL.createObjectURL = (...args: Parameters<typeof origCreate>) => {
				const url = origCreate.apply(URL, args);
				createdUrls.push(url);
				return url;
			};
			URL.revokeObjectURL = (url: string) => {
				revokedUrls.push(url);
				origRevoke.call(URL, url);
			};

			let workerCtx: Context | undefined;
			let timeoutCtx: Context | undefined;
			let offlineClockCtx: Context | undefined;
			let offlineCtx: OfflineContext | undefined;
			let preClosedCtx: Context | undefined;
			try {
				workerCtx = new Context({
					clockSource: "worker",
					updateInterval: 0.01,
				});
				const cachedConstant = workerCtx.getConstant(1);
				let constantStopped = false;
				let constantDisconnected = false;
				const origStop = cachedConstant.stop.bind(cachedConstant);
				const origDisconnect =
					cachedConstant.disconnect.bind(cachedConstant);
				cachedConstant.stop = (
					...args: Parameters<typeof cachedConstant.stop>
				) => {
					constantStopped = true;
					return origStop(...args);
				};
				cachedConstant.disconnect = () => {
					constantDisconnected = true;
					origDisconnect();
				};

				const stateChanges: AudioContextState[] = [];
				let resolveClosedState!: () => void;
				const closedStatePromise = new Promise<void>((resolve) => {
					resolveClosedState = resolve;
				});
				workerCtx.on("statechange", (state: AudioContextState) => {
					stateChanges.push(state);
					if (state === "closed") {
						expect(workerCtx?.rawContext.onstatechange).to.equal(
							null
						);
						resolveClosedState();
					}
				});

				let workerTicksAfterClose = 0;
				let closed = false;
				workerCtx.on("tick", () => {
					if (closed) {
						workerTicksAfterClose++;
					}
				});

				await workerCtx.close();
				closed = true;
				expect(createdUrls.length).to.equal(1);
				expect(revokedUrls).to.deep.equal([createdUrls[0]]);
				expect(constantStopped).to.equal(true);
				expect(constantDisconnected).to.equal(true);

				await Promise.race([
					closedStatePromise,
					new Promise((resolve) => setTimeout(resolve, 100)),
				]);
				expect(stateChanges).to.include("closed");
				expect(workerCtx.rawContext.onstatechange).to.equal(null);

				await new Promise((resolve) => setTimeout(resolve, 40));
				expect(workerTicksAfterClose).to.equal(0);

				// Repeated close() and dispose() are idempotent without double revocation
				await workerCtx.close();
				workerCtx.dispose();
				expect(revokedUrls).to.deep.equal([createdUrls[0]]);

				// Deterministic verification that close() clears pending setTimeout and setInterval
				offlineClockCtx = new Context({
					clockSource: "offline",
					lookAhead: 0,
				});
				let timeoutFired = false;
				let intervalFired = false;
				offlineClockCtx.setTimeout(() => {
					timeoutFired = true;
				}, 0);
				offlineClockCtx.setInterval(() => {
					intervalFired = true;
				}, 0);
				await offlineClockCtx.close();
				offlineClockCtx.emit("tick");
				expect(timeoutFired).to.equal(false);
				expect(intervalFired).to.equal(false);

				timeoutCtx = new Context({
					clockSource: "timeout",
					updateInterval: 0.01,
				});
				let timeoutTicksAfterClose = 0;
				let timeoutClosed = false;
				timeoutCtx.on("tick", () => {
					if (timeoutClosed) {
						timeoutTicksAfterClose++;
					}
				});
				await timeoutCtx.close();
				timeoutClosed = true;
				await new Promise((resolve) => setTimeout(resolve, 40));
				expect(timeoutTicksAfterClose).to.equal(0);

				offlineCtx = new OfflineContext(1, 0.05, 44100);
				let offlineTimeoutFired = false;
				offlineCtx.setTimeout(() => {
					offlineTimeoutFired = true;
				}, 0);
				expect(offlineCtx.rawContext.onstatechange).to.be.a("function");
				await offlineCtx.close();
				expect(offlineCtx.rawContext.onstatechange).to.equal(null);
				offlineCtx.emit("tick");
				expect(offlineTimeoutFired).to.equal(false);

				const preClosedRaw = createAudioContext();
				await preClosedRaw.close();
				preClosedCtx = new Context({
					context: preClosedRaw,
					clockSource: "offline",
				});
				expect(preClosedCtx.rawContext.onstatechange).to.be.a(
					"function"
				);
				await preClosedCtx.close();
				expect(preClosedCtx.rawContext.onstatechange).to.equal(null);
			} finally {
				URL.createObjectURL = origCreate;
				URL.revokeObjectURL = origRevoke;
				workerCtx?.dispose();
				timeoutCtx?.dispose();
				offlineClockCtx?.dispose();
				offlineCtx?.dispose();
				preClosedCtx?.dispose();
			}
		});
	});

	context("Methods", () => {
		let ctx;
		beforeEach(() => {
			ctx = new Context();
			return ctx.resume();
		});

		afterEach(() => {
			ctx.dispose();
			return ctx.close();
		});

		it("can create a MediaElementAudioSourceNode", () => {
			const audioNode = document.createElement("audio");
			const node = ctx.createMediaElementSource(audioNode);
			expect(node).is.not.undefined;
		});
	});
});
