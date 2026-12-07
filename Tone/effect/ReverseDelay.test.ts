import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { Gain } from "../core/context/Gain.js";
import { Param } from "../core/context/Param.js";
import { Time } from "../core/type/Units.js";
import { ToneAudioWorklet } from "../core/worklet/ToneAudioWorklet.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { ReverseDelay } from "./ReverseDelay.js";

describe("ReverseDelay", () => {
	BasicTests(ReverseDelay);
	EffectTests(ReverseDelay, 0.01);

	context("API", () => {
		it("matches a file", () => {
			return CompareToFile(() => {
				const delay = new ReverseDelay({
					delayTime: 0.2,
					feedback: 0.5,
					wet: 0.5,
				}).toDestination();
				const osc = new Oscillator().connect(delay);
				osc.start(0);
				osc.volume.linearRampToValueAtTime(0, 0.1);
				osc.volume.exponentialRampToValueAtTime(-Infinity, 0.2);
			}, "reverseDelay.wav");
		});

		it("can pass in options in the constructor", () => {
			const reverse = new ReverseDelay({
				delayTime: 1.25,
				feedback: 0.75,
			});
			expect(reverse.delayTime).to.equal(1.25);
			expect(reverse.feedback).to.equal(0.75);
			reverse.dispose();
		});

		it("can get/set the options", () => {
			const reverse = new ReverseDelay(1.25, 0.75);
			expect(reverse.delayTime).to.equal(1.25);
			expect(reverse.feedback).to.equal(0.75);
			reverse.set({
				delayTime: "2n",
				feedback: 0.5,
			});

			expect(reverse.get().delayTime).to.be.closeTo(1, 0.01);
			expect(reverse.get().feedback).to.be.closeTo(0.5, 0.01);
			reverse.dispose();
		});

		it("disposes all fading worklets and clears pending timeouts on dispose", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let reverse: ReverseDelay | undefined;
			try {
				await ac.suspend();
				const workletDisposeSpy = sinon.spy(
					ToneAudioWorklet.prototype,
					"dispose"
				);
				const setTimeoutSpy = sinon.spy(ctx, "setTimeout");
				const clearTimeoutSpy = sinon.spy(ctx, "clearTimeout");
				reverse = new ReverseDelay({
					context: ctx,
					delayTime: 1,
					feedback: 0.5,
				});
				reverse.delayTime = 2;
				reverse.delayTime = 3;
				expect(setTimeoutSpy.callCount).to.equal(2);
				expect(workletDisposeSpy.callCount).to.equal(0);

				reverse.dispose();
				expect(workletDisposeSpy.callCount).to.equal(3);
				for (const id of setTimeoutSpy.returnValues) {
					expect(clearTimeoutSpy.calledWith(id)).to.equal(true);
				}

				reverse.dispose();
				expect(workletDisposeSpy.callCount).to.equal(3);
			} finally {
				sinon.restore();
				reverse?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("prunes faded worklets from internal channels and disconnects effectSend after delayTime changes", async () => {
			let reverse!: ReverseDelay;
			const fadedWorklets: unknown[] = [];
			let disconnectSpy!: sinon.SinonSpy;
			try {
				await Offline(() => {
					reverse = new ReverseDelay({
						delayTime: 0.05,
						feedback: 0.5,
					}).toDestination();
					const effectSend = (
						reverse as unknown as {
							effectSend: {
								disconnect: (node?: unknown) => void;
							};
						}
					).effectSend;
					disconnectSpy = sinon.spy(effectSend, "disconnect");
					const getActiveWorklet = () =>
						(
							reverse as unknown as {
								_reverseDelayWorklet: unknown;
							}
						)._reverseDelayWorklet;
					for (const nextDelay of [0.06, 0.07, 0.08, 0.09]) {
						fadedWorklets.push(getActiveWorklet());
						reverse.delayTime = nextDelay;
					}
				}, 0.5);
				expect(
					(reverse as unknown as { _internalChannels: unknown[] })
						._internalChannels.length
				).to.equal(3);
				expect(disconnectSpy.callCount).to.equal(4);
				for (const worklet of fadedWorklets) {
					expect(disconnectSpy.calledWith(worklet)).to.equal(true);
				}
			} finally {
				sinon.restore();
			}
		});

		it("ignores delayTime and feedback writes after dispose without leaking worklets or timeouts", () => {
			const reverse = new ReverseDelay({
				delayTime: 0.5,
				feedback: 0.5,
			});
			reverse.dispose();
			const feedbackAfterDispose = reverse.feedback;
			try {
				const setTimeoutSpy = sinon.spy(reverse.context, "setTimeout");
				const createGainSpy = sinon.spy(reverse.context, "createGain");
				const setValueAtTimeSpy = sinon.spy(
					Param.prototype,
					"setValueAtTime"
				);
				reverse.delayTime = 0.25;
				reverse.feedback = 0.2;
				expect(setTimeoutSpy.callCount).to.equal(0);
				expect(createGainSpy.callCount).to.equal(0);
				expect(setValueAtTimeSpy.callCount).to.equal(0);
				expect(reverse.delayTime).to.equal(0.5);
				expect(reverse.feedback).to.equal(feedbackAfterDispose);
			} finally {
				sinon.restore();
			}
		});

		it("defers fading worklet cleanup past lookAhead while preserving offline timing", async () => {
			let prevWorklet!: { disposed: boolean };
			let setTimeoutSpy!: sinon.SinonSpy;
			let disposedBeforeFadeStart: boolean | undefined;
			let disposedMidFade: boolean | undefined;
			let expectedMinDelay = 0;
			try {
				await Offline((context) => {
					context.lookAhead = 0.1;
					context.now = () => context.currentTime + context.lookAhead;
					const reverse = new ReverseDelay({
						delayTime: 0.2,
						feedback: 0.5,
					}).toDestination();
					prevWorklet = (
						reverse as unknown as {
							_reverseDelayWorklet: { disposed: boolean };
						}
					)._reverseDelayWorklet;
					setTimeoutSpy = sinon.spy(context, "setTimeout");
					expectedMinDelay =
						0.05 + context.lookAhead + reverse.blockTime;
					reverse.delayTime = 0.05;
					return () => {
						if (
							disposedBeforeFadeStart === undefined &&
							context.currentTime >= 0.08
						) {
							disposedBeforeFadeStart = prevWorklet.disposed;
						}
						if (
							disposedMidFade === undefined &&
							context.currentTime >= 0.12
						) {
							disposedMidFade = prevWorklet.disposed;
						}
					};
				}, 0.25);

				expect(setTimeoutSpy.callCount).to.equal(1);
				expect(setTimeoutSpy.firstCall.args[1]).to.be.closeTo(
					expectedMinDelay,
					1e-6
				);
				expect(disposedBeforeFadeStart).to.equal(false);
				expect(disposedMidFade).to.equal(false);
				expect(prevWorklet.disposed).to.equal(true);
			} finally {
				sinon.restore();
			}

			let offlineSpy!: sinon.SinonSpy;
			try {
				await Offline((context) => {
					const reverse = new ReverseDelay({
						delayTime: 0.2,
						feedback: 0.5,
					}).toDestination();
					offlineSpy = sinon.spy(context, "setTimeout");
					reverse.delayTime = 0.05;
				}, 0.15);
				expect(offlineSpy.callCount).to.equal(1);
				expect(offlineSpy.firstCall.args[1]).to.be.closeTo(0.05, 1e-6);
			} finally {
				sinon.restore();
			}
		});

		it("rejects invalid delayTime in constructor without leaking statechange listeners or worklets", async () => {
			expect(() => new ReverseDelay(-0.5)).to.throw(RangeError);
			expect(() => new ReverseDelay(NaN)).to.throw(RangeError);

			await Offline(({ transport }) => {
				transport.bpm.value = 0;
				expect(() => new ReverseDelay("4n")).to.throw(RangeError);
			}, 0.01);

			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			try {
				await ac.suspend();
				const getStateChangeCount = () =>
					(
						ctx as unknown as {
							_events?: { statechange?: unknown[] };
						}
					)._events?.statechange?.length ?? 0;
				const addWorkletSpy = sinon.spy(ctx, "addAudioWorkletModule");
				const createWorkletSpy = sinon.spy(
					ctx,
					"createAudioWorkletNode"
				);

				expect(getStateChangeCount()).to.equal(0);
				for (const bad of [-0.5, NaN, Infinity, -Infinity, 1e308]) {
					expect(
						() => new ReverseDelay({ context: ctx, delayTime: bad })
					).to.throw(RangeError);
					expect(getStateChangeCount()).to.equal(0);
				}

				ctx.transport.bpm.value = 0;
				const baseline = getStateChangeCount();
				expect(
					() => new ReverseDelay({ context: ctx, delayTime: "4n" })
				).to.throw(RangeError);
				expect(getStateChangeCount()).to.equal(baseline);
				expect(addWorkletSpy.callCount).to.equal(0);
				expect(createWorkletSpy.callCount).to.equal(0);
			} finally {
				sinon.restore();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("rejects invalid delayTime writes atomically without orphaning the previous worklet", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let reverse: ReverseDelay | undefined;
			try {
				await ac.suspend();
				const instance = new ReverseDelay({
					context: ctx,
					delayTime: 0.5,
					feedback: 0.5,
				});
				reverse = instance;
				type InternalWorklet = {
					disposed: boolean;
					output: {
						gain: {
							linearRampTo: (
								value: number,
								rampTime: Time
							) => unknown;
						};
					};
				};
				const getActiveWorklet = () =>
					(
						instance as unknown as {
							_reverseDelayWorklet: InternalWorklet;
						}
					)._reverseDelayWorklet;
				const getInternalChannels = () =>
					(instance as unknown as { _internalChannels: unknown[] })
						._internalChannels;
				const getFadingWorklets = () =>
					(
						instance as unknown as {
							_fadingWorklets: Map<unknown, number>;
						}
					)._fadingWorklets;

				const initialWorklet = getActiveWorklet();
				const initialChannelCount = getInternalChannels().length;
				ctx.transport.bpm.value = 0;

				const setTimeoutSpy = sinon.spy(ctx, "setTimeout");
				const createGainSpy = sinon.spy(ctx, "createGain");
				const workletDisposeSpy = sinon.spy(
					ToneAudioWorklet.prototype,
					"dispose"
				);
				const linearRampSpy = sinon.spy(
					initialWorklet.output.gain,
					"linearRampTo"
				);

				const invalidDelays: Time[] = [
					-0.5,
					NaN,
					Infinity,
					-Infinity,
					1e308,
					"4n",
				];
				for (const bad of invalidDelays) {
					expect(() => {
						instance.delayTime = bad;
					}).to.throw(RangeError);
					expect(instance.delayTime).to.equal(0.5);
					expect(getActiveWorklet()).to.equal(initialWorklet);
					expect(getInternalChannels().length).to.equal(
						initialChannelCount
					);
					expect(getFadingWorklets().size).to.equal(0);
				}
				expect(setTimeoutSpy.callCount).to.equal(0);
				expect(createGainSpy.callCount).to.equal(0);
				expect(linearRampSpy.callCount).to.equal(0);
				expect(workletDisposeSpy.callCount).to.equal(0);

				linearRampSpy.restore();
				sinon
					.stub(initialWorklet.output.gain, "linearRampTo")
					.throws(new Error("ramp failure"));
				expect(() => {
					instance.delayTime = 0.25;
				}).to.throw("ramp failure");
				expect(instance.delayTime).to.equal(0.5);
				expect(getActiveWorklet()).to.equal(initialWorklet);
				expect(initialWorklet.disposed).to.equal(false);
				expect(getInternalChannels().length).to.equal(
					initialChannelCount
				);
				expect(getFadingWorklets().size).to.equal(0);
				expect(workletDisposeSpy.callCount).to.equal(1);

				instance.dispose();
				expect(initialWorklet.disposed).to.equal(true);
				expect(workletDisposeSpy.callCount).to.equal(2);
			} finally {
				sinon.restore();
				reverse?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("renders finite output without NaN for zero and sub-sample delayTime", async () => {
			for (const delayTime of [0, 1e-6]) {
				const errors: string[] = [];
				const buffer = await Offline(
					() => {
						const reverse = new ReverseDelay({
							delayTime,
							feedback: 0.5,
							wet: 1,
						}).toDestination();
						const worklet = (
							reverse as unknown as {
								_reverseDelayWorklet: {
									onprocessorerror: (e: string) => void;
								};
							}
						)._reverseDelayWorklet;
						worklet.onprocessorerror = (err) => {
							errors.push(err);
						};
						expect(reverse.delayTime).to.equal(delayTime);
						new Oscillator(440).connect(reverse).start(0);
					},
					0.05,
					2
				);
				expect(errors).to.have.lengthOf(0);
				const channels = buffer.toArray();
				for (const channel of channels) {
					for (let i = 0; i < channel.length; i++) {
						expect(Number.isFinite(channel[i])).to.equal(true);
					}
				}
			}

			const transitionBuffer = await Offline(
				() => {
					const reverse = new ReverseDelay({
						delayTime: 0.02,
						feedback: 0.5,
						wet: 0.5,
					}).toDestination();
					new Oscillator(440).connect(reverse).start(0);
					reverse.delayTime = 0;
					expect(reverse.delayTime).to.equal(0);
				},
				0.05,
				2
			);
			const transitionChannels = transitionBuffer.toArray();
			for (const channel of transitionChannels) {
				for (let i = 0; i < channel.length; i++) {
					expect(Number.isFinite(channel[i])).to.equal(true);
				}
			}
		});

		it("disposes ReverseDelayWorklet cleanly on invalid feedback without orphan worklets, double-disposal, or leaked listeners", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			const unhandled: string[] = [];
			const onUnhandled = (event: PromiseRejectionEvent) => {
				unhandled.push(String(event.reason));
			};
			window.addEventListener("unhandledrejection", onUnhandled);
			let valid: ReverseDelay | undefined;
			try {
				await ac.suspend();
				const getStateChangeCount = () =>
					(
						ctx as unknown as {
							_events?: { statechange?: unknown[] };
						}
					)._events?.statechange?.length ?? 0;

				const addWorkletSpy = sinon.spy(ctx, "addAudioWorkletModule");
				const createWorkletSpy = sinon.spy(
					ctx,
					"createAudioWorkletNode"
				);
				const workletDisposeSpy = sinon.spy(
					ToneAudioWorklet.prototype,
					"dispose"
				);
				const gainDisposeSpy = sinon.spy(Gain.prototype, "dispose");
				const paramDisposeSpy = sinon.spy(Param.prototype, "dispose");

				type InternalWorklet = {
					disposed: boolean;
					input?: Gain;
					output?: Gain;
					feedback?: Param<"normalRange">;
					dispose: () => unknown;
				};

				expect(getStateChangeCount()).to.equal(0);

				for (const badFeedback of [1, -0.1, 2, NaN]) {
					const disposeBefore = workletDisposeSpy.callCount;
					expect(
						() =>
							new ReverseDelay({
								context: ctx,
								delayTime: 0.5,
								feedback: badFeedback,
							})
					).to.throw(RangeError);
					expect(workletDisposeSpy.callCount).to.equal(
						disposeBefore + 1
					);
					const disposedWorklet = workletDisposeSpy.lastCall
						.thisValue as InternalWorklet;
					expect(disposedWorklet.disposed).to.equal(true);
					expect(disposedWorklet.input?.disposed).to.equal(true);
					expect(disposedWorklet.output?.disposed).to.equal(true);
					expect(disposedWorklet.feedback?.disposed).to.equal(true);

					const inputDisposeCount = gainDisposeSpy
						.getCalls()
						.filter(
							(call) => call.thisValue === disposedWorklet.input
						).length;
					const outputDisposeCount = gainDisposeSpy
						.getCalls()
						.filter(
							(call) => call.thisValue === disposedWorklet.output
						).length;
					const feedbackDisposeCount = paramDisposeSpy
						.getCalls()
						.filter(
							(call) =>
								call.thisValue === disposedWorklet.feedback
						).length;
					expect(inputDisposeCount).to.equal(1);
					expect(outputDisposeCount).to.equal(1);
					expect(feedbackDisposeCount).to.equal(1);
					expect(getStateChangeCount()).to.equal(0);
				}

				expect(addWorkletSpy.callCount).to.equal(1);
				await addWorkletSpy.firstCall.returnValue;
				await new Promise((resolve) => setTimeout(resolve, 20));

				expect(createWorkletSpy.callCount).to.equal(0);
				expect(getStateChangeCount()).to.equal(0);

				// Also verify invalid construction after workletPromise has resolved
				const postResolveDisposeBefore = workletDisposeSpy.callCount;
				expect(
					() =>
						new ReverseDelay({
							context: ctx,
							delayTime: 0.5,
							feedback: 1,
						})
				).to.throw(RangeError);
				expect(workletDisposeSpy.callCount).to.equal(
					postResolveDisposeBefore + 1
				);
				await new Promise((resolve) => setTimeout(resolve, 20));
				expect(createWorkletSpy.callCount).to.equal(0);
				expect(getStateChangeCount()).to.equal(0);

				// Subsequent valid construction creates, guards invalid feedback writes, and disposes cleanly once
				valid = new ReverseDelay({
					context: ctx,
					delayTime: 0.5,
					feedback: 0.5,
				});
				await new Promise((resolve) => setTimeout(resolve, 20));
				expect(createWorkletSpy.callCount).to.equal(1);

				for (const badFeedback of [1, -0.1, 2, NaN]) {
					expect(() => {
						valid!.feedback = badFeedback;
					}).to.throw(RangeError);
					expect(valid.feedback).to.equal(0.5);
				}

				const validWorklet = (
					valid as unknown as {
						_reverseDelayWorklet: InternalWorklet;
					}
				)._reverseDelayWorklet;
				const workletNode = createWorkletSpy.firstCall.returnValue;
				const postMessageSpy = sinon.spy(
					workletNode.port,
					"postMessage"
				);
				const validDisposeBefore = workletDisposeSpy.callCount;

				valid.dispose();
				expect(valid.disposed).to.equal(true);
				expect(validWorklet.disposed).to.equal(true);
				expect(workletDisposeSpy.callCount).to.equal(
					validDisposeBefore + 1
				);
				expect(postMessageSpy.callCount).to.equal(1);
				expect(postMessageSpy.firstCall.args[0]).to.equal("dispose");

				// Repeated dispose on ReverseDelay and its internal worklet must be idempotent
				valid.dispose();
				validWorklet.dispose();
				expect(workletDisposeSpy.callCount).to.equal(
					validDisposeBefore + 1
				);
				const validInputDisposeCount = gainDisposeSpy
					.getCalls()
					.filter(
						(call) => call.thisValue === validWorklet.input
					).length;
				const validOutputDisposeCount = gainDisposeSpy
					.getCalls()
					.filter(
						(call) => call.thisValue === validWorklet.output
					).length;
				const validFeedbackDisposeCount = paramDisposeSpy
					.getCalls()
					.filter(
						(call) => call.thisValue === validWorklet.feedback
					).length;
				expect(validInputDisposeCount).to.equal(1);
				expect(validOutputDisposeCount).to.equal(1);
				expect(validFeedbackDisposeCount).to.equal(1);
				expect(getStateChangeCount()).to.equal(0);
				expect(unhandled.length).to.equal(0);
			} finally {
				window.removeEventListener("unhandledrejection", onUnhandled);
				sinon.restore();
				if (valid && !valid.disposed) {
					valid.dispose();
				}
				await ctx.close();
				ctx.dispose();
			}

			// Verify invalid feedback setter at t = 0 in OfflineContext preserves state and allows subsequent delayTime changes
			await Offline(() => {
				const offlineReverse = new ReverseDelay({
					delayTime: 0.5,
					feedback: 0.5,
				});
				try {
					for (const badFeedback of [1, -0.1, 2, NaN]) {
						expect(() => {
							offlineReverse.feedback = badFeedback;
						}).to.throw(RangeError);
						expect(offlineReverse.feedback).to.equal(0.5);
					}
					expect(() => {
						offlineReverse.delayTime = 0.25;
					}).to.not.throw();
					expect(offlineReverse.delayTime).to.equal(0.25);
					expect(offlineReverse.feedback).to.equal(0.5);
				} finally {
					offlineReverse.dispose();
				}
			}, 0.01);
		});
	});
});
