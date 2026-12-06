import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { atTime, Offline } from "../../../test/helper/Offline.js";
import { OutputAudio } from "../../../test/helper/OutputAudio.js";
import { SignalConnectAndDisconnect } from "../../../test/helper/SignalTests.js";
import { Context } from "../../core/context/Context.js";
import { Signal } from "../../signal/Signal.js";
import { LFO, LFOOptions } from "./LFO.js";
import { ToneOscillatorNode } from "./ToneOscillatorNode.js";

describe("LFO", () => {
	BasicTests(LFO);
	SignalConnectAndDisconnect(LFO);

	context("API", () => {
		it("can get the current state", () => {
			const lfo = new LFO();
			expect(lfo.state).to.equal("stopped");
			lfo.start();
			expect(lfo.state).to.equal("started");
			lfo.dispose();
		});
	});

	context("Low Oscillations", () => {
		it("can be started and stopped", () => {
			const lfo = new LFO();
			lfo.start();
			lfo.stop();
			lfo.dispose();
		});

		it("can be constructed with an object", () => {
			const lfo = new LFO({
				frequency: 0.3,
				type: "triangle2",
			});
			expect(lfo.type).to.equal("triangle2");
			expect(lfo.frequency.value).to.be.closeTo(0.3, 0.001);
			lfo.dispose();
		});

		it("handles getters/setters as objects", () => {
			return Offline(() => {
				const lfo = new LFO();
				const values = {
					frequency: "8n",
					max: 2,
					min: -1,
					phase: 180,
					type: "square",
				} as Partial<LFOOptions>;
				lfo.set(values);
				expect(lfo.get()).to.contain.keys(Object.keys(values));
				expect(lfo.type).to.equal(values.type);
				expect(lfo.min).to.equal(values.min);
				expect(lfo.max).to.equal(values.max);
				expect(lfo.phase).to.equal(values.phase);
				expect(lfo.frequency.value).to.be.closeTo(4, 0.1);
				lfo.dispose();
			});
		});

		it("outputs a signal", () => {
			return OutputAudio(() => {
				const lfo = new LFO(100, 10, 20);
				lfo.toDestination();
				lfo.start();
			});
		});

		it("can be creates an oscillation in a specific range", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO(100, 10, 20).toDestination();
				lfo.start();
			});
			expect(buffer.min()).to.be.gte(10);
			expect(buffer.max()).to.be.lte(20);
		});

		it("can change the oscillation range", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO(100, 10, 20).toDestination();
				lfo.start();
				lfo.min = 15;
				lfo.max = 18;
			});
			expect(buffer.min()).to.be.gte(15);
			expect(buffer.max()).to.be.lte(18);
		});

		it("initially outputs a signal at the center of its phase", async () => {
			const buffer = await Offline(() => {
				new LFO(100, 10, 20).toDestination();
			});
			expect(buffer.value()).to.be.closeTo(15, 0.1);
		});

		it("outputs a signal at the correct phase angle", async () => {
			const buffer = await Offline(() => {
				new LFO({
					min: 0,
					phase: 90,
				}).toDestination();
			});
			expect(buffer.value()).to.be.closeTo(0, 0.1);
		});

		it("outputs the right phase when setting a new phase", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO({
					max: 1,
					min: -1,
					phase: 0,
				}).toDestination();
				lfo.phase = 270;
			});
			expect(buffer.value()).to.be.closeTo(1, 0.1);
		});

		it("can convert to other units", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO({
					frequency: 20,
					max: 5,
					min: -20,
					units: "decibels",
				}).toDestination();
				lfo.start();
			});
			expect(buffer.min()).to.be.closeTo(0.099, 0.01);
			expect(buffer.max()).to.be.closeTo(1.78, 0.01);
		});

		it("can converts to the units of the connecting node", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO(20, -35, -10);
				const signal = new Signal(0, "decibels");
				expect(lfo.units).to.equal("number");
				lfo.toDestination();
				lfo.connect(signal);
				expect(lfo.units).to.equal("decibels");
				lfo.start();
			});
			expect(buffer.min()).to.be.closeTo(0.017, 0.01);
			expect(buffer.max()).to.be.closeTo(0.31, 0.01);
		});

		it("does not convert to the connected value if that is not set to convert", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO(20, -35, -10);
				const signal = new Signal({
					convert: false,
					units: "decibels",
					value: 0,
				});
				expect(lfo.units).to.equal("number");
				lfo.toDestination();
				lfo.connect(signal);
				expect(lfo.units).to.equal("decibels");
				lfo.start();
			});
			expect(buffer.min()).to.be.closeTo(-35, 0.01);
			expect(buffer.max()).to.be.closeTo(-10, 0.01);
		});

		it("can sync the frequency to the Transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const lfo = new LFO(2);
				lfo.sync();
				lfo.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
				// transport.start(0)
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(4, 0.1);
		});

		it("can unsync the frequency to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const lfo = new LFO(2);
				lfo.sync();
				lfo.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
				lfo.unsync();
				transport.start(0);
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(2, 0.1);
		});

		it("can adjust the amplitude", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO(10, -10, 10);
				lfo.amplitude.value = 0.5;
				lfo.toDestination();
				lfo.start();
			}, 0.1);
			expect(buffer.min()).to.be.closeTo(-5, 0.1);
			expect(buffer.max()).to.be.closeTo(5, 0.1);
		});

		it("can adjust the amplitude not centered at 0", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO(10, 400, 4000);
				lfo.amplitude.value = 0.5;
				lfo.toDestination();
				lfo.start();
			}, 0.1);
			expect(buffer.min()).to.be.closeTo(1300, 1);
			expect(buffer.max()).to.be.closeTo(3100, 1);
		});

		it("can pass in partials to the constructor", () => {
			const lfo = new LFO({
				type: "custom",
				partials: [0, 2, 3],
			});
			expect(lfo.partials).to.deep.equal([0, 2, 3]);
			lfo.partials = [1, 2, 3];
			expect(lfo.partials).to.deep.equal([1, 2, 3]);
		});

		it("does not inject DC offset when changing phase or type while started", async () => {
			const phaseBuffer = await Offline(() => {
				const lfo = new LFO(10, 400, 4000).toDestination().start(0);
				return atTime(0.05, () => {
					lfo.phase = 270;
				});
			}, 0.35);
			let phaseMin = Infinity;
			let phaseMax = -Infinity;
			phaseBuffer.forEachBetween(
				(sample) => {
					phaseMin = Math.min(phaseMin, sample);
					phaseMax = Math.max(phaseMax, sample);
				},
				0.06,
				0.35
			);
			expect(phaseMin).to.be.gte(395);
			expect(phaseMax).to.be.lte(4005);
			expect(phaseMin).to.be.lt(410);
			expect(phaseMax).to.be.gt(3990);

			const typeBuffer = await Offline(() => {
				const lfo = new LFO({
					frequency: 10,
					max: 4000,
					min: 400,
					phase: 270,
				})
					.toDestination()
					.start(0);
				return atTime(0.05, () => {
					lfo.type = "square";
				});
			}, 0.35);
			let typeMin = Infinity;
			let typeMax = -Infinity;
			typeBuffer.forEachBetween(
				(sample) => {
					typeMin = Math.min(typeMin, sample);
					typeMax = Math.max(typeMax, sample);
				},
				0.06,
				0.35
			);
			expect(typeMin).to.be.gte(395);
			expect(typeMax).to.be.lte(4005);
			expect(typeMin).to.be.lt(800);
			expect(typeMax).to.be.gt(3600);
		});

		it("preserves future scheduled start when phase is changed before start", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO(10, 400, 4000).toDestination();
				lfo.start(0.1);
				lfo.phase = 270;
			}, 0.35);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(4000, 1);
				},
				0.01,
				0.09
			);
			let min = Infinity;
			let max = -Infinity;
			buffer.forEachBetween(
				(sample) => {
					min = Math.min(min, sample);
					max = Math.max(max, sample);
				},
				0.12,
				0.35
			);
			expect(min).to.be.gte(395);
			expect(max).to.be.lte(4005);
			expect(min).to.be.lt(410);
			expect(max).to.be.gt(3990);
		});

		it("handles custom type with empty partials without throwing NaN", async () => {
			const buffer = await Offline(() => {
				new LFO({
					max: 20,
					min: 10,
					partials: [],
					type: "custom",
				}).toDestination();
			});
			expect(buffer.value()).to.be.closeTo(15, 0.01);
		});

		it("unsyncs frequency from Transport on dispose", async () => {
			await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const lfo = new LFO(2);
				lfo.sync();
				expect(syncedSignals.length).to.equal(1);

				lfo.dispose();
				expect(lfo.disposed).to.be.true;
				expect(syncedSignals.length).to.equal(0);

				lfo.dispose();
				expect(syncedSignals.length).to.equal(0);
			});
		});

		it("does not re-inject stopped phase DC offset when started immediately with non-zero lookAhead", async () => {
			const stoppedBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
					type: "triangle",
				}).toDestination();
			}, 0.25);
			stoppedBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0, 0.05);
				},
				0.01,
				0.08
			);

			const constructorBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const lfo = new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
					type: "triangle",
				}).toDestination();
				lfo.start(lfo.immediate());
			}, 0.35);
			let constructorMin = Infinity;
			let constructorMax = -Infinity;
			constructorBuffer.forEachBetween(
				(sample) => {
					constructorMin = Math.min(constructorMin, sample);
					constructorMax = Math.max(constructorMax, sample);
				},
				0.12,
				0.35
			);
			expect(constructorMin).to.be.gte(-0.05);
			expect(constructorMax).to.be.lte(1.05);
			expect(constructorMin).to.be.lt(0.05);
			expect(constructorMax).to.be.gt(0.95);

			const setterBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const lfo = new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					type: "triangle",
				}).toDestination();
				lfo.phase = 90;
				lfo.start(lfo.immediate());
			}, 0.35);
			let setterMin = Infinity;
			let setterMax = -Infinity;
			setterBuffer.forEachBetween(
				(sample) => {
					setterMin = Math.min(setterMin, sample);
					setterMax = Math.max(setterMax, sample);
				},
				0.12,
				0.35
			);
			expect(setterMin).to.be.gte(-0.05);
			expect(setterMax).to.be.lte(1.05);
			expect(setterMin).to.be.lt(0.05);
			expect(setterMax).to.be.gt(0.95);
		});

		it("applies constructor units and range immediately before lookAhead", async () => {
			const buffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const lfo = new LFO({
					frequency: 20,
					max: 5,
					min: -20,
					units: "decibels",
				}).toDestination();
				lfo.start(lfo.immediate());
			}, 0.25);
			let min = Infinity;
			let max = -Infinity;
			buffer.forEachBetween(
				(sample) => {
					min = Math.min(min, sample);
					max = Math.max(max, sample);
				},
				0.01,
				0.08
			);
			expect(min).to.be.gt(0.05);
			expect(min).to.be.lt(0.15);
			expect(max).to.be.gt(1.5);
			expect(max).to.be.lt(2.0);
		});

		it("does not reschedule min/max in connect() when units and convert already match", async () => {
			let minSetCalls = 0;
			let maxSetCalls = 0;
			let mismatchConvert = true;
			let mismatchMinSetCalls = 0;
			let mismatchMaxSetCalls = 0;
			const buffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const lfo = new LFO({
					frequency: 20,
					max: 5,
					min: -20,
					units: "decibels",
				});
				const signal = new Signal({
					units: "decibels",
					value: 0,
				}).toDestination();
				try {
					const minSpy = sinon.spy(LFO.prototype, "min", [
						"get",
						"set",
					]);
					const maxSpy = sinon.spy(LFO.prototype, "max", [
						"get",
						"set",
					]);
					lfo.connect(signal);
					minSetCalls = minSpy.set.callCount;
					maxSetCalls = maxSpy.set.callCount;
				} finally {
					sinon.restore();
				}
				lfo.start(lfo.immediate());

				const mismatchLfo = new LFO({
					frequency: 20,
					max: 5,
					min: -20,
					units: "decibels",
				});
				const rawSignal = new Signal({
					convert: false,
					units: "decibels",
					value: 0,
				});
				try {
					const mismatchMinSpy = sinon.spy(LFO.prototype, "min", [
						"get",
						"set",
					]);
					const mismatchMaxSpy = sinon.spy(LFO.prototype, "max", [
						"get",
						"set",
					]);
					mismatchLfo.connect(rawSignal);
					mismatchConvert = mismatchLfo.convert;
					mismatchMinSetCalls = mismatchMinSpy.set.callCount;
					mismatchMaxSetCalls = mismatchMaxSpy.set.callCount;
				} finally {
					sinon.restore();
					mismatchLfo.dispose();
					rawSignal.dispose();
				}
			}, 0.25);
			expect(minSetCalls).to.equal(0);
			expect(maxSetCalls).to.equal(0);
			expect(mismatchConvert).to.equal(false);
			expect(mismatchMinSetCalls).to.equal(1);
			expect(mismatchMaxSetCalls).to.equal(1);
			let min = Infinity;
			let max = -Infinity;
			buffer.forEachBetween(
				(sample) => {
					min = Math.min(min, sample);
					max = Math.max(max, sample);
				},
				0.01,
				0.08
			);
			expect(min).to.be.gt(0.05);
			expect(min).to.be.lt(0.15);
			expect(max).to.be.gt(1.5);
			expect(max).to.be.lt(2.0);
		});

		it("preserves decibels min and max when connect() changes convert mode", async () => {
			let rawMin = NaN;
			let rawMax = NaN;
			const rawBuffer = await Offline(() => {
				const lfo = new LFO({
					frequency: 20,
					min: -20,
					max: 5,
					units: "decibels",
				});
				const rawDecibelSignal = new Signal({
					convert: false,
					units: "decibels",
					value: 0,
				}).toDestination();
				lfo.connect(rawDecibelSignal);
				rawMin = lfo.min;
				rawMax = lfo.max;
				lfo.start(0);
			}, 0.1);
			expect(rawMin).to.be.closeTo(-20, 1e-6);
			expect(rawMax).to.be.closeTo(5, 1e-6);
			let minRawSample = Infinity;
			let maxRawSample = -Infinity;
			rawBuffer.forEach((sample) => {
				minRawSample = Math.min(minRawSample, sample);
				maxRawSample = Math.max(maxRawSample, sample);
			});
			expect(minRawSample).to.be.closeTo(-20, 0.05);
			expect(maxRawSample).to.be.closeTo(5, 0.05);

			let gainMin = NaN;
			let gainMax = NaN;
			const gainBuffer = await Offline(() => {
				const lfo = new LFO({
					frequency: 20,
					min: -20,
					max: 0,
				});
				const rawDecibelSignal = new Signal({
					convert: false,
					units: "decibels",
					value: 0,
				});
				const convertedDecibelSignal = new Signal({
					convert: true,
					units: "decibels",
					value: 0,
				}).toDestination();
				lfo.connect(rawDecibelSignal);
				lfo.disconnect(rawDecibelSignal);
				lfo.connect(convertedDecibelSignal);
				gainMin = lfo.min;
				gainMax = lfo.max;
				lfo.start(0);
			}, 0.1);
			expect(gainMin).to.be.closeTo(-20, 1e-6);
			expect(gainMax).to.be.closeTo(0, 1e-6);
			let minGainSample = Infinity;
			let maxGainSample = -Infinity;
			gainBuffer.forEach((sample) => {
				minGainSample = Math.min(minGainSample, sample);
				maxGainSample = Math.max(maxGainSample, sample);
			});
			expect(minGainSample).to.be.closeTo(0.1, 1e-3);
			expect(maxGainSample).to.be.closeTo(1, 1e-3);
		});

		it("applies unit-converted scale range immediately on connect without a lookAhead blast", async () => {
			// Verify stopped LFO connected to a converted decibels Signal never outputs raw dB values during lookAhead
			const stoppedBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const lfo = new LFO(20, -35, -10);
				const decibelSignal = new Signal(0, "decibels").toDestination();
				lfo.connect(decibelSignal);
			}, 0.15);
			stoppedBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.within(0.01, 0.35);
				},
				0.005,
				0.09
			);

			// Verify LFO started at immediate() oscillates in converted linear gain during lookAhead
			const runningBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const lfo = new LFO(20, -35, -10);
				const decibelSignal = new Signal(0, "decibels").toDestination();
				lfo.connect(decibelSignal);
				lfo.start(lfo.immediate());
			}, 0.15);
			let minSample = Infinity;
			let maxSample = -Infinity;
			runningBuffer.forEachBetween(
				(sample) => {
					minSample = Math.min(minSample, sample);
					maxSample = Math.max(maxSample, sample);
				},
				0.005,
				0.09
			);
			expect(minSample).to.be.within(0.01, 0.03);
			expect(maxSample).to.be.within(0.3, 0.35);
		});

		it("preserves synced start/stop time semantics and drives stopped DC offset from oscillator lifecycle", async () => {
			// 1. Synced start() with omitted time schedules at transport.seconds (0), not AudioContext currentTime (0.15)
			const omittedStartBuffer = await Offline((context) => {
				const lfo = new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
				}).toDestination();
				return atTime(0.15, () => {
					lfo.sync().start();
					context.transport.start(context.currentTime);
				});
			}, 0.45);
			omittedStartBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0, 0.05);
				},
				0.01,
				0.14
			);
			let omittedMin = Infinity;
			let omittedMax = -Infinity;
			omittedStartBuffer.forEachBetween(
				(sample) => {
					omittedMin = Math.min(omittedMin, sample);
					omittedMax = Math.max(omittedMax, sample);
				},
				0.16,
				0.28
			);
			expect(omittedMin).to.be.lt(0.05);
			expect(omittedMax).to.be.gt(0.95);

			// 2. Synced stop() with omitted time resolves to transport.seconds (0), not AudioContext now() (0.1)
			const omittedStopBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const lfo = new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
				}).toDestination();
				lfo.sync().start(0);
				lfo.stop();
				context.transport.start(0);
			}, 0.25);
			omittedStopBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0, 0.05);
				},
				0.01,
				0.24
			);

			// 3. Synced non-zero-phase LFO holds stopped value before start and across transport pause/resume without DC clipping
			const pauseResumeBuffer = await Offline(({ transport }) => {
				const lfo = new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
				})
					.toDestination()
					.sync()
					.start(0);
				expect(lfo.state).to.equal("stopped");
				transport.start(0.15);
				transport.pause(0.3);
				transport.start(0.42);
			}, 0.6);
			pauseResumeBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0, 0.05);
				},
				0.01,
				0.14
			);
			pauseResumeBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0, 0.05);
				},
				0.31,
				0.41
			);
			let resumedMin = Infinity;
			let resumedMax = -Infinity;
			pauseResumeBuffer.forEachBetween(
				(sample) => {
					resumedMin = Math.min(resumedMin, sample);
					resumedMax = Math.max(resumedMax, sample);
				},
				0.43,
				0.59
			);
			expect(resumedMin).to.be.gte(-0.05);
			expect(resumedMax).to.be.lte(1.05);
			expect(resumedMin).to.be.lt(0.05);
			expect(resumedMax).to.be.gt(0.95);

			// 4. Synced non-zero-phase LFO loops cleanly across transport loop iterations without DC clipping
			const gatedLoopBuffer = await Offline(({ transport }) => {
				new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
				})
					.toDestination()
					.sync()
					.start(0)
					.stop(0.12);
				transport.setLoopPoints(0, 0.2);
				transport.loop = true;
				transport.start(0);
			}, 0.42);
			let loop2Min = Infinity;
			let loop2Max = -Infinity;
			gatedLoopBuffer.forEachBetween(
				(sample) => {
					loop2Min = Math.min(loop2Min, sample);
					loop2Max = Math.max(loop2Max, sample);
				},
				0.21,
				0.31
			);
			expect(loop2Min).to.be.gte(-0.05);
			expect(loop2Max).to.be.lte(1.05);
			expect(loop2Min).to.be.lt(0.05);
			expect(loop2Max).to.be.gt(0.95);
			gatedLoopBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0, 0.05);
				},
				0.33,
				0.39
			);

			// 5. unsync() at currentTime > 0 with lookAhead immediately restores stopped value and allows clean unsynced restart
			const unsyncBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const lfo = new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
				})
					.toDestination()
					.sync()
					.start(0);
				context.transport.start(0);
				let unsynced = false;
				let restarted = false;
				return () => {
					if (!unsynced && context.currentTime >= 0.15) {
						unsynced = true;
						lfo.unsync();
					}
					if (!restarted && context.currentTime >= 0.28) {
						restarted = true;
						lfo.start(lfo.immediate());
					}
				};
			}, 0.45);
			unsyncBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0, 0.05);
				},
				0.16,
				0.24
			);
			let postUnsyncMin = Infinity;
			let postUnsyncMax = -Infinity;
			unsyncBuffer.forEachBetween(
				(sample) => {
					postUnsyncMin = Math.min(postUnsyncMin, sample);
					postUnsyncMax = Math.max(postUnsyncMax, sample);
				},
				0.29,
				0.44
			);
			expect(postUnsyncMin).to.be.gte(-0.05);
			expect(postUnsyncMax).to.be.lte(1.05);
			expect(postUnsyncMin).to.be.lt(0.05);
			expect(postUnsyncMax).to.be.gt(0.95);

			// 6. Unsynced restart and stop-before-start keep stopped signal synchronized
			const restartBuffer = await Offline(() => {
				const lfo = new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
				}).toDestination();
				lfo.start(0).stop(0.15).start(0.08);
			}, 0.35);
			let restartMin = Infinity;
			let restartMax = -Infinity;
			restartBuffer.forEachBetween(
				(sample) => {
					restartMin = Math.min(restartMin, sample);
					restartMax = Math.max(restartMax, sample);
				},
				0.17,
				0.34
			);
			expect(restartMin).to.be.gte(-0.05);
			expect(restartMax).to.be.lte(1.05);
			expect(restartMin).to.be.lt(0.05);
			expect(restartMax).to.be.gt(0.95);

			const stopBeforeStartBuffer = await Offline(() => {
				const lfo = new LFO({
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
				}).toDestination();
				lfo.start(0.1).stop(0.05);
			}, 0.25);
			stopBeforeStartBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0, 0.05);
				},
				0.01,
				0.24
			);

			// 7. Repeated sync()/unsync() are idempotent without duplicating synced signal entries
			await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const lfo = new LFO(2);
				lfo.sync();
				lfo.sync();
				expect(syncedSignals.length).to.equal(1);
				lfo.unsync();
				lfo.unsync();
				expect(syncedSignals.length).to.equal(0);
				expect(lfo.frequency.value).to.be.closeTo(2, 0.01);
				lfo.dispose();
				lfo.dispose();
			}, 0.05);
		});

		it("disposes all scheduled oscillator nodes and clears pending timeouts on multi-segment dispose", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			let lfo: LFO | undefined;
			try {
				let fakeTime = 0;
				sinon.stub(ctx, "currentTime").get(() => fakeTime);
				sinon
					.stub(ctx, "now")
					.callsFake(() => fakeTime + ctx.lookAhead);

				const timeoutMap = (
					ctx as unknown as {
						_timeoutMap: Map<number, unknown>;
					}
				)._timeoutMap;
				const initialTimeouts = timeoutMap.size;

				lfo = new LFO({
					context: ctx,
					frequency: 10,
					max: 1,
					min: 0,
				});
				const internalOsc = (
					lfo as unknown as {
						_oscillator: {
							_oscillator: ToneOscillatorNode | null;
						};
					}
				)._oscillator;

				lfo.start(0).stop(0.2);
				const firstNode = internalOsc._oscillator;
				lfo.start(0.3).stop(0.5);
				const secondNode = internalOsc._oscillator;

				expect(firstNode).to.not.be.null;
				expect(secondNode).to.not.be.null;
				expect(firstNode).to.not.equal(secondNode);
				expect(firstNode?.disposed).to.be.false;
				expect(secondNode?.disposed).to.be.false;
				expect(timeoutMap.size).to.equal(initialTimeouts + 2);

				lfo.dispose();
				expect(lfo.disposed).to.be.true;
				expect(firstNode?.disposed).to.be.true;
				expect(secondNode?.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);

				expect(() => {
					fakeTime = 0.35;
					ctx.emit("tick");
					fakeTime = 0.65;
					ctx.emit("tick");
				}).to.not.throw();

				lfo.dispose();
				expect(timeoutMap.size).to.equal(initialTimeouts);
			} finally {
				lfo?.dispose();
				await ctx.close();
				ctx.dispose();
				sinon.restore();
			}
		});

		it("restarts the active segment and disposes future segments across multi-segment schedules", async () => {
			const buffer = await Offline(() => {
				const lfo = new LFO({
					frequency: 20,
					max: 1,
					min: 0,
					phase: 90,
				}).toDestination();
				lfo.start(0).stop(0.2).start(0.3).stop(0.5);
				lfo.start(0.1);
				lfo.stop(0.6);
			}, 0.7);

			let gapMin = Infinity;
			let gapMax = -Infinity;
			buffer.forEachBetween(
				(sample) => {
					gapMin = Math.min(gapMin, sample);
					gapMax = Math.max(gapMax, sample);
				},
				0.21,
				0.29
			);
			expect(gapMin).to.be.gte(-0.05);
			expect(gapMax).to.be.lte(1.05);
			expect(gapMin).to.be.lt(0.05);
			expect(gapMax).to.be.gt(0.95);

			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0, 0.05);
				},
				0.62,
				0.68
			);
		});

		it("scales stopped DC offset by amplitude so starting has no step click", async () => {
			const buffer = await Offline(() => {
				new LFO({
					amplitude: 0.2,
					frequency: 2,
					max: 1,
					min: 0,
					phase: 90,
				})
					.toDestination()
					.start(0.1);
			}, 0.4);

			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0.4, 0.01);
				},
				0.01,
				0.09
			);

			const samples = buffer.toArray()[0];
			const startIdx = Math.floor(0.09 * buffer.sampleRate);
			const endIdx = Math.floor(0.11 * buffer.sampleRate);
			let maxStep = 0;
			for (let i = startIdx; i < endIdx; i++) {
				maxStep = Math.max(
					maxStep,
					Math.abs(samples[i] - samples[i - 1])
				);
			}
			expect(maxStep).to.be.lessThan(0.01);

			let min = Infinity;
			let max = -Infinity;
			buffer.forEachBetween(
				(sample) => {
					min = Math.min(min, sample);
					max = Math.max(max, sample);
				},
				0.1,
				0.4
			);
			expect(min).to.be.gte(0.39);
			expect(max).to.be.lte(0.61);
			expect(max).to.be.gt(0.58);

			const zeroAmpBuffer = await Offline(() => {
				new LFO({
					amplitude: 0,
					frequency: 10,
					max: 1,
					min: 0,
					phase: 90,
				})
					.toDestination()
					.start(0.05);
			}, 0.1);
			zeroAmpBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.closeTo(0.5, 0.01);
				},
				0.01,
				0.09
			);
		});
	});
});
