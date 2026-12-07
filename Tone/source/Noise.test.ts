import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { OutputAudio } from "../../test/helper/OutputAudio.js";
import { SourceTests } from "../../test/helper/SourceTests.js";
import { Context } from "../core/context/Context.js";
import { ToneBufferSource } from "./buffer/ToneBufferSource.js";
import { Noise } from "./Noise.js";

describe("Noise", () => {
	// run the common tests
	BasicTests(Noise);
	SourceTests(Noise);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const noise = new Noise().toDestination();
				noise.start(0.1).stop(0.2);
			},
			"noise.wav",
			9
		);
	});

	context("Get/Set", () => {
		it("can be constructed with an options object", () => {
			const noise = new Noise({
				type: "brown",
			});
			expect(noise.type).to.equal("brown");
			noise.dispose();
		});

		it("can be disposed while started", () => {
			const noise = new Noise().toDestination();
			noise.start();
			noise.dispose();
		});

		it("can set the playbackRate in the constructor", () => {
			const noise = new Noise({
				playbackRate: 2,
			});
			expect(noise.playbackRate).to.equal(2);
			noise.dispose();
		});

		it("can set the playbackRate after the noise is started", () => {
			return OutputAudio(() => {
				const noise = new Noise().toDestination();
				noise.start();
				noise.playbackRate = 3;
				expect(noise.playbackRate).to.equal(3);
			});
		});
	});

	context("Fades", () => {
		it("can set the fade in/out", () => {
			const noise = new Noise({
				fadeIn: 0.1,
			});
			expect(noise.fadeIn).to.equal(0.1);
			expect(noise.fadeOut).to.equal(0);
			noise.start();
			noise.fadeIn = 0.2;
			noise.fadeOut = 0.1;
			expect(noise.fadeIn).to.equal(0.2);
			expect(noise.fadeOut).to.equal(0.1);
			noise.dispose();
		});
	});

	context("Type", () => {
		it("can be set to 3 noise types", () => {
			const noise = new Noise();
			const types = ["white", "brown", "pink"];
			types.forEach((type) => {
				// @ts-ignore
				noise.type = type;
				expect(noise.type).to.equal(type);
			});
			noise.dispose();
		});

		it("cant set invalid type", () => {
			const noise = new Noise();
			expect(() => {
				// @ts-ignore
				noise.type = "else";
			}).to.throw(Error);
			noise.dispose();
		});

		it("outputs white noise", () => {
			return OutputAudio(() => {
				const noise = new Noise("white");
				noise.toDestination();
				noise.start();
			});
		});

		it("outputs pink noise", () => {
			return OutputAudio(() => {
				const noise = new Noise("pink");
				noise.toDestination();
				noise.start();
			});
		});

		it("outputs brown noise", () => {
			return OutputAudio(() => {
				const noise = new Noise("brown");
				noise.toDestination();
				noise.start();
			});
		});

		it("can set the type after the noise is started", () => {
			return OutputAudio(() => {
				const noise = new Noise();
				noise.toDestination();
				noise.start();
				noise.type = "brown";
			});
		});

		it("stops the previous source and preserves a pending scheduled stop when switching type", async () => {
			const onstopSpy = sinon.spy();
			const buffer = await Offline(
				() => {
					const noise = new Noise({
						onstop: onstopSpy,
						type: "white",
					}).toDestination();
					noise.start(0).stop(0.1);
					const activeSources = (
						noise as unknown as { _activeSources: Set<unknown> }
					)._activeSources;
					return [
						atTime(0.05, () => {
							noise.type = "pink";
						}),
						atTime(0.06, () => {
							expect(activeSources.size).to.equal(1);
							expect(onstopSpy.callCount).to.equal(0);
						}),
						atTime(0.07, () => {
							noise.type = "brown";
						}),
						atTime(0.085, () => {
							expect(activeSources.size).to.equal(1);
							expect(onstopSpy.callCount).to.equal(0);
						}),
						atTime(0.2, () => {
							expect(noise.state).to.equal("stopped");
							expect(activeSources.size).to.equal(0);
						}),
					];
				},
				0.25,
				1,
				44100
			);
			let maxActiveSample = 0;
			buffer.forEachBetween(
				(sample) => {
					maxActiveSample = Math.max(
						maxActiveSample,
						Math.abs(sample)
					);
				},
				0.01,
				0.09
			);
			expect(maxActiveSample).to.be.greaterThan(0.01);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.12,
				0.24
			);
			expect(onstopSpy.callCount).to.equal(1);
		});

		it("does not extend a fading-out source or fire spurious onstop during rapid type switches", async () => {
			const onstopSpy = sinon.spy();
			const buffer = await Offline(
				() => {
					const noise = new Noise({
						fadeOut: 0.04,
						onstop: onstopSpy,
						type: "white",
					}).toDestination();
					noise.start(0).stop(0.1);
					const activeSources = (
						noise as unknown as { _activeSources: Set<unknown> }
					)._activeSources;
					return [
						atTime(0.03, () => {
							noise.type = "pink";
						}),
						atTime(0.05, () => {
							noise.type = "brown";
						}),
						atTime(0.08, () => {
							expect(activeSources.size).to.equal(2);
							expect(onstopSpy.callCount).to.equal(0);
						}),
						atTime(0.18, () => {
							expect(noise.state).to.equal("stopped");
							expect(activeSources.size).to.equal(0);
						}),
					];
				},
				0.25,
				1,
				44100
			);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.16,
				0.24
			);
			expect(onstopSpy.callCount).to.equal(1);
		});

		it("preserves future scheduled segments when switching type during an active segment", async () => {
			const onstopSpy = sinon.spy();
			const buffer = await Offline(
				() => {
					const noise = new Noise({
						onstop: onstopSpy,
						type: "white",
					}).toDestination();
					noise.start(0).stop(0.1).start(0.15).stop(0.2);
					const activeSources = (
						noise as unknown as { _activeSources: Set<unknown> }
					)._activeSources;
					return [
						atTime(0.05, () => {
							noise.type = "pink";
						}),
						atTime(0.12, () => {
							expect(noise.state).to.equal("stopped");
							expect(onstopSpy.callCount).to.equal(1);
						}),
						atTime(0.23, () => {
							expect(noise.state).to.equal("stopped");
							expect(activeSources.size).to.equal(0);
						}),
					];
				},
				0.25,
				1,
				44100
			);
			let maxSecondSegment = 0;
			buffer.forEachBetween(
				(sample) => {
					maxSecondSegment = Math.max(
						maxSecondSegment,
						Math.abs(sample)
					);
				},
				0.16,
				0.19
			);
			expect(maxSecondSegment).to.be.greaterThan(0.01);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.11,
				0.14
			);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.21,
				0.24
			);
			expect(onstopSpy.callCount).to.equal(2);

			const openFutureOnstop = sinon.spy();
			const openFutureBuffer = await Offline(
				() => {
					const noise = new Noise({
						onstop: openFutureOnstop,
						type: "white",
					}).toDestination();
					noise.start(0).stop(0.1).start(0.15);
					const activeSources = (
						noise as unknown as { _activeSources: Set<unknown> }
					)._activeSources;
					return [
						atTime(0.05, () => {
							noise.type = "pink";
						}),
						atTime(0.18, () => {
							noise.stop(0.2);
						}),
						atTime(0.23, () => {
							expect(noise.state).to.equal("stopped");
							expect(activeSources.size).to.equal(0);
						}),
					];
				},
				0.25,
				1,
				44100
			);
			let maxOpenFuture = 0;
			openFutureBuffer.forEachBetween(
				(sample) => {
					maxOpenFuture = Math.max(maxOpenFuture, Math.abs(sample));
				},
				0.16,
				0.19
			);
			expect(maxOpenFuture).to.be.greaterThan(0.01);
			openFutureBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.21,
				0.24
			);
			expect(openFutureOnstop.callCount).to.equal(2);
		});
	});

	context("Disposal", () => {
		it("disposes active buffer source without scheduling a timeout or firing onstop", async () => {
			const ctx = new Context({ clockSource: "offline" });
			let noise: Noise | undefined;
			try {
				const onstopSpy = sinon.spy();
				const timeoutMap = (
					ctx as unknown as {
						_timeoutMap: Map<number, unknown>;
					}
				)._timeoutMap;
				const initialTimeouts = timeoutMap.size;

				noise = new Noise({
					context: ctx,
					onstop: onstopSpy,
				}).start();
				const activeSource = (
					noise as unknown as {
						_source: ToneBufferSource | null;
					}
				)._source;
				expect(activeSource).to.not.be.null;
				expect(activeSource?.disposed).to.be.false;

				noise.dispose();
				expect(noise.disposed).to.be.true;
				expect(activeSource?.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);

				noise.dispose();
				expect(noise.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);
				expect(onstopSpy.called).to.be.false;
			} finally {
				noise?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("disposes pending-stop and switched buffer sources and clears their timeouts on dispose", async () => {
			const ctx = new Context({ clockSource: "offline" });
			let noise: Noise | undefined;
			let switchedNoise: Noise | undefined;
			try {
				const timeoutMap = (
					ctx as unknown as {
						_timeoutMap: Map<number, unknown>;
					}
				)._timeoutMap;
				const initialTimeouts = timeoutMap.size;

				// Case 1: dispose() after a scheduled future stop(0.5)
				const onstopSpy = sinon.spy();
				noise = new Noise({
					context: ctx,
					onstop: onstopSpy,
				}).start(0);
				const pendingStopSource = (
					noise as unknown as {
						_source: ToneBufferSource | null;
					}
				)._source;
				noise.stop(0.5);
				expect(pendingStopSource).to.not.be.null;
				expect(pendingStopSource?.disposed).to.be.false;
				expect(timeoutMap.size).to.be.greaterThan(initialTimeouts);

				noise.dispose();
				expect(pendingStopSource?.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);
				expect(onstopSpy.called).to.be.false;

				// Case 2: dispose() after switching type while started
				switchedNoise = new Noise({ context: ctx }).start(0);
				const firstSource = (
					switchedNoise as unknown as {
						_source: ToneBufferSource | null;
					}
				)._source;
				switchedNoise.type = "pink";
				const secondSource = (
					switchedNoise as unknown as {
						_source: ToneBufferSource | null;
					}
				)._source;
				expect(firstSource).to.not.equal(secondSource);

				switchedNoise.dispose();
				expect(firstSource?.disposed).to.be.true;
				expect(secondSource?.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);
			} finally {
				noise?.dispose();
				switchedNoise?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});
	});

	context("Stop and Restart", () => {
		it("stops an already-scheduled source earlier without leaking audio or firing duplicate onstop", async () => {
			const onstopTimes: number[] = [];
			const buffer = await Offline(
				(context) => {
					const noise = new Noise({
						onstop: () => onstopTimes.push(context.currentTime),
					}).toDestination();
					noise.start(0).stop(0.5);
					noise.stop(0.1);
				},
				0.6,
				1,
				44100
			);
			let maxBeforeStop = 0;
			buffer.forEachBetween(
				(sample) => {
					maxBeforeStop = Math.max(maxBeforeStop, Math.abs(sample));
				},
				0.02,
				0.08
			);
			expect(maxBeforeStop).to.be.greaterThan(0.01);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.15,
				0.45
			);
			expect(onstopTimes.length).to.equal(1);
			expect(onstopTimes[0]).to.be.closeTo(0.1, 0.02);
		});

		it("silences future segments on early stop and restarts the active segment without duplicate onstop", async () => {
			const earlyOnstopTimes: number[] = [];
			const earlyStopBuffer = await Offline(
				(context) => {
					const noise = new Noise({
						onstop: () =>
							earlyOnstopTimes.push(context.currentTime),
					}).toDestination();
					noise.start(0).stop(0.2).start(0.3).stop(0.5);
					noise.stop(0.1);
				},
				0.6,
				1,
				44100
			);
			let maxBeforeEarlyStop = 0;
			earlyStopBuffer.forEachBetween(
				(sample) => {
					maxBeforeEarlyStop = Math.max(
						maxBeforeEarlyStop,
						Math.abs(sample)
					);
				},
				0.02,
				0.08
			);
			expect(maxBeforeEarlyStop).to.be.greaterThan(0.01);
			earlyStopBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.15,
				0.55
			);
			expect(earlyOnstopTimes.length).to.equal(1);
			expect(earlyOnstopTimes[0]).to.be.closeTo(0.1, 0.02);

			const restartOnstopTimes: number[] = [];
			const restartBuffer = await Offline(
				(context) => {
					const noise = new Noise({
						onstop: () =>
							restartOnstopTimes.push(context.currentTime),
					}).toDestination();
					const activeSources = (
						noise as unknown as {
							_activeSources: Set<ToneBufferSource>;
						}
					)._activeSources;
					noise.start(0).stop(0.2).start(0.3).stop(0.5);
					expect(activeSources.size).to.equal(2);
					const [firstSource, secondSource] =
						Array.from(activeSources);
					noise.restart(0.1);
					expect(activeSources.size).to.equal(1);
					expect(firstSource.disposed).to.be.false;
					expect(secondSource.disposed).to.be.true;
					noise.stop(0.6);
				},
				0.7,
				1,
				44100
			);
			let maxBeforeOldStop = 0;
			restartBuffer.forEachBetween(
				(sample) => {
					maxBeforeOldStop = Math.max(
						maxBeforeOldStop,
						Math.abs(sample)
					);
				},
				0.02,
				0.08
			);
			expect(maxBeforeOldStop).to.be.greaterThan(0.01);
			let maxAcrossOldGap = 0;
			restartBuffer.forEachBetween(
				(sample) => {
					maxAcrossOldGap = Math.max(
						maxAcrossOldGap,
						Math.abs(sample)
					);
				},
				0.22,
				0.28
			);
			expect(maxAcrossOldGap).to.be.greaterThan(0.01);
			let maxAfterOldGap = 0;
			restartBuffer.forEachBetween(
				(sample) => {
					maxAfterOldGap = Math.max(maxAfterOldGap, Math.abs(sample));
				},
				0.35,
				0.55
			);
			expect(maxAfterOldGap).to.be.greaterThan(0.01);
			restartBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.62,
				0.68
			);
			expect(restartOnstopTimes.length).to.equal(1);
			expect(restartOnstopTimes[0]).to.be.closeTo(0.6, 0.02);
		});

		it("stays audible and reaches full amplitude when restarting a stop scheduled during fadeIn or sub-sample", async () => {
			// 1. Stop strictly before fadeIn finishes: fadeIn = 0.2, stop(0.1), restart(0.05), stop(0.4)
			const midFadeStops: number[] = [];
			const midFadeBuffer = await Offline(
				(context) => {
					const noise = new Noise({
						fadeIn: 0.2,
						onstop: () => midFadeStops.push(context.currentTime),
					}).toDestination();
					const activeSources = (
						noise as unknown as {
							_activeSources: Set<ToneBufferSource>;
						}
					)._activeSources;
					noise.start(0).stop(0.1);
					noise.restart(0.05);
					noise.stop(0.4);
					return atTime(0.45, () => {
						expect(activeSources.size).to.equal(0);
					});
				},
				0.5,
				1,
				44100
			);
			let maxMidFadeEarly = 0;
			midFadeBuffer.forEachBetween(
				(sample) => {
					maxMidFadeEarly = Math.max(
						maxMidFadeEarly,
						Math.abs(sample)
					);
				},
				0.12,
				0.2
			);
			expect(maxMidFadeEarly).to.be.greaterThan(0.1);
			let maxMidFadeFull = 0;
			midFadeBuffer.forEachBetween(
				(sample) => {
					maxMidFadeFull = Math.max(maxMidFadeFull, Math.abs(sample));
				},
				0.28,
				0.38
			);
			expect(maxMidFadeFull).to.be.greaterThan(0.85);
			midFadeBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.42,
				0.48
			);
			expect(midFadeStops.length).to.equal(1);
			expect(midFadeStops[0]).to.be.closeTo(0.4, 0.02);

			// 2. Boundary stop === fadeIn: fadeIn = 0.2, stop(0.2), restart(0.1), stop(0.4)
			const boundaryStops: number[] = [];
			const boundaryBuffer = await Offline(
				(context) => {
					const noise = new Noise({
						fadeIn: 0.2,
						onstop: () => boundaryStops.push(context.currentTime),
					}).toDestination();
					noise.start(0).stop(0.2);
					noise.restart(0.1);
					noise.stop(0.4);
				},
				0.5,
				1,
				44100
			);
			let maxBoundaryEarly = 0;
			boundaryBuffer.forEachBetween(
				(sample) => {
					maxBoundaryEarly = Math.max(
						maxBoundaryEarly,
						Math.abs(sample)
					);
				},
				0.21,
				0.29
			);
			expect(maxBoundaryEarly).to.be.greaterThan(0.1);
			let maxBoundaryFull = 0;
			boundaryBuffer.forEachBetween(
				(sample) => {
					maxBoundaryFull = Math.max(
						maxBoundaryFull,
						Math.abs(sample)
					);
				},
				0.31,
				0.39
			);
			expect(maxBoundaryFull).to.be.greaterThan(0.85);
			boundaryBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.42,
				0.48
			);
			expect(boundaryStops.length).to.equal(1);
			expect(boundaryStops[0]).to.be.closeTo(0.4, 0.02);

			// 3. Straddling fadeOut: fadeIn = 0.2, fadeOut = 0.1, stop(0.15), restart(0.05) reaches full gain (not stuck at 0.75)
			const fadeOutStops: number[] = [];
			const fadeOutBuffer = await Offline(
				(context) => {
					const noise = new Noise({
						fadeIn: 0.2,
						fadeOut: 0.1,
						onstop: () => fadeOutStops.push(context.currentTime),
					}).toDestination();
					noise.start(0).stop(0.15);
					noise.restart(0.05);
					noise.stop(0.45);
				},
				0.65,
				1,
				44100
			);
			let maxFadeOutFull = 0;
			fadeOutBuffer.forEachBetween(
				(sample) => {
					maxFadeOutFull = Math.max(maxFadeOutFull, Math.abs(sample));
				},
				0.28,
				0.42
			);
			expect(maxFadeOutFull).to.be.greaterThan(0.85);
			fadeOutBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.57,
				0.63
			);
			expect(fadeOutStops.length).to.equal(1);
			expect(fadeOutStops[0]).to.be.closeTo(0.55, 0.02);

			// 4. Sub-sample stop with fadeIn = 0 and post-start fadeIn mutation
			const subSampleStops: number[] = [];
			const subSampleBuffer = await Offline(
				(context) => {
					const noise = new Noise({
						onstop: () => subSampleStops.push(context.currentTime),
					}).toDestination();
					noise.start(0).stop(1e-5);
					noise.restart(5e-6);
					noise.stop(0.2);
				},
				0.25,
				1,
				44100
			);
			let maxSubSample = 0;
			subSampleBuffer.forEachBetween(
				(sample) => {
					maxSubSample = Math.max(maxSubSample, Math.abs(sample));
				},
				0.02,
				0.18
			);
			expect(maxSubSample).to.be.greaterThan(0.85);
			expect(subSampleStops.length).to.equal(1);
			expect(subSampleStops[0]).to.be.closeTo(0.2, 0.02);

			const mutatedFadeStops: number[] = [];
			const mutatedFadeBuffer = await Offline(
				(context) => {
					const noise = new Noise({
						fadeIn: 0.2,
						onstop: () =>
							mutatedFadeStops.push(context.currentTime),
					}).toDestination();
					noise.start(0);
					noise.fadeIn = 0;
					noise.stop(0.1);
					noise.restart(0.05);
					noise.stop(0.3);
				},
				0.35,
				1,
				44100
			);
			let maxMutatedFade = 0;
			mutatedFadeBuffer.forEachBetween(
				(sample) => {
					maxMutatedFade = Math.max(maxMutatedFade, Math.abs(sample));
				},
				0.12,
				0.28
			);
			expect(maxMutatedFade).to.be.greaterThan(0.85);
			expect(mutatedFadeStops.length).to.equal(1);
			expect(mutatedFadeStops[0]).to.be.closeTo(0.3, 0.02);
		});

		it("preserves onstop and active noise type across lookAhead stop and restart after switching type", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			const createdNoises: Noise[] = [];
			const trackedSources: Set<ToneBufferSource> = new Set();
			const trackSources = (noise: Noise): void => {
				const active = (
					noise as unknown as {
						_activeSources: Set<ToneBufferSource>;
					}
				)._activeSources;
				active.forEach((source) => trackedSources.add(source));
			};
			try {
				let fakeTime = 0;
				sinon.stub(ctx, "currentTime").get(() => fakeTime);
				sinon
					.stub(ctx, "now")
					.callsFake(() => fakeTime + ctx.lookAhead);

				// 1. start(0) -> type = "pink" -> stop() emits onstop once
				const spy1 = sinon.spy();
				const n1 = new Noise({ context: ctx, onstop: spy1 }).start(0);
				createdNoises.push(n1);
				trackSources(n1);
				n1.type = "pink";
				trackSources(n1);
				n1.stop();
				fakeTime = 0.25;
				ctx.emit("tick");
				expect(spy1.callCount).to.equal(1);
				expect(
					(
						n1 as unknown as {
							_activeSources: Set<ToneBufferSource>;
						}
					)._activeSources.size
				).to.equal(0);

				// 2. start() -> type = "pink" -> stop() emits onstop once
				fakeTime = 0;
				const spy2 = sinon.spy();
				const n2 = new Noise({ context: ctx, onstop: spy2 }).start();
				createdNoises.push(n2);
				trackSources(n2);
				n2.type = "pink";
				trackSources(n2);
				n2.stop();
				fakeTime = 0.25;
				ctx.emit("tick");
				expect(spy2.callCount).to.equal(1);
				expect(
					(
						n2 as unknown as {
							_activeSources: Set<ToneBufferSource>;
						}
					)._activeSources.size
				).to.equal(0);

				// 3. Rapid repeated set type inside lookAhead -> stop() emits onstop once
				fakeTime = 0;
				const spy3 = sinon.spy();
				const n3 = new Noise({ context: ctx, onstop: spy3 }).start(0);
				createdNoises.push(n3);
				trackSources(n3);
				n3.type = "pink";
				trackSources(n3);
				n3.type = "brown";
				trackSources(n3);
				n3.stop();
				fakeTime = 0.25;
				ctx.emit("tick");
				expect(spy3.callCount).to.equal(1);

				// 4. Multi-segment: earlier completed segment does not drop onstop for switched segment
				fakeTime = 0;
				const spy4 = sinon.spy();
				const n4 = new Noise({ context: ctx, onstop: spy4 })
					.start(0)
					.stop(0.05)
					.start(0.08)
					.stop(0.5);
				createdNoises.push(n4);
				trackSources(n4);
				n4.type = "pink";
				trackSources(n4);
				n4.stop();
				fakeTime = 0.25;
				ctx.emit("tick");
				expect(spy4.callCount).to.equal(2);

				// 5. start(0) -> type = "pink" -> stop(0.05) disposes pending pink source and still emits onstop once
				fakeTime = 0;
				const spy5 = sinon.spy();
				const n5 = new Noise({ context: ctx, onstop: spy5 }).start(0);
				createdNoises.push(n5);
				const n5Internal = n5 as unknown as {
					_source: ToneBufferSource | null;
				};
				trackSources(n5);
				n5.type = "pink";
				const n5Pink = n5Internal._source;
				trackSources(n5);
				n5.stop(0.05);
				expect(n5Pink?.disposed).to.be.true;
				fakeTime = 0.25;
				ctx.emit("tick");
				expect(spy5.callCount).to.equal(1);

				// 6. start(0) -> type = "pink" -> restart(0.05) uses pink buffer (not stale white) and emits onstop once
				fakeTime = 0;
				const spy6 = sinon.spy();
				const n6 = new Noise({
					context: ctx,
					onstop: spy6,
					type: "white",
				}).start(0);
				createdNoises.push(n6);
				const n6Internal = n6 as unknown as {
					_source: ToneBufferSource | null;
					_activeSources: Set<ToneBufferSource>;
				};
				const whiteSource = n6Internal._source;
				const whiteAudioBuffer = whiteSource?.buffer.get();
				trackSources(n6);
				n6.type = "pink";
				const pendingPinkSource = n6Internal._source;
				const pinkAudioBuffer = pendingPinkSource?.buffer.get();
				expect(pinkAudioBuffer !== whiteAudioBuffer).to.equal(true);
				trackSources(n6);
				n6.restart(0.05);
				trackSources(n6);
				const restartedSource = n6Internal._source;
				expect(pendingPinkSource?.disposed).to.be.true;
				expect(restartedSource).to.not.be.null;
				expect(restartedSource !== whiteSource).to.equal(true);
				expect(
					restartedSource?.buffer.get() === pinkAudioBuffer
				).to.equal(true);
				n6.stop(0.2);
				fakeTime = 0.12;
				ctx.emit("tick");
				expect(spy6.callCount).to.equal(0);
				expect(n6Internal._activeSources.size).to.equal(1);
				fakeTime = 0.25;
				ctx.emit("tick");
				expect(spy6.callCount).to.equal(1);
				expect(n6Internal._activeSources.size).to.equal(0);

				// 7. Rapid set type inside lookAhead -> restart(0.05) uses latest type ("brown") and emits onstop once
				fakeTime = 0;
				const spy7 = sinon.spy();
				const n7 = new Noise({
					context: ctx,
					onstop: spy7,
					type: "white",
				}).start(0);
				createdNoises.push(n7);
				const n7Internal = n7 as unknown as {
					_source: ToneBufferSource | null;
					_activeSources: Set<ToneBufferSource>;
				};
				trackSources(n7);
				n7.type = "pink";
				trackSources(n7);
				n7.type = "brown";
				const brownAudioBuffer = n7Internal._source?.buffer.get();
				trackSources(n7);
				n7.restart(0.05);
				trackSources(n7);
				expect(
					n7Internal._source?.buffer.get() === brownAudioBuffer
				).to.equal(true);
				n7.stop(0.2);
				fakeTime = 0.25;
				ctx.emit("tick");
				expect(spy7.callCount).to.equal(1);
				expect(n7Internal._activeSources.size).to.equal(0);

				// 8. start(0) -> type = "pink" -> stop(0.08) -> restart(0.05) does not revive promoted white source
				fakeTime = 0;
				const spy8 = sinon.spy();
				const n8 = new Noise({
					context: ctx,
					onstop: spy8,
					type: "white",
				}).start(0);
				createdNoises.push(n8);
				const n8Internal = n8 as unknown as {
					_source: ToneBufferSource | null;
					_activeSources: Set<ToneBufferSource>;
				};
				trackSources(n8);
				n8.type = "pink";
				const n8PinkBuffer = n8Internal._source?.buffer.get();
				trackSources(n8);
				n8.stop(0.08);
				n8.restart(0.05);
				trackSources(n8);
				expect(
					n8Internal._source?.buffer.get() === n8PinkBuffer
				).to.equal(true);
				n8.stop(0.2);
				fakeTime = 0.25;
				ctx.emit("tick");
				expect(spy8.callCount).to.equal(1);
				expect(n8Internal._activeSources.size).to.equal(0);
			} finally {
				createdNoises.forEach((noise) => noise.dispose());
				trackedSources.forEach((source) => {
					if (!source.disposed) {
						source.dispose();
					}
				});
				await ctx.close();
				ctx.dispose();
				sinon.restore();
			}
		});
	});
});
