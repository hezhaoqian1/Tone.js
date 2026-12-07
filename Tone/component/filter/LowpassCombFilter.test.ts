import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { createAudioContext } from "../../core/context/AudioContext.js";
import { Context } from "../../core/context/Context.js";
import { ToneAudioWorklet } from "../../core/worklet/ToneAudioWorklet.js";
import { Oscillator } from "../../source/oscillator/Oscillator.js";
import { FeedbackCombFilter } from "./FeedbackCombFilter.js";
import { LowpassCombFilter } from "./LowpassCombFilter.js";
import { OnePoleFilter } from "./OnePoleFilter.js";

describe("LowpassCombFilter", () => {
	BasicTests(LowpassCombFilter);

	context("Comb Filtering", () => {
		it("can be constructed with an object", () => {
			const lpcf = new LowpassCombFilter({
				delayTime: 0.2,
				resonance: 0.3,
				dampening: 2400,
			});
			expect(lpcf.delayTime.value).to.be.closeTo(0.2, 0.001);
			expect(lpcf.resonance.value).to.be.closeTo(0.3, 0.001);
			expect(lpcf.dampening).to.be.closeTo(2400, 0.001);
			lpcf.dispose();
		});

		it("can be get and set through object", () => {
			const lpcf = new LowpassCombFilter();
			lpcf.set({
				delayTime: 0.2,
				resonance: 0.3,
				dampening: 2000,
			});
			expect(lpcf.get().delayTime).to.be.closeTo(0.2, 0.001);
			expect(lpcf.get().resonance).to.be.closeTo(0.3, 0.001);
			expect(lpcf.get().dampening).to.be.closeTo(2000, 0.001);
			lpcf.dispose();
		});

		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const lpcf = new LowpassCombFilter(0).toDestination();
				input.connect(lpcf);
			});
		});

		it("produces a decay signal at high resonance", async () => {
			const buffer = await Offline(() => {
				const lpcf = new LowpassCombFilter(
					0.01,
					0.9,
					5000
				).toDestination();
				const burst = new Oscillator(440).connect(lpcf);
				burst.start(0);
				burst.stop(0.1);
			}, 0.8);
			expect(buffer.getRmsAtTime(0.05)).to.be.within(0.2, 0.6);
			expect(buffer.getRmsAtTime(0.1)).to.be.within(0.2, 0.6);
			expect(buffer.getRmsAtTime(0.15)).to.be.within(0.15, 0.4);
			expect(buffer.getRmsAtTime(0.3)).to.be.within(0.01, 0.15);
			expect(buffer.getRmsAtTime(0.7)).to.be.below(0.01);
		});

		it("produces a decay signal at moderate resonance", async () => {
			const buffer = await Offline(() => {
				const lpcf = new LowpassCombFilter(0.05, 0.5).toDestination();
				const burst = new Oscillator(440).connect(lpcf);
				burst.start(0);
				burst.stop(0.1);
			}, 0.6);
			expect(buffer.getRmsAtTime(0.05)).to.be.closeTo(0.7, 0.1);
			expect(buffer.getRmsAtTime(0.1)).to.be.within(0.7, 1.1);
			expect(buffer.getRmsAtTime(0.2)).to.be.closeTo(0.25, 0.1);
			expect(buffer.getRmsAtTime(0.4)).to.be.closeTo(0.015, 0.01);
		});

		it("disposes cleanly on constructor validation failure without creating orphan worklets or leaking listeners", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			const unhandled: unknown[] = [];
			const onUnhandled = (event: PromiseRejectionEvent) => {
				unhandled.push(event.reason);
			};
			window.addEventListener("unhandledrejection", onUnhandled);
			let valid: LowpassCombFilter | undefined;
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
				const onePoleDisposeSpy = sinon.spy(
					OnePoleFilter.prototype,
					"dispose"
				);
				const lpcfDisposeSpy = sinon.spy(
					LowpassCombFilter.prototype,
					"dispose"
				);

				expect(getStateChangeCount()).to.equal(0);

				for (const badDampening of [0, -100, NaN, Infinity]) {
					const disposeBefore = lpcfDisposeSpy.callCount;
					expect(
						() =>
							new LowpassCombFilter({
								context: ctx,
								dampening: badDampening,
							})
					).to.throw(RangeError);
					expect(lpcfDisposeSpy.callCount).to.equal(
						disposeBefore + 1
					);
					const disposedInstance = lpcfDisposeSpy.lastCall
						.thisValue as LowpassCombFilter;
					expect(disposedInstance.disposed).to.equal(true);
					expect(addWorkletSpy.callCount).to.equal(0);
					expect(createWorkletSpy.callCount).to.equal(0);
					expect(getStateChangeCount()).to.equal(0);
				}

				const invalidCombCases: Array<{
					delayTime?: number;
					resonance?: number;
				}> = [
					{ delayTime: 1.5 },
					{ delayTime: -0.1 },
					{ resonance: 1.5 },
				];
				for (const badOptions of invalidCombCases) {
					const lpcfBefore = lpcfDisposeSpy.callCount;
					const workletBefore = workletDisposeSpy.callCount;
					const onePoleBefore = onePoleDisposeSpy.callCount;
					expect(
						() =>
							new LowpassCombFilter({
								context: ctx,
								...badOptions,
							})
					).to.throw(RangeError);
					expect(lpcfDisposeSpy.callCount).to.equal(lpcfBefore + 1);
					expect(
						(lpcfDisposeSpy.lastCall.thisValue as LowpassCombFilter)
							.disposed
					).to.equal(true);
					expect(workletDisposeSpy.callCount).to.equal(
						workletBefore + 1
					);
					expect(
						(
							workletDisposeSpy.lastCall
								.thisValue as FeedbackCombFilter
						).disposed
					).to.equal(true);
					expect(onePoleDisposeSpy.callCount).to.equal(
						onePoleBefore + 1
					);
					expect(
						(onePoleDisposeSpy.lastCall.thisValue as OnePoleFilter)
							.disposed
					).to.equal(true);
					expect(getStateChangeCount()).to.equal(0);
				}

				expect(addWorkletSpy.callCount).to.equal(1);
				await addWorkletSpy.firstCall.returnValue;
				await new Promise((resolve) => setTimeout(resolve, 20));

				expect(createWorkletSpy.callCount).to.equal(0);
				expect(getStateChangeCount()).to.equal(0);

				// Also verify invalid construction after workletPromise has resolved
				expect(
					() =>
						new LowpassCombFilter({
							context: ctx,
							dampening: 0,
						})
				).to.throw(RangeError);
				expect(
					() =>
						new LowpassCombFilter({
							context: ctx,
							delayTime: 1.5,
						})
				).to.throw(RangeError);
				await new Promise((resolve) => setTimeout(resolve, 20));
				expect(createWorkletSpy.callCount).to.equal(0);
				expect(getStateChangeCount()).to.equal(0);

				// Verify partial-connect failure disposes both internal filters and prevents orphan worklets
				const connectStub = sinon
					.stub(OnePoleFilter.prototype, "connect")
					.throws(new Error("connect failure"));
				const workletBeforeConnect = workletDisposeSpy.callCount;
				const onePoleBeforeConnect = onePoleDisposeSpy.callCount;
				try {
					expect(
						() => new LowpassCombFilter({ context: ctx })
					).to.throw("connect failure");
				} finally {
					connectStub.restore();
				}
				expect(workletDisposeSpy.callCount).to.equal(
					workletBeforeConnect + 1
				);
				expect(
					(workletDisposeSpy.lastCall.thisValue as FeedbackCombFilter)
						.disposed
				).to.equal(true);
				expect(onePoleDisposeSpy.callCount).to.equal(
					onePoleBeforeConnect + 1
				);
				expect(
					(onePoleDisposeSpy.lastCall.thisValue as OnePoleFilter)
						.disposed
				).to.equal(true);
				await new Promise((resolve) => setTimeout(resolve, 20));
				expect(createWorkletSpy.callCount).to.equal(0);
				expect(getStateChangeCount()).to.equal(0);

				// Subsequent valid construction still creates and disposes its worklet cleanly
				valid = new LowpassCombFilter({ context: ctx });
				await new Promise((resolve) => setTimeout(resolve, 20));
				expect(createWorkletSpy.callCount).to.equal(1);
				const workletNode = createWorkletSpy.firstCall.returnValue;
				const postMessageSpy = sinon.spy(
					workletNode.port,
					"postMessage"
				);
				valid.dispose();
				expect(valid.disposed).to.equal(true);
				expect(postMessageSpy.callCount).to.equal(1);
				expect(postMessageSpy.firstCall.args[0]).to.equal("dispose");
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
		});
	});
});
