import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { Param } from "../core/context/Param.js";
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
	});
});
