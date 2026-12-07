import "../core/clock/Transport.js";
import "../core/context/Destination.js";

import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { Param } from "../core/context/Param.js";
import { getContext } from "../core/Global.js";
import { dbToGain } from "../core/type/Conversions.js";
import { SyncedSignal } from "./SyncedSignal.js";
import { ToneConstantSource } from "./ToneConstantSource.js";

describe("SyncedSignal", () => {
	BasicTests(SyncedSignal);

	context("Scheduling Events", () => {
		it("can schedule a change in the future", () => {
			const sched = new SyncedSignal(1);
			sched.setValueAtTime(2, 0.2);
			sched.dispose();
		});

		it("can schedule setValueAtTime relative to the Transport", async () => {
			const buffer = await Offline(
				({ transport }) => {
					const sched = new SyncedSignal(1).toDestination();
					sched.setValueAtTime(2, 0.1);
					sched.setValueAtTime(3, 0.2);
					transport.start(0.1);
				},
				0.4,
				1
			);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(1, 0.07);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.07);
			expect(buffer.getValueAtTime(0.201)).to.be.closeTo(2, 0.07);
			expect(buffer.getValueAtTime(0.301)).to.be.closeTo(3, 0.07);
		});

		it("can schedule linearRampToValueAtTime relative to the Transport", async () => {
			const buffer = await Offline(
				({ transport }) => {
					const sched = new SyncedSignal(1).toDestination();
					sched.setValueAtTime(1, 0.1);
					sched.linearRampToValueAtTime(2, 0.2);
					transport.start(0.1);
				},
				0.4,
				1
			);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(1, 0.07);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.07);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(1, 0.07);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(1.5, 0.07);
			expect(buffer.getValueAtTime(0.301)).to.be.closeTo(2, 0.07);
		});

		it("can schedule exponentialRampToValueAtTime relative to the Transport", async () => {
			const buffer = await Offline(
				({ transport }) => {
					const sched = new SyncedSignal(1).toDestination();
					sched.setValueAtTime(1, 0.1);
					sched.exponentialRampToValueAtTime(2, 0.2);
					transport.start(0.1);
				},
				0.4,
				1
			);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(1, 0.07);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.07);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(1, 0.07);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(1.4, 0.07);
			expect(buffer.getValueAtTime(0.301)).to.be.closeTo(2, 0.07);
		});

		it("can get exponential ramp value in the future", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(0.5).toDestination();
				sched.setValueAtTime(0.5, 0);
				sched.exponentialRampToValueAtTime(1, 0.2);
				sched.exponentialRampToValueAtTime(0.5, 0.4);
				transport.start(0.1);
			}, 0.6);
			buffer.forEach((sample, time) => {
				expect(sample).to.be.closeTo(
					sched.getValueAtTime(time - 0.1),
					0.07
				);
			});
		});

		it("can get exponential approach in the future", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(0.5).toDestination();
				sched.setValueAtTime(0.5, 0);
				sched.setTargetAtTime(1, 0.2, 0.2);
				transport.start(0.1);
			}, 0.6);
			buffer.forEach((sample, time) => {
				expect(sample).to.be.closeTo(
					sched.getValueAtTime(time - 0.1),
					0.07
				);
			});
		});

		it("can loop the signal when the Transport loops", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(1).toDestination();
				transport.setLoopPoints(0, 1);
				transport.loop = true;
				sched.setValueAtTime(1, 0);
				sched.setValueAtTime(2, 0.5);
				transport.start(0);
			}, 2);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(2, 0.01);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(1.5)).to.be.closeTo(2, 0.01);
		});

		it("can get set a curve in the future", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(0).toDestination();
				sched.setValueCurveAtTime([0, 1, 0.2, 0.8, 0], 0, 1);
				transport.start(0.2);
			}, 1);
			buffer.forEach((sample, time) => {
				expect(sample).to.be.closeTo(
					sched.getValueAtTime(time - 0.2),
					0.07
				);
			});
		});

		it("can scale a curve value", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(1).toDestination();
				sched.setValueCurveAtTime([0, 1, 0], 0, 1, 0.5);
				transport.start(0);
			}, 1);
			buffer.forEach((sample) => {
				expect(sample).to.be.at.most(0.51);
			});
		});

		it("can schedule a linear ramp between two times", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(0).toDestination();
				sched.linearRampTo(1, 1, 1);
				transport.start(0);
			}, 3);
			expect(buffer.getValueAtTime(0)).to.closeTo(0, 0.1);
			expect(buffer.getValueAtTime(0.5)).to.closeTo(0, 0.1);
			expect(buffer.getValueAtTime(1)).to.closeTo(0, 0.1);
			expect(buffer.getValueAtTime(1.5)).to.closeTo(0.5, 0.1);
			expect(buffer.getValueAtTime(2)).to.closeTo(1, 0.1);
		});

		it("can get exponential ramp value between two times", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(1).toDestination();
				sched.exponentialRampTo(3, 1, 1);
				transport.start(0);
			}, 3);
			expect(buffer.getValueAtTime(0)).to.closeTo(1, 0.1);
			expect(buffer.getValueAtTime(0.5)).to.closeTo(1, 0.1);
			expect(buffer.getValueAtTime(1)).to.closeTo(1, 0.1);
			expect(buffer.getValueAtTime(1.5)).to.closeTo(1.75, 0.1);
			expect(buffer.getValueAtTime(2)).to.closeTo(3, 0.1);
		});

		it("can cancel and hold a scheduled value", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(0).toDestination();
				sched.setValueAtTime(0, 0);
				sched.linearRampToValueAtTime(1, 1);
				sched.cancelAndHoldAtTime(0.5);
				transport.start(0);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.1);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(0.25, 0.1);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0.5, 0.1);
			expect(buffer.getValueAtTime(0.75)).to.be.closeTo(0.5, 0.1);
		});

		it("can cancel a scheduled value", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(0).toDestination();
				sched.setValueAtTime(0, 0);
				sched.linearRampToValueAtTime(1, 0.5);
				sched.linearRampToValueAtTime(0, 1);
				sched.cancelScheduledValues(0.6);
				transport.start(0);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.1);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(0.5, 0.1);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(1, 0.1);
			expect(buffer.getValueAtTime(0.75)).to.be.closeTo(1, 0.1);
		});

		it("can automate values with different units", async () => {
			let sched;
			const buffer = await Offline(({ transport }) => {
				sched = new SyncedSignal(-10, "decibels").toDestination();
				sched.setValueAtTime(-5, 0);
				sched.linearRampToValueAtTime(-12, 0.5);
				sched.exponentialRampTo(-6, 0.1, 1);
				transport.start(0);
			}, 1.2);
			buffer.forEach((sample, time) => {
				if (time < 0.5) {
					expect(sample).to.be.within(
						dbToGain(-12.01),
						dbToGain(-4.99)
					);
				} else if (time < 1) {
					expect(sample).to.be.closeTo(dbToGain(-12), 0.1);
				} else if (time > 1.1) {
					expect(sample).to.be.closeTo(dbToGain(-6), 0.1);
				}
			});
		});

		it("can set a ramp point and then ramp from there", async () => {
			const buffer = await Offline(({ transport }) => {
				const sig = new SyncedSignal(0).toDestination();
				sig.setRampPoint(0);
				sig.linearRampToValueAtTime(1, 1);
				sig.setRampPoint(0.5);
				sig.linearRampToValueAtTime(0, 1);
				transport.start(0);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.1);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0.5, 0.1);
			expect(buffer.getValueAtTime(1)).to.be.closeTo(0, 0.1);
		});

		it("can set a exponential approach ramp from the current time", async () => {
			const buffer = await Offline(({ transport }) => {
				const sig = new SyncedSignal(0).toDestination();
				sig.targetRampTo(1, 0.3);
				transport.start(0);
			}, 0.5);
			expect(buffer.getValueAtTime(0)).to.be.below(0.07);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(1, 0.1);
		});

		it("evaluates ramps and anchors at callback time without lookahead lead", async () => {
			const buffer = await Offline(
				({ transport }) => {
					const sig = new SyncedSignal(0).toDestination();
					sig.setValueAtTime(0, 0);
					sig.linearRampToValueAtTime(1, 1);
					transport.start(0).pause(0.5);
				},
				0.8,
				1,
				3000
			);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.1, 0.01);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(0.25, 0.01);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(0.4, 0.01);
			// After pausing at 0.5s, output holds 0.5 without ~42ms lookahead overshoot
			expect(buffer.getValueAtTime(0.65)).to.be.closeTo(0.5, 0.01);
		});

		it("forwards convert option and cleanly disposes replaced initial source", async () => {
			const buffer = await Offline(
				({ transport }) => {
					const sig = new SyncedSignal({
						value: -10,
						units: "decibels",
						convert: false,
					}).toDestination();
					sig.setValueAtTime(-5, 0.1);
					transport.start(0);
				},
				0.2,
				1
			);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(-10, 0.01);
			expect(buffer.getValueAtTime(0.15)).to.be.closeTo(-5, 0.01);

			const sig = new SyncedSignal(1);
			sig.dispose();
			expect(sig.disposed).to.be.true;
		});

		it("holds exact pre-step values without smearing setValueAtTime into a ramp", async () => {
			const buffer = await Offline(
				({ transport }) => {
					const sig = new SyncedSignal(0).toDestination();
					sig.setValueAtTime(0, 0);
					// Mid-tick step (0.1s falls between ticks 38 and 39 at 120 BPM / 192 PPQ)
					sig.setValueAtTime(1, 0.1);
					// Tick-boundary step (0.5s is exact tick 192)
					sig.setValueAtTime(2, 0.5);
					transport.start(0);
				},
				0.6,
				1
			);
			expect(buffer.getValueAtTime(0.0995)).to.be.closeTo(0, 0.001);
			expect(buffer.getValueAtTime(0.1005)).to.be.closeTo(1, 0.001);
			expect(buffer.getValueAtTime(0.499)).to.be.closeTo(1, 0.001);
			expect(buffer.getValueAtTime(0.5005)).to.be.closeTo(2, 0.001);
		});

		it("disposes replaced initial ToneConstantSource during construction and disconnects schedule GainNode on dispose", () => {
			try {
				const context = getContext();
				const csDisposeSpy = sinon.spy(
					ToneConstantSource.prototype,
					"dispose"
				);
				const createGainSpy = sinon.spy(context, "createGain");

				const sig = new SyncedSignal(1);
				expect(csDisposeSpy.callCount).to.equal(1);

				const scheduleParamInput = (sig.input as Param).input;
				const scheduleGain = createGainSpy.returnValues.find(
					(gain) => gain.gain === scheduleParamInput
				);
				expect(scheduleGain).to.exist;

				const disconnectSpy = sinon.spy(scheduleGain!, "disconnect");
				expect(disconnectSpy.callCount).to.equal(0);

				sig.dispose();
				expect(sig.disposed).to.be.true;
				expect(csDisposeSpy.callCount).to.equal(2);
				expect(disconnectSpy.callCount).to.equal(1);
			} finally {
				sinon.restore();
			}
		});

		it("reads and writes value in Transport time when Transport is stopped or paused", async () => {
			let valueBeforeWrite = -1;
			let valueAfterWrite = -1;
			let futureScheduledValue = -1;
			const stoppedBuffer = await Offline(
				() => {
					const sig = new SyncedSignal(1).toDestination();
					sig.setValueAtTime(10, 0.1);
					return atTime(0.2, () => {
						// Context time is 0.2s, while Transport remains stopped at 0s
						valueBeforeWrite = sig.value;
						sig.value = 5;
						valueAfterWrite = sig.value;
						futureScheduledValue = sig.getValueAtTime(0.1);
					});
				},
				0.4,
				1
			);
			expect(valueBeforeWrite).to.be.closeTo(1, 0.001);
			expect(valueAfterWrite).to.be.closeTo(5, 0.001);
			expect(futureScheduledValue).to.be.closeTo(5, 0.001);
			expect(stoppedBuffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);
			expect(stoppedBuffer.getValueAtTime(0.3)).to.be.closeTo(5, 0.01);

			let pausedValueBeforeWrite = -1;
			let pausedValueAfterWrite = -1;
			const pausedBuffer = await Offline(
				({ transport }) => {
					const sig = new SyncedSignal(0).toDestination();
					sig.setValueAtTime(0, 0);
					sig.linearRampToValueAtTime(1, 0.5);
					transport.start(0).pause(0.1);
					return atTime(0.2, () => {
						pausedValueBeforeWrite = sig.value;
						sig.value = 0.75;
						pausedValueAfterWrite = sig.value;
					});
				},
				0.35,
				1
			);
			expect(pausedValueBeforeWrite).to.be.closeTo(0.2, 0.02);
			expect(pausedValueAfterWrite).to.be.closeTo(0.75, 0.01);
			expect(pausedBuffer.getValueAtTime(0.15)).to.be.closeTo(0.2, 0.02);
			expect(pausedBuffer.getValueAtTime(0.3)).to.be.closeTo(0.75, 0.02);
		});

		it("schedules rampTo and exponentialApproachValueAtTime relative to Transport time", async () => {
			const linearBuffer = await Offline(
				({ transport }) => {
					const sig = new SyncedSignal(0).toDestination();
					return atTime(0.3, () => {
						// Context time is 0.3s, while Transport is still stopped at 0s
						sig.rampTo(1, 0.2);
						sig.rampTo(0, 0.2, "+0.3");
						transport.start(0.4);
					});
				},
				1.0,
				1
			);
			expect(linearBuffer.getValueAtTime(0.35)).to.be.closeTo(0, 0.01);
			expect(linearBuffer.getValueAtTime(0.5)).to.be.closeTo(0.5, 0.05);
			expect(linearBuffer.getValueAtTime(0.65)).to.be.closeTo(1, 0.05);
			expect(linearBuffer.getValueAtTime(0.8)).to.be.closeTo(0.5, 0.05);
			expect(linearBuffer.getValueAtTime(0.95)).to.be.closeTo(0, 0.05);

			const freqBuffer = await Offline(
				({ transport }) => {
					const sig = new SyncedSignal(
						100,
						"frequency"
					).toDestination();
					return atTime(0.2, () => {
						sig.rampTo(400, 0.2);
						transport.start(0.3);
					});
				},
				0.6,
				1
			);
			// Midpoint of exponential ramp from 100 to 400 is sqrt(100 * 400) = 200
			expect(freqBuffer.getValueAtTime(0.4)).to.be.closeTo(200, 10);
			expect(freqBuffer.getValueAtTime(0.55)).to.be.closeTo(400, 5);

			const approachBuffer = await Offline(
				({ transport }) => {
					const sig = new SyncedSignal(0).toDestination();
					return atTime(0.3, () => {
						sig.exponentialApproachValueAtTime(1, "+0.1", 0.2);
						transport.start(0.4);
					});
				},
				0.85,
				1
			);
			expect(approachBuffer.getValueAtTime(0.45)).to.be.closeTo(0, 0.01);
			expect(approachBuffer.getValueAtTime(0.6)).to.be.greaterThan(0.8);
			expect(approachBuffer.getValueAtTime(0.75)).to.be.closeTo(1, 0.02);
		});

		it("anchors unanchored ramps in Transport seconds after cancelScheduledValues(0) without spurious native anchors", async () => {
			try {
				// 1. Stopped Transport (transport.seconds = 0) while context.currentTime >= 0.5
				let stoppedSig!: SyncedSignal;
				let stoppedSetValueCalls = -1;
				let stoppedQueryAt05 = -1;
				let expQueryAt05 = -1;
				let expSetValueCalls = -1;
				const stoppedBuffer = await Offline(
					(context) => {
						stoppedSig = new SyncedSignal(1).toDestination();
						const expSig = new SyncedSignal(1);
						const linSpy = sinon.spy(
							(stoppedSig.input as Param)._getNativeParam(),
							"setValueAtTime"
						);
						const expSpy = sinon.spy(
							(expSig.input as Param)._getNativeParam(),
							"setValueAtTime"
						);
						return atTime(0.5, () => {
							stoppedSig.cancelScheduledValues(0);
							stoppedSig.linearRampToValueAtTime(0, 1);
							stoppedSetValueCalls = linSpy.callCount;
							stoppedQueryAt05 = stoppedSig.getValueAtTime(0.5);

							expSig.cancelScheduledValues(0);
							expSig.exponentialRampToValueAtTime(0.25, 1);
							expSetValueCalls = expSpy.callCount;
							expQueryAt05 = expSig.getValueAtTime(0.5);

							context.transport.start(0.6);
						});
					},
					1.7,
					1
				);
				expect(stoppedSetValueCalls).to.equal(0);
				expect(stoppedQueryAt05).to.be.closeTo(0.5, 1e-6);
				expect(stoppedSig.getValueAtTime(0.25)).to.be.closeTo(
					0.75,
					1e-6
				);
				expect(stoppedSig.getValueAtTime(0.75)).to.be.closeTo(
					0.25,
					1e-6
				);
				expect(stoppedSig.getValueAtTime(1)).to.equal(0);
				expect(expSetValueCalls).to.equal(0);
				expect(expQueryAt05).to.be.closeTo(0.5, 1e-6);
				expect(stoppedBuffer.getValueAtTime(0.55)).to.be.closeTo(
					1,
					0.01
				);
				expect(stoppedBuffer.getValueAtTime(0.85)).to.be.closeTo(
					0.75,
					0.01
				);
				expect(stoppedBuffer.getValueAtTime(1.1)).to.be.closeTo(
					0.5,
					0.01
				);
				expect(stoppedBuffer.getValueAtTime(1.35)).to.be.closeTo(
					0.25,
					0.01
				);
				expect(stoppedBuffer.getValueAtTime(1.65)).to.be.closeTo(
					0,
					0.01
				);
				stoppedBuffer.forEach((sample, time) => {
					if (time >= 0.6) {
						expect(sample).to.be.closeTo(
							stoppedSig.getValueAtTime(time - 0.6),
							0.02
						);
					}
				});

				// 2. cancelAndHoldAtTime(0.5) at context.currentTime >= 0.6 with transport.seconds = 0 preserves the ramp
				let holdSig!: SyncedSignal;
				let holdSetValueCallsBeforeHold = -1;
				const holdBuffer = await Offline(
					(context) => {
						holdSig = new SyncedSignal(1).toDestination();
						const holdSpy = sinon.spy(
							(holdSig.input as Param)._getNativeParam(),
							"setValueAtTime"
						);
						return atTime(0.6, () => {
							holdSig.cancelScheduledValues(0);
							holdSig.linearRampToValueAtTime(0, 1);
							holdSetValueCallsBeforeHold = holdSpy.callCount;
							holdSig.cancelAndHoldAtTime(0.5);
							context.transport.start(0.7);
						});
					},
					1.5,
					1
				);
				expect(holdSetValueCallsBeforeHold).to.equal(0);
				expect(holdSig.getValueAtTime(0.25)).to.be.closeTo(0.75, 1e-6);
				expect(holdSig.getValueAtTime(0.5)).to.be.closeTo(0.5, 1e-6);
				expect(holdSig.getValueAtTime(0.75)).to.be.closeTo(0.5, 1e-6);
				expect(holdBuffer.getValueAtTime(0.95)).to.be.closeTo(
					0.75,
					0.015
				);
				expect(holdBuffer.getValueAtTime(1.2)).to.be.closeTo(
					0.5,
					0.015
				);
				expect(holdBuffer.getValueAtTime(1.45)).to.be.closeTo(
					0.5,
					0.015
				);

				// 3. Running Transport with transport.seconds (~0.2) !== context.currentTime (~0.8), lookAhead = 0
				let runSig!: SyncedSignal;
				let runHoldSig!: SyncedSignal;
				let runDropSig!: SyncedSignal;
				let runStart = -1;
				let runCurrentTime = -1;
				let runSetValueCalls = -1;
				let runValueAfterSchedule = -1;
				const runBuffer = await Offline(
					(context) => {
						runSig = new SyncedSignal(1).toDestination();
						runHoldSig = new SyncedSignal(1);
						runDropSig = new SyncedSignal(1);
						const runSpy = sinon.spy(
							(runSig.input as Param)._getNativeParam(),
							"setValueAtTime"
						);
						context.transport.start(0.6);
						return atTime(0.8, () => {
							runCurrentTime = context.currentTime;
							runStart = context.transport.seconds;
							runSig.cancelScheduledValues(0);
							runSig.linearRampToValueAtTime(0, 1);
							runSetValueCalls = runSpy.callCount;
							runValueAfterSchedule = runSig.value;

							const mid = (runStart + 1) / 2;
							runHoldSig.cancelScheduledValues(0);
							runHoldSig.linearRampToValueAtTime(0, 1);
							runHoldSig.cancelAndHoldAtTime(mid);

							runDropSig.cancelScheduledValues(0);
							runDropSig.linearRampToValueAtTime(0, 1);
							runDropSig.cancelAndHoldAtTime(0.1);
						});
					},
					1.7,
					1
				);
				const runMid = (runStart + 1) / 2;
				expect(runCurrentTime).to.be.closeTo(0.8, 0.01);
				expect(runStart).to.be.closeTo(0.2, 0.01);
				expect(runSetValueCalls).to.equal(0);
				expect(runValueAfterSchedule).to.equal(1);
				expect(runSig.getValueAtTime(0.1)).to.equal(1);
				expect(runSig.getValueAtTime(runStart)).to.equal(1);
				expect(runSig.getValueAtTime(runMid)).to.be.closeTo(0.5, 1e-6);
				expect(runSig.getValueAtTime(1)).to.equal(0);
				expect(runBuffer.getValueAtTime(0.7)).to.be.closeTo(1, 0.01);
				expect(runBuffer.getValueAtTime(0.6 + runStart)).to.be.closeTo(
					1,
					0.01
				);
				expect(runBuffer.getValueAtTime(0.6 + runMid)).to.be.closeTo(
					0.5,
					0.015
				);
				expect(runBuffer.getValueAtTime(1.65)).to.be.closeTo(0, 0.01);
				expect(
					runHoldSig.getValueAtTime((runStart + runMid) / 2)
				).to.be.closeTo(0.75, 1e-6);
				expect(runHoldSig.getValueAtTime(runMid)).to.be.closeTo(
					0.5,
					1e-6
				);
				expect(runHoldSig.getValueAtTime(0.9)).to.be.closeTo(0.5, 1e-6);
				expect(runDropSig.getValueAtTime(0.1)).to.equal(1);
				expect(runDropSig.getValueAtTime(runMid)).to.equal(1);
				expect(runDropSig.getValueAtTime(1)).to.equal(1);

				// 4. Running Transport under lookAhead = 0.1 anchors at transport.seconds (now()), not immediate() or currentTime
				let laSig!: SyncedSignal;
				let laRelSig!: SyncedSignal;
				let laCurrentTime = -1;
				let laImmediateSec = -1;
				let laStartSec = -1;
				let laSetValueCalls = -1;
				let laValueAfterSchedule = -1;
				let laRelValueAfterSchedule = -1;
				const laSampleRate = 44100;
				const laBuffer = await Offline(
					(context) => {
						context.lookAhead = 0.1;
						context.now = () =>
							context.currentTime + context.lookAhead;
						laSig = new SyncedSignal(1).toDestination();
						laRelSig = new SyncedSignal(1);
						const laSpy = sinon.spy(
							(laSig.input as Param)._getNativeParam(),
							"setValueAtTime"
						);
						context.transport.start(0.5);
						return atTime(0.7, () => {
							laCurrentTime = context.currentTime;
							laImmediateSec = context.transport.getSecondsAtTime(
								context.currentTime
							);
							laStartSec = context.transport.seconds;
							laSig.cancelScheduledValues(0);
							laSig.linearRampToValueAtTime(0, 0.9);
							laSetValueCalls = laSpy.callCount;
							laValueAfterSchedule = laSig.value;

							laRelSig.cancelScheduledValues(0);
							laRelSig.linearRampToValueAtTime(0, "+0.4");
							laRelValueAfterSchedule = laRelSig.value;
						});
					},
					1.5,
					1,
					laSampleRate
				);
				const laMid = (laStartSec + 0.9) / 2;
				expect(laCurrentTime).to.be.closeTo(0.6, 0.01);
				expect(laStartSec - laImmediateSec).to.be.closeTo(0.1, 1e-6);
				expect(laStartSec).to.be.closeTo(0.2, 0.01);
				expect(laSetValueCalls).to.equal(0);
				expect(laValueAfterSchedule).to.equal(1);
				expect(laSig.getValueAtTime(laImmediateSec)).to.equal(1);
				expect(laSig.getValueAtTime(laStartSec)).to.equal(1);
				expect(laSig.getValueAtTime(laMid)).to.be.closeTo(0.5, 1e-6);
				expect(laSig.getValueAtTime(0.9)).to.equal(0);
				expect(
					laBuffer.getValueAtTime(0.5 + laImmediateSec)
				).to.be.closeTo(1, 0.01);
				expect(
					laBuffer.getValueAtTime(
						0.5 + (laImmediateSec + laStartSec) / 2
					)
				).to.be.closeTo(1, 0.01);
				expect(laBuffer.getValueAtTime(0.5 + laStartSec)).to.be.closeTo(
					1,
					0.01
				);
				expect(laBuffer.getValueAtTime(0.5 + laMid)).to.be.closeTo(
					0.5,
					0.01
				);
				expect(laBuffer.getValueAtTime(1.45)).to.be.closeTo(0, 0.01);
				const laSamples = laBuffer.toArray()[0];
				const laFrom = Math.floor(0.68 * laSampleRate);
				const laTo = Math.ceil(0.73 * laSampleRate);
				let maxStep = 0;
				for (let i = laFrom + 1; i <= laTo; i++) {
					maxStep = Math.max(
						maxStep,
						Math.abs(laSamples[i] - laSamples[i - 1])
					);
				}
				expect(maxStep).to.be.below(0.015);
				expect(laRelValueAfterSchedule).to.equal(1);
				expect(laRelSig.getValueAtTime(laStartSec)).to.equal(1);
				expect(laRelSig.getValueAtTime(laStartSec + 0.2)).to.be.closeTo(
					0.5,
					1e-6
				);
				expect(laRelSig.getValueAtTime(laStartSec + 0.4)).to.equal(0);
			} finally {
				sinon.restore();
			}
		});

		it("updates output when seeking transport.ticks while stopped or paused", async () => {
			let valueAfterFirstSeek = -1;
			let valueAfterSecondSeek = -1;
			const stoppedBuffer = await Offline(
				({ transport }) => {
					transport.bpm.value = 120;
					const sig = new SyncedSignal(1).toDestination();
					sig.setValueAtTime(2, 0.5);
					sig.setValueAtTime(3, 1.0);
					return [
						atTime(0.1, () => {
							transport.ticks = transport.toTicks(0.5);
							valueAfterFirstSeek = sig.value;
						}),
						atTime(0.2, () => {
							transport.ticks = transport.toTicks(1.0);
							valueAfterSecondSeek = sig.value;
						}),
					];
				},
				0.35,
				1
			);
			expect(valueAfterFirstSeek).to.be.closeTo(2, 0.01);
			expect(valueAfterSecondSeek).to.be.closeTo(3, 0.01);
			expect(stoppedBuffer.getValueAtTime(0.05)).to.be.closeTo(1, 0.01);
			expect(stoppedBuffer.getValueAtTime(0.15)).to.be.closeTo(2, 0.01);
			expect(stoppedBuffer.getValueAtTime(0.25)).to.be.closeTo(3, 0.01);

			const pausedBuffer = await Offline(
				({ transport }) => {
					transport.bpm.value = 120;
					const sig = new SyncedSignal(0).toDestination();
					sig.setValueAtTime(0, 0);
					sig.linearRampToValueAtTime(1, 1);
					transport.start(0).pause(0.2);
					return atTime(0.35, () => {
						transport.ticks = transport.toTicks(0.8);
					});
				},
				0.5,
				1
			);
			expect(pausedBuffer.getValueAtTime(0.25)).to.be.closeTo(0.2, 0.02);
			expect(pausedBuffer.getValueAtTime(0.45)).to.be.closeTo(0.8, 0.02);
		});

		it("evaluates chained and same-timestamp setTargetAtTime curves without sawtooth jumps", async () => {
			const chainedBuffer = await Offline(
				({ transport }) => {
					const sig = new SyncedSignal(0).toDestination();
					sig.setValueAtTime(0, 0);
					sig.setTargetAtTime(1, 0, 0.2);
					sig.setTargetAtTime(0, 0.2, 0.2);
					transport.start(0);
				},
				0.5,
				1
			);
			const at02 = 1 - Math.exp(-0.2 / 0.2);
			chainedBuffer.forEach((sample, time) => {
				const expected =
					time <= 0.2
						? 1 - Math.exp(-time / 0.2)
						: at02 * Math.exp(-(time - 0.2) / 0.2);
				expect(sample).to.be.closeTo(expected, 0.015);
			});

			const sameTimeBuffer = await Offline(
				({ transport }) => {
					const sig = new SyncedSignal(0).toDestination();
					sig.setValueAtTime(0, 0);
					sig.setTargetAtTime(1, 0, 0.2);
					sig.setTargetAtTime(0.5, 0, 0.1);
					transport.start(0);
				},
				0.2,
				1
			);
			sameTimeBuffer.forEach((sample, time) => {
				const expected = 0.5 * (1 - Math.exp(-time / 0.1));
				expect(sample).to.be.closeTo(expected, 0.015);
			});
		});

		it("updates output when setting value while Transport is started at 0 BPM", async () => {
			const buffer = await Offline(
				({ transport }) => {
					transport.bpm.value = 0;
					const sig = new SyncedSignal(1).toDestination();
					transport.start(0);
					return atTime(0.1, () => {
						sig.value = 5;
					});
				},
				0.3,
				1
			);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(5, 0.01);
		});
	});
});
