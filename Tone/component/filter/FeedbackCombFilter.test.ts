import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { createAudioContext } from "../../core/context/AudioContext.js";
import { Context } from "../../core/context/Context.js";
import { Gain } from "../../core/context/Gain.js";
import { Param } from "../../core/context/Param.js";
import {
	ToneAudioWorklet,
	ToneAudioWorkletOptions,
} from "../../core/worklet/ToneAudioWorklet.js";
import { BitCrusher } from "../../effect/BitCrusher.js";
import { Signal } from "../../signal/index.js";
import { Oscillator } from "../../source/oscillator/Oscillator.js";
import { Merge } from "../channel/Merge.js";
import {
	FeedbackCombFilter,
	FeedbackCombFilterOptions,
} from "./FeedbackCombFilter.js";

describe("FeedbackCombFilter", () => {
	BasicTests(FeedbackCombFilter);

	context("Comb Filtering", () => {
		it("can be constructed with an object", () => {
			const fbcf = new FeedbackCombFilter({
				delayTime: 0.2,
				resonance: 0.3,
			});
			expect(fbcf.delayTime.value).to.be.closeTo(0.2, 0.001);
			expect(fbcf.resonance.value).to.be.closeTo(0.3, 0.001);
			fbcf.dispose();
		});

		it("can be get and set through object", () => {
			const fbcf = new FeedbackCombFilter();
			fbcf.set({
				delayTime: 0.2,
				resonance: 0.3,
			});
			const values = fbcf.get();
			expect(values.delayTime).to.be.closeTo(0.2, 0.001);
			expect(values.resonance).to.be.closeTo(0.3, 0.001);
			fbcf.dispose();
		});

		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const fbcf = new FeedbackCombFilter({
					delayTime: 0.0,
					resonance: 0,
				}).toDestination();
				input.connect(fbcf);
			});
		});

		it("can delay by the delayTime", async () => {
			const buffer = await Offline(() => {
				const fbcf = new FeedbackCombFilter({
					delayTime: 0.1,
					resonance: 0,
				}).toDestination();
				const sig = new Signal(0).connect(fbcf);
				sig.setValueAtTime(1, 0);
			}, 0.2);
			expect(buffer.getValueAtTime(0)).to.equal(0);
			expect(buffer.getValueAtTime(0.999)).to.equal(0);
			expect(buffer.getValueAtTime(0.101)).to.equal(1);
			expect(buffer.getValueAtTime(0.15)).to.equal(1);
		});

		it("can delay with feedback", async () => {
			const buffer = await Offline(() => {
				const fbcf = new FeedbackCombFilter({
					delayTime: 0.1,
					resonance: 0.5,
				}).toDestination();
				const sig = new Signal(0).connect(fbcf);
				sig.setValueAtTime(1, 0);
				sig.setValueAtTime(0, 0.1);
			}, 0.4);
			expect(buffer.getValueAtTime(0)).to.equal(0);
			expect(buffer.getValueAtTime(0.101)).to.equal(1);
			expect(buffer.getValueAtTime(0.201)).to.equal(0.5);
			expect(buffer.getValueAtTime(0.301)).to.equal(0.25);
		});

		it("handles mono input to stereo output without processor errors", async () => {
			const errors: string[] = [];
			const buffer = await Offline(
				() => {
					const options: Partial<
						FeedbackCombFilterOptions & ToneAudioWorkletOptions
					> = {
						delayTime: 0.05,
						resonance: 0.4,
						workletOptions: {
							channelCount: 1,
							channelCountMode: "explicit",
							outputChannelCount: [2],
						},
					};
					const fbcf = new FeedbackCombFilter(
						options
					).toDestination();
					fbcf.onprocessorerror = (msg) => errors.push(msg);
					const osc = new Oscillator(440, "sine").connect(fbcf);
					osc.start(0);
				},
				0.2,
				2
			);
			expect(errors).to.have.lengthOf(0);
			const rmsAtDelay = buffer.getRmsAtTime(0.06);
			const ch0RmsAtDelay = Array.isArray(rmsAtDelay)
				? rmsAtDelay[0]
				: rmsAtDelay;
			expect(ch0RmsAtDelay).to.be.greaterThan(0.05);
			const rms = buffer.getRmsAtTime(0.1);
			const ch0Rms = Array.isArray(rms) ? rms[0] : rms;
			expect(ch0Rms).to.be.greaterThan(0.05);
			const channels = buffer.toArray();
			expect(channels).to.have.lengthOf(2);
			for (const channel of channels) {
				for (let i = 0; i < channel.length; i++) {
					expect(Number.isFinite(channel[i])).to.equal(true);
				}
			}
		});

		it("handles stereo input to mono output without processor errors", async () => {
			const errors: string[] = [];
			const buffer = await Offline(
				() => {
					const options: Partial<
						FeedbackCombFilterOptions & ToneAudioWorkletOptions
					> = {
						delayTime: 0.05,
						resonance: 0.4,
						workletOptions: {
							channelCount: 2,
							channelCountMode: "explicit",
							outputChannelCount: [1],
						},
					};
					const fbcf = new FeedbackCombFilter(
						options
					).toDestination();
					fbcf.onprocessorerror = (msg) => errors.push(msg);
					const merge = new Merge(2).connect(fbcf);
					new Oscillator(440, "sine").connect(merge, 0, 0).start(0);
					new Oscillator(440, "sine").connect(merge, 0, 1).start(0);
				},
				0.2,
				1
			);
			expect(errors).to.have.lengthOf(0);
			const rmsAtDelay = buffer.getRmsAtTime(0.06);
			const monoRmsAtDelay = Array.isArray(rmsAtDelay)
				? rmsAtDelay[0]
				: rmsAtDelay;
			expect(monoRmsAtDelay).to.be.greaterThan(0.05);
			const rms = buffer.getRmsAtTime(0.1);
			const monoRms = Array.isArray(rms) ? rms[0] : rms;
			expect(monoRms).to.be.greaterThan(0.05);
			const channels = buffer.toArray();
			expect(channels).to.have.lengthOf(1);
			for (let i = 0; i < channels[0].length; i++) {
				expect(Number.isFinite(channels[0][i])).to.equal(true);
			}
		});

		it("delays accurately at max delayTime = 1 without wrapping to 0-sample feedback explosion", async () => {
			const buffer = await Offline(
				() => {
					const fbcf = new FeedbackCombFilter({
						delayTime: 1,
						resonance: 0.9,
					}).toDestination();
					const sig = new Signal(0).connect(fbcf);
					sig.setValueAtTime(1, 0);
					sig.setValueAtTime(0, 0.05);
				},
				1.2,
				1,
				44100
			);
			const samples = buffer.toArray()[0];
			const startSample = Math.floor(0.01 * buffer.sampleRate);
			const endSample = Math.floor(0.99 * buffer.sampleRate);
			let maxAbsBeforeDelay = 0;
			for (let i = startSample; i <= endSample; i++) {
				maxAbsBeforeDelay = Math.max(
					maxAbsBeforeDelay,
					Math.abs(samples[i])
				);
			}
			expect(maxAbsBeforeDelay).to.equal(0);
			expect(buffer.getValueAtTime(1.02)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(1.1)).to.equal(0);

			const zeroDelayBuffer = await Offline(
				() => {
					const fbcf = new FeedbackCombFilter({
						delayTime: 0,
						resonance: 0,
					}).toDestination();
					const sig = new Signal(0).connect(fbcf);
					sig.setValueAtTime(1, 0);
					sig.setValueAtTime(0, 0.05);
				},
				0.1,
				1,
				44100
			);
			expect(zeroDelayBuffer.getValueAtTime(0.02)).to.be.closeTo(1, 0.01);
			expect(zeroDelayBuffer.getValueAtTime(0.08)).to.equal(0);
		});

		it("does not wrap or explode when ramping delayTime up to 1", async () => {
			const buffer = await Offline(
				() => {
					const fbcf = new FeedbackCombFilter({
						delayTime: 0.5,
						resonance: 0.9,
					}).toDestination();
					fbcf.delayTime.setValueAtTime(0.5, 0);
					fbcf.delayTime.linearRampToValueAtTime(1, 0.05);
					const sig = new Signal(0).connect(fbcf);
					sig.setValueAtTime(1, 0);
					sig.setValueAtTime(0, 0.1);
				},
				2.15,
				1,
				44100
			);
			const samples = buffer.toArray()[0];
			const endSample = Math.floor(0.99 * buffer.sampleRate);
			let maxAbsBeforeDelay = 0;
			for (let i = 0; i <= endSample; i++) {
				maxAbsBeforeDelay = Math.max(
					maxAbsBeforeDelay,
					Math.abs(samples[i])
				);
			}
			expect(maxAbsBeforeDelay).to.equal(0);
			expect(buffer.getValueAtTime(1.07)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(1.12)).to.equal(0);
			expect(buffer.getValueAtTime(2.07)).to.be.closeTo(0.9, 0.01);
		});

		it("disposes cleanly on constructor validation failure without creating orphan worklets or leaking listeners", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			const unhandled: unknown[] = [];
			const onUnhandled = (event: PromiseRejectionEvent) => {
				unhandled.push(event.reason);
			};
			window.addEventListener("unhandledrejection", onUnhandled);
			let valid: FeedbackCombFilter | undefined;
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

				expect(getStateChangeCount()).to.equal(0);

				const rangeErrorCases: Array<
					Partial<FeedbackCombFilterOptions>
				> = [
					{ delayTime: 1.5 },
					{ delayTime: -0.1 },
					{ resonance: 1.5 },
					{ resonance: -0.1 },
				];

				for (const badOptions of rangeErrorCases) {
					const disposeBefore = workletDisposeSpy.callCount;
					const gainDisposeBefore = gainDisposeSpy.callCount;
					const paramDisposeBefore = paramDisposeSpy.callCount;
					expect(
						() =>
							new FeedbackCombFilter({
								context: ctx,
								...badOptions,
							})
					).to.throw(RangeError);
					expect(workletDisposeSpy.callCount).to.equal(
						disposeBefore + 1
					);
					const disposedInstance = workletDisposeSpy.lastCall
						.thisValue as FeedbackCombFilter;
					expect(disposedInstance.disposed).to.equal(true);
					expect(gainDisposeSpy.callCount).to.equal(
						gainDisposeBefore + 2
					);
					const expectedParamDisposes =
						"resonance" in badOptions ? 3 : 2;
					expect(paramDisposeSpy.callCount).to.equal(
						paramDisposeBefore + expectedParamDisposes
					);
					expect(getStateChangeCount()).to.equal(0);
				}

				for (const badOptions of [
					{ delayTime: NaN },
					{ resonance: NaN },
				]) {
					const disposeBefore = workletDisposeSpy.callCount;
					expect(
						() =>
							new FeedbackCombFilter({
								context: ctx,
								...badOptions,
							})
					).to.throw(Error);
					expect(workletDisposeSpy.callCount).to.equal(
						disposeBefore + 1
					);
					const disposedInstance = workletDisposeSpy.lastCall
						.thisValue as FeedbackCombFilter;
					expect(disposedInstance.disposed).to.equal(true);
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
						new FeedbackCombFilter({
							context: ctx,
							delayTime: 1.5,
						})
				).to.throw(RangeError);
				await new Promise((resolve) => setTimeout(resolve, 20));
				expect(createWorkletSpy.callCount).to.equal(0);
				expect(getStateChangeCount()).to.equal(0);

				// Subsequent valid construction still creates and disposes its worklet cleanly
				valid = new FeedbackCombFilter({
					context: ctx,
					delayTime: 0.1,
					resonance: 0.5,
				});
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

	it("should be usable with the BitCrusher", (done) => {
		new FeedbackCombFilter();
		new BitCrusher(4);

		const handle = setTimeout(() => {
			window.onunhandledrejection = null;
			done();
		}, 100);

		window.onunhandledrejection = (event) => {
			done(event.reason);
			clearTimeout(handle);
		};
	});
});
