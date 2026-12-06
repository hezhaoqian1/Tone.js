// importing for side affects
import "../context/Destination.js";

import { expect } from "chai";
import sinon from "sinon";

import { warns } from "../../../test/helper/Basic.js";
import {
	atTime,
	holdClock,
	Offline,
	whenBetween,
} from "../../../test/helper/Offline.js";
import { PingPongDelay } from "../../effect/PingPongDelay.js";
import { Tremolo } from "../../effect/Tremolo.js";
import { Synth } from "../../instrument/Synth.js";
import { Signal } from "../../signal/Signal.js";
import { SyncedSignal } from "../../signal/SyncedSignal.js";
import { LFO } from "../../source/oscillator/LFO.js";
import { Oscillator } from "../../source/oscillator/Oscillator.js";
import { OfflineContext } from "../context/OfflineContext.js";
import { TicksClass } from "../type/Ticks.js";
import { Time } from "../type/Time.js";
import { TransportTime, TransportTimeClass } from "../type/TransportTime.js";
import { noOp } from "../util/Interface.js";
import { TransportInstance } from "./Transport.js";

describe("Transport", () => {
	context("BPM and timeSignature", () => {
		it("can get and set bpm", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.bpm.value = 125;
				expect(transport.bpm.value).to.be.closeTo(125, 0.001);
				transport.bpm.value = 120;
				expect(transport.bpm.value).to.equal(120);
			});
		});

		it("can get and set timeSignature as both an array or number", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.timeSignature = [6, 8];
				expect(transport.timeSignature).to.equal(3);
				transport.timeSignature = 5;
				expect(transport.timeSignature).to.equal(5);
			});
		});

		it("can get and set timeSignature as both an array or number", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.timeSignature = [6, 8];
				expect(transport.timeSignature).to.equal(3);
				transport.timeSignature = 5;
				expect(transport.timeSignature).to.equal(5);
			});
		});
	});

	context("looping", () => {
		it("can get and set loop points", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.loopStart = 0.2;
				transport.loopEnd = 0.4;
				expect(transport.loopStart).to.be.closeTo(0.2, 0.01);
				expect(transport.loopEnd).to.be.closeTo(0.4, 0.01);
				transport.setLoopPoints(0, "1m");
				expect(transport.loopStart).to.be.closeTo(0, 0.01);
				expect(transport.loopEnd).to.be.closeTo(
					transport.toSeconds("1m"),
					0.01
				);
			});
		});

		it("can loop events scheduled on the transport", async () => {
			let invocations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.schedule((time) => {
					invocations++;
				}, 0);
				transport.setLoopPoints(0, 0.1).start(0);
				transport.loop = true;
			}, 0.41);
			expect(invocations).to.equal(5);
		});

		it("does not double-fire events when looping many times", async () => {
			let invocations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.schedule(() => {
					invocations++;
				}, 0);
				transport.setLoopPoints(0, 1).start(0);
				transport.loop = true;
			}, 120.1);
			// Should fire exactly 121 times: at t=0,1,2,...,120
			expect(invocations).to.equal(121);
		});

		it("jumps to the loopStart after the loopEnd point", async () => {
			let looped = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.on("loop", () => {
					looped = true;
				});
				transport.loop = true;
				transport.loopEnd = 1;
				transport.seconds = 2;
				transport.start();
			}, 0.4);
			expect(looped).to.equal(true);
		});

		it("handles fractional-tick start offsets and loopStart points accurately", async () => {
			// Fractional start(0, 0.1) (38.4 ticks at 120 BPM, 192 PPQ)
			const fired01: Record<string, number[]> = {
				atOffset: [],
				before: [],
				nextInt: [],
				subsequent: [],
			};
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					fired01.before.push(time);
				}, "38.2i");
				transport.schedule((time) => {
					fired01.atOffset.push(time);
				}, 0.1);
				transport.schedule((time) => {
					fired01.nextInt.push(time);
				}, "39i");
				transport.schedule((time) => {
					fired01.subsequent.push(time);
				}, 0.25);
				transport.start(0, 0.1);
			}, 0.3);
			expect(fired01.before).to.have.length(0);
			expect(fired01.atOffset).to.have.length(1);
			expect(fired01.atOffset[0]).to.be.closeTo(0, 1e-4);
			expect(fired01.nextInt).to.have.length(1);
			expect(fired01.nextInt[0]).to.be.closeTo(0.6 / 384, 1e-4);
			expect(fired01.subsequent).to.have.length(1);
			expect(fired01.subsequent[0]).to.be.closeTo(0.15, 1e-4);

			// Fractional start(0, 0.15) (57.6 ticks) including scheduleRepeat(cb, 0.15, 0)
			const fired015: Record<string, number[]> = {
				atOffset: [],
				before: [],
				repeat: [],
				subsequent: [],
			};
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					fired015.before.push(time);
				}, "57.2i");
				transport.schedule((time) => {
					fired015.atOffset.push(time);
				}, 0.15);
				transport.schedule((time) => {
					fired015.subsequent.push(time);
				}, 0.3);
				transport.scheduleRepeat(
					(time) => {
						fired015.repeat.push(time);
					},
					0.15,
					0
				);
				transport.start(0, 0.15);
			}, 0.35);
			expect(fired015.before).to.have.length(0);
			expect(fired015.atOffset).to.have.length(1);
			expect(fired015.atOffset[0]).to.be.closeTo(0, 1e-4);
			expect(fired015.subsequent).to.have.length(1);
			expect(fired015.subsequent[0]).to.be.closeTo(0.15, 1e-4);
			expect(fired015.repeat).to.have.length(3);
			expect(fired015.repeat[0]).to.be.closeTo(0, 1e-4);
			expect(fired015.repeat[1]).to.be.closeTo(0.15, 1e-4);
			expect(fired015.repeat[2]).to.be.closeTo(0.3, 1e-4);

			// Fractional setLoopPoints(0.1, 0.2) and setLoopPoints(0.15, 0.3)
			const loopCases = [
				{
					beforeTick: "38.2i",
					duration: 0.35,
					insideTime: 0.15,
					loopEnd: 0.2,
					loopStart: 0.1,
				},
				{
					beforeTick: "57.2i",
					duration: 0.5,
					insideTime: 0.225,
					loopEnd: 0.3,
					loopStart: 0.15,
				},
			];
			for (const testCase of loopCases) {
				let beforeLoopCount = 0;
				let atLoopStartCount = 0;
				let insideLoopCount = 0;
				let atLoopEndCount = 0;
				let loopCount = 0;
				let preservedLoopStart = -1;
				await Offline((context) => {
					const transport = context.transport;
					transport.bpm.value = 120;
					transport.setLoopPoints(
						testCase.loopStart,
						testCase.loopEnd
					);
					preservedLoopStart = transport.loopStart as number;
					transport.loop = true;
					transport.on("loop", () => {
						loopCount++;
					});
					transport.schedule(() => {
						beforeLoopCount++;
					}, testCase.beforeTick);
					transport.schedule(() => {
						atLoopStartCount++;
					}, testCase.loopStart);
					transport.schedule(() => {
						insideLoopCount++;
					}, testCase.insideTime);
					transport.schedule(() => {
						atLoopEndCount++;
					}, testCase.loopEnd);
					transport.start(0, testCase.loopStart);
				}, testCase.duration);
				expect(preservedLoopStart).to.be.closeTo(
					testCase.loopStart,
					1e-9
				);
				expect(beforeLoopCount).to.equal(0);
				expect(atLoopEndCount).to.equal(0);
				expect(loopCount).to.be.at.least(2);
				expect(atLoopStartCount).to.equal(loopCount + 1);
				expect(insideLoopCount).to.be.at.least(loopCount);
			}

			// Verify gap-free partition when frac is in [1e-9, 1e-6]
			let sliverCount = 0;
			let sliverTime = -1;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					sliverCount++;
					sliverTime = time;
				}, "58.9999998i");
				transport.start(0, "58.0000005i");
			}, 0.05);
			expect(sliverCount).to.equal(1);
			expect(sliverTime).to.be.closeTo(
				(58.9999998 - 58.0000005) / 384,
				1e-4
			);

			// Verify gap-free partition on frac -> int snap-up transition
			let snapUpCount = 0;
			let snapUpTime = -1;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					snapUpCount++;
					snapUpTime = time;
				}, "1050.9999999985i");
				transport.start(0, "1049.99999999895i");
			}, 0.05);
			expect(snapUpCount).to.equal(1);
			expect(snapUpTime).to.be.closeTo(1 / 384, 1e-4);
		});

		it("does not fire scheduled events after stop or pause inside loop callbacks", async () => {
			const stopInLoopTimes: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.setLoopPoints(0, "4n");
				transport.loop = true;
				transport.schedule((time) => {
					stopInLoopTimes.push(time);
				}, 0);
				transport.on("loop", (time) => {
					transport.stop(time);
				});
				transport.start(0);
			}, 0.75);
			expect(stopInLoopTimes).to.have.length(1);
			expect(stopInLoopTimes[0]).to.be.closeTo(0, 1e-4);

			const pauseInLoopTimes: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.setLoopPoints(0, "4n");
				transport.loop = true;
				transport.schedule((time) => {
					pauseInLoopTimes.push(time);
				}, 0);
				transport.on("loop", (time) => {
					transport.pause(time);
				});
				transport.start(0);
			}, 0.75);
			expect(pauseInLoopTimes).to.have.length(1);
			expect(pauseInLoopTimes[0]).to.be.closeTo(0, 1e-4);

			const loopEndStopEvents: string[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.setLoopPoints(0, "4n");
				transport.loop = true;
				transport.schedule(() => {
					loopEndStopEvents.push("start");
				}, 0);
				transport.schedule(() => {
					loopEndStopEvents.push("quarter");
				}, "4n");
				transport.on("loopEnd", (time) => {
					loopEndStopEvents.push("loopEnd");
					transport.stop(time);
				});
				transport.on("loopStart", () => {
					loopEndStopEvents.push("loopStart");
				});
				transport.on("loop", () => {
					loopEndStopEvents.push("loop");
				});
				transport.start(0);
			}, 0.75);
			expect(loopEndStopEvents).to.deep.equal(["start", "loopEnd"]);

			const loopStartStopEvents: string[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.setLoopPoints(0, "4n");
				transport.loop = true;
				transport.schedule(() => {
					loopStartStopEvents.push("start");
				}, 0);
				transport.on("loopEnd", () => {
					loopStartStopEvents.push("loopEnd");
				});
				transport.on("loopStart", (time) => {
					loopStartStopEvents.push("loopStart");
					transport.stop(time);
				});
				transport.on("loop", () => {
					loopStartStopEvents.push("loop");
				});
				transport.start(0);
			}, 0.75);
			expect(loopStartStopEvents).to.deep.equal([
				"start",
				"loopEnd",
				"loopStart",
			]);
		});

		it("cancels loop wrap when loop is disabled inside loopEnd", async () => {
			let loopEndCount = 0;
			let loopStartCount = 0;
			let loopCount = 0;
			let finalLoopState = true;
			const startTimes: number[] = [];
			const quarterTimes: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.setLoopPoints(0, "4n");
				transport.loop = true;
				transport.on("loopEnd", () => {
					loopEndCount++;
					transport.loop = false;
				});
				transport.on("loopStart", () => {
					loopStartCount++;
				});
				transport.on("loop", () => {
					loopCount++;
				});
				transport.schedule((time) => {
					startTimes.push(time);
				}, 0);
				transport.schedule((time) => {
					quarterTimes.push(time);
				}, "4n");
				transport.start(0);
				return atTime(0.7, () => {
					finalLoopState = transport.loop;
				});
			}, 0.8);
			expect(loopEndCount).to.equal(1);
			expect(loopStartCount).to.equal(0);
			expect(loopCount).to.equal(0);
			expect(finalLoopState).to.equal(false);
			expect(startTimes).to.have.length(1);
			expect(startTimes[0]).to.be.closeTo(0, 1e-4);
			expect(quarterTimes).to.have.length(1);
			expect(quarterTimes[0]).to.be.closeTo(0.5, 1e-4);
		});
	});

	context("nextSubdivision", () => {
		it("returns 0 if the transports not started", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				expect(transport.nextSubdivision()).to.equal(0);
			});
		});

		it("can get the next subdivision of the transport", async () => {
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.start(0);
				return (time) => {
					whenBetween(time, 0.05, 0.07, () => {
						expect(transport.nextSubdivision(0.5)).to.be.closeTo(
							0.5,
							0.01
						);
						expect(transport.nextSubdivision(0.04)).to.be.closeTo(
							0.08,
							0.01
						);
						expect(transport.nextSubdivision(2)).to.be.closeTo(
							2,
							0.01
						);
					});
					whenBetween(time, 0.09, 0.1, () => {
						expect(transport.nextSubdivision(0.04)).to.be.closeTo(
							0.12,
							0.01
						);
						expect(transport.nextSubdivision("8n")).to.be.closeTo(
							0.25,
							0.01
						);
					});
				};
			}, 0.1);
		});

		it("computes accurate nextSubdivision and @-quantized Time after pause and resume", async () => {
			let checkedPre = false;
			let checkedPost = false;
			let checkedPost2 = false;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.start(0).pause(1).start(2);
				return (time) => {
					if (!checkedPre && time >= 0.25) {
						checkedPre = true;
						expect(transport.nextSubdivision("4n")).to.be.closeTo(
							0.5,
							1e-4
						);
						expect(Time("@4n").toSeconds()).to.be.closeTo(
							0.5,
							1e-4
						);
					}
					if (!checkedPost && time >= 2.25) {
						checkedPost = true;
						expect(transport.nextSubdivision("4n")).to.be.closeTo(
							2.5,
							1e-4
						);
						expect(Time("@4n").toSeconds()).to.be.closeTo(
							2.5,
							1e-4
						);
					}
					if (!checkedPost2 && time >= 2.6) {
						checkedPost2 = true;
						expect(transport.nextSubdivision("4n")).to.be.closeTo(
							3.0,
							1e-4
						);
						expect(Time("@4n").toSeconds()).to.be.closeTo(
							3.0,
							1e-4
						);
					}
				};
			}, 3.0);
			expect(checkedPre).to.equal(true);
			expect(checkedPost).to.equal(true);
			expect(checkedPost2).to.equal(true);
		});

		it("advances past exact subdivision boundary despite ULP undershoot", async () => {
			let checked = false;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 144;
					transport.start(0);
					return atTime(3.75, () => {
						checked = true;
						expect(transport.nextSubdivision("4n")).to.be.closeTo(
							4.1666666667,
							1e-6
						);
						expect(
							new TransportTimeClass(context, "@4n").toTicks()
						).to.equal(1920);
					});
				},
				3.8,
				1,
				16384
			);
			expect(checked).to.equal(true);
		});

		it("returns now for non-positive or non-finite subdivisions when started", async () => {
			let checkedStart = false;
			let checkedMid = false;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.start(0);
				expect(transport.nextSubdivision()).to.equal(transport.now());
				checkedStart = true;
				return atTime(0.1, () => {
					const now = transport.now();
					expect(transport.nextSubdivision(0)).to.equal(now);
					expect(transport.nextSubdivision("0")).to.equal(now);
					expect(transport.nextSubdivision(-1)).to.equal(now);
					expect(transport.nextSubdivision(NaN)).to.equal(now);
					expect(transport.nextSubdivision(Infinity)).to.equal(now);
					checkedMid = true;
				});
			}, 0.2);
			expect(checkedStart).to.equal(true);
			expect(checkedMid).to.equal(true);
		});

		it("returns now when subdivision is omitted after the transport has advanced", async () => {
			let checkedEarly = false;
			let checkedMid = false;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.start(0);
				return (time) => {
					if (!checkedEarly && time >= 0.1) {
						checkedEarly = true;
						expect(transport.nextSubdivision()).to.equal(
							transport.now()
						);
					}
					if (!checkedMid && time >= 0.5) {
						checkedMid = true;
						expect(transport.nextSubdivision()).to.equal(
							transport.now()
						);
					}
				};
			}, 0.6);
			expect(checkedEarly).to.equal(true);
			expect(checkedMid).to.equal(true);
		});

		it("aligns negative tick positions to the next subdivision without overshooting", async () => {
			let nextTime = -1;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.ticks = -100;
				transport.start(0);
				nextTime = transport.nextSubdivision("4n");
			}, 0.5);
			// From tick -100 at 120 BPM (192 PPQ = 384 ticks/s), tick 0 is 100 / 384s ahead
			expect(nextTime).to.be.closeTo(100 / 384, 1e-4);
		});
	});

	context("PPQ", () => {
		it("can get and set pulses per quarter", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.PPQ = 96;
				expect(transport.PPQ).to.equal(96);
			});
		});

		it("schedules a quarter note at the same time with a different PPQ", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.PPQ = 1;
				const id = transport.schedule((time) => {
					expect(time).to.be.closeTo(transport.toSeconds("4n"), 0.1);
					transport.clear(id);
				}, "4n");
				transport.start();
			});
		});

		it("invokes the right number of ticks with a different PPQ", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.bpm.value = 120;
				const ppq = 20;
				transport.PPQ = ppq;
				transport.start();

				return (time) => {
					if (time > 0.5) {
						expect(transport.ticks).to.be.within(ppq, ppq * 1.2);
					}
				};
			}, 0.55);
		});

		it("preserves swingSubdivision and swing timing after changing PPQ", async () => {
			for (const ppq of [96, 480]) {
				const fired: Record<string, number> = {};
				await Offline((context) => {
					const transport = context.transport;
					transport.bpm.value = 120;
					transport.swing = 1;
					transport.PPQ = ppq;
					expect(transport.swingSubdivision).to.equal("8n");
					transport.schedule((time) => {
						fired.downbeat0 = time;
					}, 0);
					transport.schedule((time) => {
						fired.offbeat = time;
					}, "8n");
					transport.schedule((time) => {
						fired.downbeat1 = time;
					}, "4n");
					transport.start(0).stop(0.7);
				}, 0.7);
				const eighthNote = 0.25;
				expect(fired.downbeat0).to.be.closeTo(0, 0.001);
				expect(fired.offbeat).to.be.closeTo(
					(eighthNote * 5) / 3,
					0.001
				);
				expect(fired.downbeat1).to.be.closeTo(eighthNote * 2, 0.001);
			}
		});
	});

	context("position", () => {
		it("can jump to a specific tick number", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.ticks = 200;
				expect(transport.ticks).to.equal(200);
				transport.start(0);
				let tested = false;
				return () => {
					if (!tested) {
						expect(transport.ticks).to.at.least(200);
						tested = true;
					}
				};
			}, 0.1);
		});

		it("can get the current position in BarsBeatsSixteenths", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				expect(transport.position).to.equal("0:0:0");
				transport.start(0);
				return atTime(0.05, () => {
					expect(transport.position).to.not.equal("0:0:0");
				});
			}, 0.1);
		});

		it("can get the current position in seconds", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				expect(transport.seconds).to.equal(0);
				transport.start(0.05);
				return (time) => {
					if (time > 0.05) {
						expect(transport.seconds).to.be.closeTo(
							time - 0.05,
							0.01
						);
					}
				};
			}, 0.1);
		});

		it("can get the current position in seconds during a bpm ramp", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				expect(transport.seconds).to.equal(0);
				transport.start(0.05);
				transport.bpm.linearRampTo(60, 0.5, 0.5);
				return (time) => {
					if (time > 0.05) {
						expect(transport.seconds).to.be.closeTo(
							time - 0.05,
							0.01
						);
					}
				};
			}, 0.7);
		});

		it("can set the current position in seconds", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				expect(transport.seconds).to.equal(0);
				transport.seconds = 3;
				expect(transport.seconds).to.be.closeTo(3, 0.01);
			});
		});

		it("can schedule the current seconds position", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.start();

				let scheduled = false;

				return (time) => {
					if (time > 0.5 && !scheduled) {
						scheduled = true;
						transport.setSecondsAtTime(3, 0.5);
					}

					whenBetween(time, 0, 0.5, () => {
						expect(transport.seconds).to.be.closeTo(time, 0.01);
					});

					whenBetween(time, 0.5, 1, () => {
						expect(transport.seconds).to.be.closeTo(
							2.5 + time,
							0.01
						);
					});
				};
			}, 1);
		});

		it("can set the current position in BarsBeatsSixteenths", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				expect(transport.position).to.equal("0:0:0");
				transport.position = "3:0";
				expect(transport.position).to.equal("3:0:0");
				transport.position = "0:0";
				expect(transport.position).to.equal("0:0:0");
			});
		});

		it("round-trips position in BarsBeatsSixteenths with fractional time signatures", () => {
			return Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				const signatures: Array<[number, number]> = [
					[7, 8],
					[5, 8],
				];
				const positions = ["0:0:0", "0:2:0", "1:0:0", "1:1:2", "2:0:0"];
				for (const sig of signatures) {
					transport.timeSignature = sig;
					for (const pos of positions) {
						transport.position = pos;
						expect(transport.position).to.equal(pos);
					}
				}
			});
		});

		it("can get the progress of the loop", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.setLoopPoints(0, "1m").start();
				transport.loop = true;
				expect(transport.progress).to.be.equal(0);
				transport.position = "2n";
				expect(transport.progress).to.be.closeTo(0.5, 0.001);
				transport.position =
					Time("2n").valueOf() + Time("4n").valueOf();
				expect(transport.progress).to.be.closeTo(0.75, 0.001);
			});
		});

		it("progress is always 0 when not looping", () => {
			return Offline(({ transport }) => {
				transport.loop = false;
				transport.start();
				return atTime(0.1, () => {
					expect(transport.progress).to.be.equal(0);
				});
			}, 0.2);
		});

		it("invokes the first callback time when the scheduled time is a non-integer tick time", async () => {
			let wasCalled = false;
			await Offline(({ transport }) => {
				// choose a value which is not cleanly representable as ticks
				const problemValue = Time(100, "i").toSeconds() + 0.01;
				transport.seconds = problemValue;
				transport.schedule(() => {
					wasCalled = true;
				}, problemValue);
				transport.start();
			}, 0.2);
			expect(wasCalled).to.be.true;
		});

		it("setting the same ticks value twice does not emit twice", async () => {
			await Offline(({ transport }) => {
				let callCount = 0;
				transport.on("ticks", () => {
					callCount++;
				});
				transport.ticks = 100;
				expect(transport.ticks).to.equal(100);
				expect(callCount).to.equal(1);

				// set it to the same value again has no change
				transport.ticks = 100;
				expect(callCount).to.equal(1);
			}, 0.1);
		});
	});

	context("state", () => {
		it("can start, pause, and restart", async () => {
			const buffer = await Offline(({ transport }) => {
				transport.start(0).pause(0.2).start(0.4);

				const pulse = new Signal(0).toDestination();

				transport.schedule((time) => {
					pulse.setValueAtTime(1, time);
					pulse.setValueAtTime(0, time + 0.1);
				}, 0);

				transport.schedule((time) => {
					pulse.setValueAtTime(1, time);
					pulse.setValueAtTime(0, time + 0.1);
				}, 0.3);

				return (time) => {
					whenBetween(time, 0, 0.2, () => {
						expect(transport.state).to.equal("started");
					});

					whenBetween(time, 0.2, 0.4, () => {
						expect(transport.state).to.equal("paused");
					});

					whenBetween(time, 0.4, Infinity, () => {
						expect(transport.state).to.equal("started");
					});
				};
			}, 0.6);
			buffer.forEach((sample, time) => {
				whenBetween(time, 0, 0.01, () => {
					expect(sample).to.equal(1);
				});
				whenBetween(time, 0.1, 0.11, () => {
					expect(sample).to.equal(0);
				});
				whenBetween(time, 0.502, 0.51, () => {
					expect(sample).to.equal(1);
				});
			});
		});
	});

	context("ticks", () => {
		it("resets ticks on stop but not on pause", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.start(0).pause(0.1).stop(0.2);
				expect(transport.getTicksAtTime(0)).to.be.equal(
					Math.floor(transport.PPQ * 0)
				);
				expect(transport.getTicksAtTime(0.05)).to.be.closeTo(
					Math.floor(transport.PPQ * 0.1),
					0.5
				);
				expect(transport.getTicksAtTime(0.1)).to.be.closeTo(
					Math.floor(transport.PPQ * 0.2),
					0.5
				);
				expect(transport.getTicksAtTime(0.15)).to.be.closeTo(
					Math.floor(transport.PPQ * 0.2),
					0.5
				);
				expect(transport.getTicksAtTime(0.2)).to.be.equal(0);
			}, 0.3);
		});

		it("tracks ticks after start", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.bpm.value = 120;
				const ppq = transport.PPQ;
				transport.start();

				return (time) => {
					if (time > 0.5) {
						expect(transport.ticks).to.at.least(ppq);
					}
				};
			}, 0.6);
		});

		it("can start with a tick offset", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.start(0, "200i");

				return (time) => {
					if (time < 0.01) {
						expect(transport.ticks).to.at.least(200);
					}
				};
			}, 0.1);
		});

		it("can toggle the state of the transport", async () => {
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.toggle(0);
				transport.toggle(0.2);

				return (time) => {
					whenBetween(time, 0, 0.2, () => {
						expect(transport.state).to.equal("started");
					});

					whenBetween(time, 0.2, Infinity, () => {
						expect(transport.state).to.equal("stopped");
					});
				};
			}, 0.1);
		});

		it("tracks ticks correctly with a different PPQ and BPM", async () => {
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.PPQ = 96;
				transport.bpm.value = 90;
				transport.start();

				return (time) => {
					if (time > 0.5) {
						expect(transport.ticks).to.at.least(72);
					}
				};
			}, 0.6);
		});

		it("can set the ticks while started", async () => {
			let invocations = 0;
			const times = [0, 1.5];
			await Offline(({ transport }) => {
				transport.PPQ = 1;
				transport.schedule((time) => {
					expect(time).to.be.closeTo(times[invocations], 0.01);
					invocations++;
				}, 0);
				transport.start(0);
				return atTime(1.1, () => {
					transport.ticks = 0;
				});
			}, 2.5);
			expect(invocations).to.equal(2);
		});

		it("can schedule the ticks", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.start();

				let scheduled = false;

				return (time) => {
					if (time > 0.5 && !scheduled) {
						scheduled = true;
						transport.setTicksAtTime(0, 0.5);
					}

					whenBetween(time, 0, 0.5, () => {
						expect(transport.ticks).to.be.closeTo(
							transport.toTicks(time),
							1
						);
					});

					whenBetween(time, 0.5, 1, () => {
						expect(transport.ticks).to.be.closeTo(
							transport.toTicks(time - 0.5),
							1
						);
					});
				};
			}, 1);
		});

		it("seeks ticks immediately while started at 0 BPM on a fractional tick and guards empty loop progress", async () => {
			let emittedStartTime = NaN;
			await Offline((context) => {
				const transport = context.transport;
				transport.loop = true;
				expect(transport.progress).to.equal(0);
				transport.loop = false;

				transport.bpm.value = 120;
				transport.start(0, "10.5i");
				transport.bpm.value = 0;
				transport.on("start", (time) => {
					emittedStartTime = time;
				});
				transport.ticks = 384;
				expect(transport.ticks).to.equal(384);
				expect(emittedStartTime).to.equal(transport.now());
			}, 0.05);
			expect(Number.isFinite(emittedStartTime)).to.equal(true);
		});
	});

	context("schedule", () => {
		it("can schedule an event on the timeline", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				const eventID = transport.schedule(() => {}, 0);
				expect(eventID).to.be.a("number");
			});
		});

		it("scheduled event gets invoked with the time of the event", async () => {
			let wasCalled = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const startTime = 0.1;
				transport.schedule((time) => {
					expect(time).to.be.closeTo(startTime, 0.01);
					wasCalled = true;
				}, 0);
				transport.start(startTime);
			}, 0.2);
			expect(wasCalled).to.equal(true);
		});

		it("can schedule events with TransportTime", async () => {
			let wasCalled = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const startTime = 0.1;
				const eighth = transport.toSeconds("8n");
				transport.schedule((time) => {
					expect(time).to.be.closeTo(startTime + eighth, 0.01);
					wasCalled = true;
				}, TransportTime("8n"));
				transport.start(startTime);
			}, 0.5);
			expect(wasCalled).to.be.true;
		});

		it("can clear a scheduled event", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				const eventID = transport.schedule(() => {
					throw new Error("should not call this function");
				}, 0);
				transport.clear(eventID);
				transport.start();
			});
		});

		it("can cancel the timeline of scheduled object", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.schedule(() => {
					throw new Error("should not call this");
				}, 0);
				transport.cancel(0);
				transport.start(0);
			});
		});

		it("can cancel the timeline of scheduleOnce object", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.scheduleOnce(() => {
					throw new Error("should not call this");
				}, 0);
				transport.cancel(0);
				transport.start(0);
			});
		});

		it("scheduled event anywhere along the timeline", async () => {
			let wasCalled = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const startTime = transport.now();
				transport.schedule((time) => {
					expect(time).to.be.closeTo(startTime + 0.5, 0.001);
					wasCalled = true;
				}, 0.5);
				transport.start(startTime);
			}, 0.6);
			expect(wasCalled).to.equal(true);
		});

		it("can schedule multiple events and invoke them in the right order", async () => {
			let wasCalled = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				let first = false;
				transport.schedule(() => {
					first = true;
				}, 0.1);
				transport.schedule(() => {
					expect(first).to.equal(true);
					wasCalled = true;
				}, 0.11);
				transport.start();
			}, 0.2);
			expect(wasCalled).to.equal(true);
		});

		it("invokes the event again if the timeline is restarted", async () => {
			let iterations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.schedule(() => {
					iterations++;
				}, 0.05);
				transport.start(0).stop(0.1).start(0.2);
			}, 0.3);
			expect(iterations).to.be.equal(2);
		});

		it("can add an event after the Transport is started", async () => {
			let wasCalled = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.start(0);
				let wasScheduled = false;
				return (time) => {
					if (time > 0.1 && !wasScheduled) {
						wasScheduled = true;
						transport.schedule(() => {
							wasCalled = true;
						}, 0.15);
					}
				};
			}, 0.3);
			expect(wasCalled).to.equal(true);
		});

		it("warns if the scheduled time was not used in the callback", async () => {
			await Offline(({ transport }) => {
				const synth = new Synth();
				transport.schedule(() => {
					warns(() => {
						synth.triggerAttackRelease("C2", 0.1);
					});
				}, 0);
				transport.start(0);
			}, 0.3);
		});

		it("cancels fractional-tick events accurately while preserving surviving repeat events and SyncedSignal", async () => {
			let cbBeforeCount = 0;
			let cbAtCount = 0;
			let cbAfterCount = 0;
			let repAtCount = 0;
			const repKeepTimes: number[] = [];
			const buffer = await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				const synced = new SyncedSignal(0).toDestination();
				synced.setValueAtTime(0, 0);
				synced.linearRampToValueAtTime(1, 1);

				transport.schedule(() => {
					cbBeforeCount++;
				}, "38.2i");
				transport.schedule(() => {
					cbAtCount++;
				}, 0.1);
				transport.schedule(() => {
					cbAfterCount++;
				}, "38.6i");
				transport.scheduleRepeat(
					() => {
						repAtCount++;
					},
					"8n",
					0.1
				);
				transport.scheduleRepeat(
					(time) => {
						repKeepTimes.push(time);
					},
					"4n",
					0
				);
				transport.start(0);
				return [
					atTime(0.05, () => {
						transport.cancel(0.1);
					}),
					atTime(0.2, () => {
						transport.cancel(0.1);
					}),
				];
			}, 1.1);
			expect(cbBeforeCount).to.equal(1);
			expect(cbAtCount).to.equal(0);
			expect(cbAfterCount).to.equal(0);
			expect(repAtCount).to.equal(0);
			expect(repKeepTimes).to.have.length(3);
			expect(repKeepTimes[0]).to.be.closeTo(0, 1e-4);
			expect(repKeepTimes[1]).to.be.closeTo(0.5, 1e-4);
			expect(repKeepTimes[2]).to.be.closeTo(1, 1e-4);
			buffer.forEach((sample, time) => {
				whenBetween(time, 0.49, 0.51, () => {
					expect(sample).to.be.closeTo(time, 0.02);
				});
				whenBetween(time, 0.99, 1.05, () => {
					expect(sample).to.be.closeTo(Math.min(time, 1), 0.02);
				});
			});
		});

		it("handles 0 BPM boundaries without NaN or Infinity callback times on integer and fractional ticks", async () => {
			const intFired: number[] = [];
			const intUnreachable: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 0.5);
				transport.schedule((time) => intFired.push(time), "4n");
				transport.schedule(
					(time) => intUnreachable.push(time),
					"192.5i"
				);
				transport.start(0);
			}, 0.7);
			expect(intFired).to.have.length(1);
			expect(intFired[0]).to.be.closeTo(0.5, 1e-6);
			expect(intUnreachable).to.have.length(0);

			const fracFired: number[] = [];
			const fracUnreachable: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 0.125);
				transport.schedule((time) => fracFired.push(time), "86.4i");
				transport.schedule(
					(time) => fracUnreachable.push(time),
					"86.8i"
				);
				transport.start(0, "38.4i");
			}, 0.25);
			expect(fracFired).to.have.length(1);
			expect(fracFired[0]).to.be.closeTo(0.125, 1e-6);
			expect(fracUnreachable).to.have.length(0);

			// Positive 1-ULP overshoot on a fractional-second 0 BPM boundary must still fire
			const ulpFired: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 0.125);
				transport.schedule((time) => ulpFired.push(time), 0.275);
				transport.start(0, 0.15);
			}, 0.25);
			expect(ulpFired).to.have.length(1);
			expect(ulpFired[0]).to.be.closeTo(0.125, 1e-6);

			// scheduleRepeat decimal-second step landing on integer tick with positive 1-ULP overshoot at 0 BPM
			const repeatFired: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 0.5);
				transport.scheduleRepeat(
					(time) => repeatFired.push(time),
					0.1,
					0
				);
				transport.start(0);
			}, 0.7);
			expect(repeatFired).to.have.length(6);
			expect(repeatFired[5]).to.be.closeTo(0.5, 1e-6);
		});

		it("fires reachable events before and at mid-tick 0 BPM boundaries on integer and fractional starts", async () => {
			const repeatMidTick: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 0.301);
				transport.scheduleRepeat(
					(time) => repeatMidTick.push(time),
					0.1,
					0
				);
				transport.start(0);
			}, 0.5);
			expect(repeatMidTick).to.have.length(4);
			expect(repeatMidTick[0]).to.be.closeTo(0, 1e-6);
			expect(repeatMidTick[1]).to.be.closeTo(0.1, 1e-6);
			expect(repeatMidTick[2]).to.be.closeTo(0.2, 1e-6);
			expect(repeatMidTick[3]).to.be.closeTo(0.3, 1e-6);

			const intMidTick: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 0.1);
				transport.schedule((time) => intMidTick.push(time), 0.0995);
				transport.schedule((time) => intMidTick.push(time), 0.1);
				transport.schedule((time) => intMidTick.push(time), 0.101);
				transport.start(0);
			}, 0.3);
			expect(intMidTick).to.have.length(2);
			expect(intMidTick[0]).to.be.closeTo(0.0995, 1e-6);
			expect(intMidTick[1]).to.be.closeTo(0.1, 1e-6);

			const fracMidTick: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 0.1);
				transport.schedule((time) => fracMidTick.push(time), "48.9i");
				transport.schedule((time) => fracMidTick.push(time), "49i");
				transport.schedule((time) => fracMidTick.push(time), "49.2i");
				transport.schedule((time) => fracMidTick.push(time), "49.5i");
				transport.start(0, "10.8i");
			}, 0.3);
			expect(fracMidTick).to.have.length(3);
			expect(fracMidTick[0]).to.be.closeTo(38.1 / 384, 1e-6);
			expect(fracMidTick[1]).to.be.closeTo(38.2 / 384, 1e-6);
			expect(fracMidTick[2]).to.be.closeTo(0.1, 1e-6);
		});

		it("suppresses remaining sibling events in the same tick bucket after stop or pause", async () => {
			const stopLog: string[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					stopLog.push("A");
					transport.stop(time);
				}, 0);
				transport.schedule(() => {
					stopLog.push("B");
				}, 0);
				transport.schedule(() => {
					stopLog.push("C");
				}, "0.5i");
				transport.start(0);
			}, 0.1);
			expect(stopLog).to.deep.equal(["A"]);

			const pauseLog: string[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					pauseLog.push("A");
					transport.pause(time);
				}, 0);
				transport.schedule(() => {
					pauseLog.push("B");
				}, 0);
				transport.schedule(() => {
					pauseLog.push("C");
				}, "0.5i");
				transport.start(0);
			}, 0.1);
			expect(pauseLog).to.deep.equal(["A"]);

			const subTickLog: string[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					subTickLog.push("A");
					transport.stop(time);
				}, "0.2i");
				transport.schedule(() => {
					subTickLog.push("B");
				}, "0.5i");
				transport.start(0);
			}, 0.1);
			expect(subTickLog).to.deep.equal(["A"]);

			const swungLog: string[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.schedule((time) => {
					swungLog.push("A");
					transport.stop(time);
				}, "8n");
				transport.schedule(() => {
					swungLog.push("B");
				}, "8n");
				transport.start(0);
			}, 0.6);
			expect(swungLog).to.deep.equal(["A"]);
		});

		it("does not fire sub-tick or swung events at or after stop(tStop)", async () => {
			// Exact-boundary 1-ULP undershoot: 0.15s and 0.35s at 120 BPM / 192 PPQ
			const stop015: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => stop015.push(time), 0.15);
				transport.start(0).stop(0.15);
			}, 0.3);
			expect(stop015).to.have.length(0);

			const stop035: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => stop035.push(time), 0.35);
				transport.start(0).stop(0.35);
			}, 0.5);
			expect(stop035).to.have.length(0);

			// Dynamic mid-tick stop() after integer tick 1 (0.002604s) and before "1.5i" (0.003906s)
			const dynamicSubTick: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => dynamicSubTick.push(time), "1.5i");
				transport.start(0);
				return atTime(0.0029, () => {
					transport.stop();
				});
			}, 0.05);
			expect(dynamicSubTick).to.have.length(0);

			// Dynamic swung stop() after tick 96 (0.25s) and before swung "8n" (0.4167s)
			const dynamicSwung: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.schedule((time) => dynamicSwung.push(time), "8n");
				transport.start(0);
				return atTime(0.3, () => {
					transport.stop();
				});
			}, 0.6);
			expect(dynamicSwung).to.have.length(0);

			// Dynamic mid-tick stop() on triplet "16t" at PPQ = 100 (16.6667 ticks = 0.08333s)
			const tripletStopped: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.PPQ = 100;
				transport.bpm.value = 120;
				transport.schedule((time) => tripletStopped.push(time), "16t");
				transport.start(0);
				return atTime(0.081, () => {
					transport.stop();
				});
			}, 0.15);
			expect(tripletStopped).to.have.length(0);

			// Fractional-start swung event stopped at exact swung invokeTime
			const swungFracStopped: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				const swungTime = 0.3 / 384 + 1 / 6;
				transport.schedule(
					(time) => swungFracStopped.push(time),
					"96.4i"
				);
				transport.start(0, "96.1i").stop(swungTime);
			}, 0.3);
			expect(swungFracStopped).to.have.length(0);
		});

		it("defers sub-tick and swung events across pause and fires them once on resume", async () => {
			// Exact-boundary 1-ULP pause/resume: 0.15s and 0.35s must fire once on resume
			const pause015: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => pause015.push(time), 0.15);
				transport.start(0).pause(0.15).start(0.3);
			}, 0.5);
			expect(pause015).to.have.length(1);
			expect(pause015[0]).to.be.closeTo(0.3, 1e-6);

			const pause035: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => pause035.push(time), 0.35);
				transport.start(0).pause(0.35).start(0.5);
			}, 0.7);
			expect(pause035).to.have.length(1);
			expect(pause035[0]).to.be.closeTo(0.5, 1e-6);

			// Pre-scheduled mid-tick pause/resume (t_k < tPause < invokeTime < tResume)
			const midTickPause: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => midTickPause.push(time), "0.5i");
				transport.start(0).pause(0.001).start(0.01);
			}, 0.05);
			expect(midTickPause).to.have.length(1);
			expect(midTickPause[0]).to.be.closeTo(
				0.01 + 0.5 / 384 - 0.001,
				1e-6
			);

			// Short pause where tResume < original invokeTime (t_k < tPause < tResume < invokeTime)
			const shortPause: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => shortPause.push(time), "0.8i");
				transport.start(0).pause(0.001).start(0.0015);
			}, 0.05);
			expect(shortPause).to.have.length(1);
			expect(shortPause[0]).to.be.closeTo(
				0.0015 + 0.8 / 384 - 0.001,
				1e-6
			);

			// Dynamic mid-tick pause() + start(0.02) on "1.5i" (0.003906s)
			const dynamicPause: number[] = [];
			let actualPauseTime = 0;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => dynamicPause.push(time), "1.5i");
				transport.start(0);
				return atTime(0.0029, (t) => {
					actualPauseTime = t;
					transport.pause(t);
					transport.start(0.02);
				});
			}, 0.05);
			expect(dynamicPause).to.have.length(1);
			expect(dynamicPause[0]).to.be.closeTo(
				0.02 + 1.5 / 384 - actualPauseTime,
				1e-6
			);

			// Swung "8n" paused mid-swing (0.3s) and resumed at 0.5s
			const swungPause: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.schedule((time) => swungPause.push(time), "8n");
				transport.start(0).pause(0.3).start(0.5);
			}, 0.8);
			expect(swungPause).to.have.length(1);
			expect(swungPause[0]).to.be.closeTo(0.5 + 0.25 + 1 / 6 - 0.3, 1e-4);

			// Swung "8n" paused mid-swing then resumed with explicit offset 0 drops stale swing
			const swungSeekResume: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.schedule((time) => swungSeekResume.push(time), "8n");
				transport.start(0).pause(0.3).start(0.5, 0);
			}, 1.1);
			expect(swungSeekResume).to.have.length(1);
			expect(swungSeekResume[0]).to.be.closeTo(0.5 + 0.25 + 1 / 6, 1e-4);
		});

		it("does not double-fire already-fired sub-tick events when resuming from pause", async () => {
			// Split same-tick bucket across pause(0.001): "0.2i" before, "0.8i" after
			const beforePause: number[] = [];
			const afterPause: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => beforePause.push(time), "0.2i");
				transport.schedule((time) => afterPause.push(time), "0.8i");
				transport.start(0).pause(0.001).start(0.01);
			}, 0.05);
			expect(beforePause).to.have.length(1);
			expect(beforePause[0]).to.be.closeTo(0.2 / 384, 1e-6);
			expect(afterPause).to.have.length(1);
			expect(afterPause[0]).to.be.closeTo(0.01 + 0.8 / 384 - 0.001, 1e-6);

			// Genuine event 0.5us before pause(0.15) fires once before pause, not dropped or doubled
			const justBeforePause: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule(
					(time) => justBeforePause.push(time),
					0.1499995
				);
				transport.start(0).pause(0.15).start(0.3);
			}, 0.5);
			expect(justBeforePause).to.have.length(1);
			expect(justBeforePause[0]).to.be.closeTo(0.1499995, 1e-6);

			// Pause within tick-snap tolerance after "0.5i" must fire exactly once (no double-fire)
			const tightPause: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => tightPause.push(time), "0.5i");
				transport
					.start(0)
					.pause(0.5 / 384 + 1e-13)
					.start(0.01);
			}, 0.05);
			expect(tightPause).to.have.length(1);
			expect(tightPause[0]).to.be.closeTo(0.01, 1e-6);

			// Fractional-tick scheduleRepeat at 0.15s across stop(0.15) and pause(0.15).start(0.3).stop(0.45)
			const repeatStop: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => repeatStop.push(time),
					0.15,
					0
				);
				transport.start(0).stop(0.15);
			}, 0.3);
			expect(repeatStop).to.have.length(1);
			expect(repeatStop[0]).to.be.closeTo(0, 1e-6);

			const repeatPause: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => repeatPause.push(time),
					0.15,
					0
				);
				transport.start(0).pause(0.15).start(0.3).stop(0.45);
			}, 0.6);
			expect(repeatPause).to.have.length(2);
			expect(repeatPause[0]).to.be.closeTo(0, 1e-6);
			expect(repeatPause[1]).to.be.closeTo(0.3, 1e-6);
		});

		it("does not leak stale sub-tick events when stop and restart occur before invokeTime or inside callbacks", async () => {
			// Pre-scheduled stop + fast restart before "0.8i" (0.002083s)
			const fastRestart: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => fastRestart.push(time), "0.8i");
				transport.start(0).stop(0.001).start(0.0015);
			}, 0.05);
			expect(fastRestart).to.have.length(1);
			expect(fastRestart[0]).to.be.closeTo(0.0015 + 0.8 / 384, 1e-6);

			// Pre-scheduled stop + restart before swung "8n" (0.4167s)
			const swungRestart: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.schedule((time) => swungRestart.push(time), "8n");
				transport.start(0).stop(0.3).start(0.35);
			}, 0.9);
			expect(swungRestart).to.have.length(1);
			expect(swungRestart[0]).to.be.closeTo(0.35 + 0.25 + 1 / 6, 1e-4);

			// Tick-0 callback mutating state via future stop + restart before "0.8i"
			const callbackMutated: number[] = [];
			let runCount = 0;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					runCount++;
					if (runCount === 1) {
						transport.stop(time + 0.0005);
						transport.start(time + 0.001);
					}
				}, 0);
				transport.schedule(
					(time) => callbackMutated.push(time),
					"0.8i"
				);
				transport.start(0);
			}, 0.05);
			expect(runCount).to.equal(2);
			expect(callbackMutated).to.have.length(1);
			expect(callbackMutated[0]).to.be.closeTo(0.001 + 0.8 / 384, 1e-6);

			// Out-of-order same-bucket registration: "0.8i" registered before "0.2i" which stops & restarts once
			const earlyTimes: number[] = [];
			const lateTimes: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => lateTimes.push(time), "0.8i");
				transport.schedule((time) => {
					earlyTimes.push(time);
					if (earlyTimes.length === 1) {
						transport.stop(time);
						transport.start(time + 0.01);
					}
				}, "0.2i");
				transport.start(0);
			}, 0.05);
			expect(earlyTimes).to.have.length(2);
			expect(earlyTimes[0]).to.be.closeTo(0.2 / 384, 1e-6);
			expect(earlyTimes[1]).to.be.closeTo(0.01 + 0.4 / 384, 1e-6);
			expect(lateTimes).to.have.length(1);
			expect(lateTimes[0]).to.be.closeTo(0.01 + 1.0 / 384, 1e-6);
		});

		it("fires non-swung sub-tick events shortly before stop(tStop) without dropping them", async () => {
			// Event 5us before stop(0.15) must fire once and not be dropped
			const beforeStop015: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule(
					(time) => beforeStop015.push(time),
					0.149995
				);
				transport.start(0).stop(0.15);
			}, 0.3);
			expect(beforeStop015).to.have.length(1);
			expect(beforeStop015[0]).to.be.closeTo(0.149995, 1e-6);

			// Event 1us before stop(0.35) fires while exact-boundary 0.35s event does not
			const beforeStop035: number[] = [];
			const atStop035: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule(
					(time) => beforeStop035.push(time),
					0.349999
				);
				transport.schedule((time) => atStop035.push(time), 0.35);
				transport.start(0).stop(0.35);
			}, 0.5);
			expect(beforeStop035).to.have.length(1);
			expect(beforeStop035[0]).to.be.closeTo(0.349999, 1e-6);
			expect(atStop035).to.have.length(0);
		});

		it("does not drop an integer tick when a deferred callback mutates clock state within 1us of that tick", async () => {
			// Swung "8n" (0.25 + 1/6 = 0.41666666666666663s) colliding with "160i" (0.4166666666666667s)
			const swungFired: number[] = [];
			const tick160Fired: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.schedule((time) => {
					swungFired.push(time);
					transport.stop(time + 0.5);
				}, "8n");
				transport.schedule((time) => tick160Fired.push(time), "160i");
				transport.start(0);
			}, 0.6);
			expect(swungFired).to.have.length(1);
			expect(swungFired[0]).to.be.closeTo(0.25 + 1 / 6, 1e-6);
			expect(tick160Fired).to.have.length(1);
			// Tick 160 is itself swung by sin(160/192 * pi) * 1/6 = 1/12s -> 5/12 + 1/12 = 0.5s
			expect(tick160Fired[0]).to.be.closeTo(160 / 384 + 1 / 12, 1e-6);

			// Sub-tick "0.9999i" (~0.26us before "1i") scheduling a future stop(time + 0.5)
			const subTickFired: number[] = [];
			const tick1Fired: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					subTickFired.push(time);
					transport.stop(time + 0.5);
				}, "0.9999i");
				transport.schedule((time) => tick1Fired.push(time), "1i");
				transport.start(0);
			}, 0.05);
			expect(subTickFired).to.have.length(1);
			expect(subTickFired[0]).to.be.closeTo(0.9999 / 384, 1e-6);
			expect(tick1Fired).to.have.length(1);
			expect(tick1Fired[0]).to.be.closeTo(1 / 384, 1e-6);

			// Resumed paused swung event with remainingTime === 0 mutating state at tResume must not drop tick at tResume
			const resumedSwungFired: number[] = [];
			const resumedTick160Fired: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.schedule((time) => {
					resumedSwungFired.push(time);
					transport.stop(time + 0.5);
				}, "8n");
				transport.schedule(
					(time) => resumedTick160Fired.push(time),
					"160i"
				);
				transport
					.start(0)
					.pause(0.25 + 1 / 6)
					.start(0.6);
			}, 0.8);
			expect(resumedSwungFired).to.have.length(1);
			expect(resumedSwungFired[0]).to.be.closeTo(0.6, 1e-6);
			expect(resumedTick160Fired).to.have.length(1);
			expect(resumedTick160Fired[0]).to.be.closeTo(0.6 + 1 / 12, 1e-6);
		});

		it("recomputes upcoming tick and sub-tick timestamps accurately when a sub-tick callback mutates BPM", async () => {
			// Speedup: 120 -> 240 BPM at "0.2i"
			const fast02: number[] = [];
			const fast08: number[] = [];
			const fast1: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					fast02.push(time);
					transport.bpm.setValueAtTime(240, time);
				}, "0.2i");
				transport.schedule((time) => fast08.push(time), "0.8i");
				transport.schedule((time) => fast1.push(time), "1i");
				transport.start(0);
			}, 0.05);
			expect(fast02).to.have.length(1);
			expect(fast02[0]).to.be.closeTo(0.2 / 384, 1e-6);
			expect(fast08).to.have.length(1);
			expect(fast08[0]).to.be.closeTo(0.2 / 384 + 0.6 / 768, 1e-6);
			expect(fast1).to.have.length(1);
			expect(fast1[0]).to.be.closeTo(0.2 / 384 + 0.8 / 768, 1e-6);

			// Slowdown: 120 -> 60 BPM at "0.2i"
			const slow02: number[] = [];
			const slow08: number[] = [];
			const slow1: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					slow02.push(time);
					transport.bpm.setValueAtTime(60, time);
				}, "0.2i");
				transport.schedule((time) => slow08.push(time), "0.8i");
				transport.schedule((time) => slow1.push(time), "1i");
				transport.start(0);
			}, 0.05);
			expect(slow02).to.have.length(1);
			expect(slow02[0]).to.be.closeTo(0.2 / 384, 1e-6);
			expect(slow08).to.have.length(1);
			expect(slow08[0]).to.be.closeTo(0.2 / 384 + 0.6 / 192, 1e-6);
			expect(slow1).to.have.length(1);
			expect(slow1[0]).to.be.closeTo(0.2 / 384 + 0.8 / 192, 1e-6);

			// Freeze: 120 -> 0 BPM at "0.2i"
			const zero02: number[] = [];
			const zero08: number[] = [];
			const zero1: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => {
					zero02.push(time);
					transport.bpm.setValueAtTime(0, time);
				}, "0.2i");
				transport.schedule((time) => zero08.push(time), "0.8i");
				transport.schedule((time) => zero1.push(time), "1i");
				transport.start(0);
			}, 0.05);
			expect(zero02).to.have.length(1);
			expect(zero02[0]).to.be.closeTo(0.2 / 384, 1e-6);
			expect(zero08).to.have.length(0);
			expect(zero1).to.have.length(0);
		});

		it("does not leak 1-ULP boundary events during dynamic stop(tStop) pre-flush when _lastUpdate lags behind tStop", async () => {
			// Dynamic stop(0.15) with _lastUpdate < 0.15 <= now()
			const before015: number[] = [];
			const at015: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => before015.push(time), 0.149995);
				transport.schedule((time) => at015.push(time), 0.15);
				transport.start(0);
				return atTime(
					0.2,
					holdClock(transport, () => {
						transport.stop(0.15);
					})
				);
			}, 0.3);
			expect(before015).to.have.length(1);
			expect(before015[0]).to.be.closeTo(0.149995, 1e-6);
			expect(at015).to.have.length(0);

			// Dynamic stop(0.35) with _lastUpdate < 0.35 <= now()
			const before035: number[] = [];
			const at035: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule((time) => before035.push(time), 0.349999);
				transport.schedule((time) => at035.push(time), 0.35);
				transport.start(0);
				return atTime(
					0.4,
					holdClock(transport, () => {
						transport.stop(0.35);
					})
				);
			}, 0.5);
			expect(before035).to.have.length(1);
			expect(before035[0]).to.be.closeTo(0.349999, 1e-6);
			expect(at035).to.have.length(0);
		});

		it("filters deferred sub-tick events using post-BPM timestamps when setting ticks while started", async () => {
			// Speedup 120 -> 240 BPM pulls "0.8i" ahead of the seek tick so it must not be dropped
			const speedupSubTick: number[] = [];
			const speedupSeekTarget: number[] = [];
			let speedupTime = 0;
			await Offline((context) => {
				const transport = context.transport;
				transport.PPQ = 10;
				transport.bpm.value = 120;
				transport.schedule((time) => speedupSubTick.push(time), "0.8i");
				transport.schedule(
					(time) => speedupSeekTarget.push(time),
					"10i"
				);
				transport.start(0);
				return atTime(0.02, (t) => {
					speedupTime = t;
					transport.bpm.setValueAtTime(240, t);
					transport.ticks = 10;
				});
			}, 0.1);
			const expectedSubTickTime =
				speedupTime + (0.8 - 20 * speedupTime) / 40;
			const expectedSeekTime = speedupTime + (1 - 20 * speedupTime) / 40;
			expect(speedupSubTick).to.have.length(1);
			expect(speedupSubTick[0]).to.be.closeTo(expectedSubTickTime, 1e-6);
			expect(speedupSeekTarget).to.have.length(1);
			expect(speedupSeekTarget[0]).to.be.closeTo(expectedSeekTime, 1e-6);

			// Slowdown 120 -> 60 BPM pushes swung "1.95i" past the seek tick so it must be discarded
			const slowdownSwung: number[] = [];
			const slowdownSeekTarget: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.PPQ = 10;
				transport.bpm.value = 120;
				transport.swing = 0.25;
				transport.swingSubdivision = "8n";
				transport.schedule((time) => slowdownSwung.push(time), "1.95i");
				transport.schedule(
					(time) => slowdownSeekTarget.push(time),
					"10i"
				);
				transport.start(0);
				return atTime(0.07, (t) => {
					transport.bpm.setValueAtTime(60, t);
					transport.ticks = 10;
				});
			}, 0.25);
			expect(slowdownSwung).to.have.length(0);
			expect(slowdownSeekTarget).to.have.length(1);
		});

		it("preserves in-flight swung schedule and scheduleOnce events across loop wrap pause and double-pause", async () => {
			const swing72 = (Math.sin((72 / 192) * Math.PI) * 0.5) / 6;
			const loop1Invoke = 0.0625 + swing72;

			// Single pause at 0.13s (after loop wrap at 0.125s, before swung invoke ~0.13949s)
			const scheduleHits: number[] = [];
			const onceHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.PPQ = 192;
				transport.swing = 0.5;
				transport.swingSubdivision = "8n";
				transport.setLoopPoints("16n", "8n");
				transport.loop = true;
				transport.schedule((time) => scheduleHits.push(time), "72i");
				transport.scheduleOnce((time) => onceHits.push(time), "72i");
				transport.start(0, "16n").pause(0.13).start(0.2).stop(0.35);
			}, 0.4);
			const expectedSingleLoop1 = 0.2 + (loop1Invoke - 0.13);
			const expectedSingleLoop2 = 0.2575 + swing72;
			expect(scheduleHits).to.have.length(2);
			expect(scheduleHits[0]).to.be.closeTo(expectedSingleLoop1, 1e-4);
			expect(scheduleHits[1]).to.be.closeTo(expectedSingleLoop2, 1e-4);
			expect(onceHits).to.have.length(1);
			expect(onceHits[0]).to.be.closeTo(expectedSingleLoop1, 1e-4);

			// Double-pause after loop wrap before the preserved hit fires
			const doubleScheduleHits: number[] = [];
			const doubleOnceHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.PPQ = 192;
				transport.swing = 0.5;
				transport.swingSubdivision = "8n";
				transport.setLoopPoints("16n", "8n");
				transport.loop = true;
				transport.schedule(
					(time) => doubleScheduleHits.push(time),
					"72i"
				);
				transport.scheduleOnce(
					(time) => doubleOnceHits.push(time),
					"72i"
				);
				transport
					.start(0, "16n")
					.pause(0.13)
					.start(0.2)
					.pause(0.205)
					.start(0.3)
					.stop(0.45);
			}, 0.5);
			const expectedDoubleLoop1 = 0.3 + (expectedSingleLoop1 - 0.205);
			const expectedDoubleLoop2 = 0.3525 + swing72;
			expect(doubleScheduleHits).to.have.length(2);
			expect(doubleScheduleHits[0]).to.be.closeTo(
				expectedDoubleLoop1,
				1e-4
			);
			expect(doubleScheduleHits[1]).to.be.closeTo(
				expectedDoubleLoop2,
				1e-4
			);
			expect(doubleOnceHits).to.have.length(1);
			expect(doubleOnceHits[0]).to.be.closeTo(expectedDoubleLoop1, 1e-4);

			// First pause before wrap (0.1s = 38.4 ticks -> 86.4i), resume at 0.15s,
			// discrete clock-tick wrap fires on step 10 (96.4i >= 96i) at 0.15 + 10/384s
			// (~0.17604s, +0.4 ticks past exact 0.175s), second pause at 0.18s (49.52i)
			const wrapBetweenScheduleHits: number[] = [];
			const wrapBetweenOnceHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.PPQ = 192;
				transport.swing = 0.5;
				transport.swingSubdivision = "8n";
				transport.setLoopPoints("16n", "8n");
				transport.loop = true;
				transport.schedule(
					(time) => wrapBetweenScheduleHits.push(time),
					"72i"
				);
				transport.scheduleOnce(
					(time) => wrapBetweenOnceHits.push(time),
					"72i"
				);
				transport
					.start(0, "16n")
					.pause(0.1)
					.start(0.15)
					.pause(0.18)
					.start(0.25)
					.stop(0.4);
			}, 0.45);
			const expectedWrapBetweenLoop1 =
				0.25 + (0.15 + (loop1Invoke - 0.1) - 0.18);
			const wrapTickTime = 0.15 + 10 / 384;
			const expectedWrapBetweenLoop2 =
				wrapTickTime + 24 / 384 + (0.25 - 0.18) + swing72;
			expect(wrapBetweenScheduleHits).to.have.length(2);
			expect(wrapBetweenScheduleHits[0]).to.be.closeTo(
				expectedWrapBetweenLoop1,
				1e-4
			);
			expect(wrapBetweenScheduleHits[1]).to.be.closeTo(
				expectedWrapBetweenLoop2,
				1e-4
			);
			expect(wrapBetweenOnceHits).to.have.length(1);
			expect(wrapBetweenOnceHits[0]).to.be.closeTo(
				expectedWrapBetweenLoop1,
				1e-4
			);
		});

		it("preserves a swung pickup hit crossing a 1-bar 4/4 loop boundary when paused right after wrap", async () => {
			const scheduleHits: number[] = [];
			const onceHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.PPQ = 192;
				transport.timeSignature = 4;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.setLoopPoints(0, "1m");
				transport.loop = true;
				transport.schedule(
					(time) => scheduleHits.push(time),
					"0:3:3.5"
				);
				transport.scheduleOnce(
					(time) => onceHits.push(time),
					"0:3:3.5"
				);
				transport.start(0).pause(2.0005).start(2.1).stop(2.2);
			}, 2.25);
			const swing744 = Math.sin((168 / 192) * Math.PI) / 6;
			const expectedTime = 2.1 + (744 / 384 + swing744 - 2.0005);
			expect(scheduleHits).to.have.length(1);
			expect(scheduleHits[0]).to.be.closeTo(expectedTime, 1e-4);
			expect(onceHits).to.have.length(1);
			expect(onceHits[0]).to.be.closeTo(expectedTime, 1e-4);
		});
	});

	context("scheduleRepeat", () => {
		it("can schedule a repeated event", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				const eventID = transport.scheduleRepeat(noOp, 1);
				expect(eventID).to.be.a("number");
			});
		});

		it("scheduled event gets invoked with the time of the event", async () => {
			let invoked = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const startTime = 0.1;
				const eventID = transport.scheduleRepeat(
					(time) => {
						expect(time).to.be.closeTo(startTime, 0.01);
						invoked = true;
						transport.clear(eventID);
					},
					1,
					0
				);
				transport.start(startTime);
			}, 0.3);
			expect(invoked).to.equal(true);
		});

		it("can cancel the timeline of scheduleRepeat", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.scheduleRepeat(
					() => {
						throw new Error("should not call this");
					},
					0.01,
					0
				);
				transport.cancel(0);
				transport.start(0);
			});
		});

		it("can schedule events with TransportTime", async () => {
			let invoked = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const startTime = 0.1;
				const eighth = transport.toSeconds("8n");
				transport.scheduleRepeat(
					(time) => {
						expect(time).to.be.closeTo(startTime + eighth, 0.01);
						invoked = true;
					},
					"1n",
					TransportTime("8n")
				);
				transport.start(startTime);
			}, 0.4);
			expect(invoked).to.equal(true);
		});

		it("can clear a scheduled event", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				const eventID = transport.scheduleRepeat(
					() => {
						throw new Error("should not call this function");
					},
					1,
					0
				);
				transport.clear(eventID);
				transport.stop();
			});
		});

		it("can be scheduled in the future", async () => {
			let invoked = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const startTime = 0.1;
				const eventID = transport.scheduleRepeat(
					(time) => {
						transport.clear(eventID);
						expect(time).to.be.closeTo(startTime + 0.2, 0.01);
						invoked = true;
					},
					1,
					0.2
				);
				transport.start(startTime);
			}, 0.5);
			expect(invoked).to.equal(true);
		});

		it("repeats a repeat event", async () => {
			let invocations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.scheduleRepeat(
					() => {
						invocations++;
					},
					0.1,
					0
				);
				transport.start();
			}, 0.51);
			expect(invocations).to.equal(6);
		});

		it("repeats at the repeat interval", async () => {
			let wasCalled = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				let repeatTime = -1;
				transport.scheduleRepeat(
					(time) => {
						if (repeatTime !== -1) {
							expect(time - repeatTime).to.be.closeTo(0.1, 0.01);
						}
						repeatTime = time;
						wasCalled = true;
					},
					0.1,
					0
				);
				transport.start();
			}, 0.5);
			expect(wasCalled).to.equal(true);
		});

		it("can schedule multiple events and invoke them in the right order", async () => {
			let first = false;
			let second = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const firstID = transport.scheduleRepeat(
					() => {
						first = true;
						transport.clear(firstID);
					},
					1,
					0.1
				);
				const secondID = transport.scheduleRepeat(
					() => {
						transport.clear(secondID);
						expect(first).to.equal(true);
						second = true;
					},
					1,
					0.11
				);
				transport.start();
			}, 0.3);
			expect(first);
			expect(second);
		});

		it("repeats for the given interval", async () => {
			let repeatCount = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.scheduleRepeat(
					(time) => {
						repeatCount++;
					},
					0.1,
					0,
					0.5
				);
				transport.start();
			}, 0.61);
			expect(repeatCount).to.equal(5);
		});

		it("can add an event after the Transport is started", async () => {
			let invocations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.start(0);
				let wasScheduled = false;
				const times = [0.15, 0.3];
				return (time) => {
					if (time > 0.1 && !wasScheduled) {
						wasScheduled = true;
						transport.scheduleRepeat(
							(repeatedTime) => {
								expect(repeatedTime).to.be.closeTo(
									times[invocations],
									0.01
								);
								invocations++;
							},
							0.15,
							0.15
						);
					}
				};
			}, 0.31);
			expect(invocations).to.equal(2);
		});

		it("can add an event to the past after the Transport is started", async () => {
			let invocations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.start(0);
				let wasScheduled = false;
				const times = [0.15, 0.25];
				return (time) => {
					if (time >= 0.12 && !wasScheduled) {
						wasScheduled = true;
						transport.scheduleRepeat(
							(repeatedTime) => {
								expect(repeatedTime).to.be.closeTo(
									times[invocations],
									0.01
								);
								invocations++;
							},
							0.1,
							0.05
						);
					}
				};
			}, 0.3);
			expect(invocations).to.equal(2);
		});

		it("preserves exact fractional-tick start times without doubling remainder", async () => {
			const fired: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => {
						fired.push(time);
					},
					"4n",
					0.001
				);
				transport.start(0);
			}, 1.6);
			expect(fired.length).to.equal(4);
			for (let k = 0; k < fired.length; k++) {
				expect(fired[k]).to.be.closeTo(0.001 + k * 0.5, 1e-6);
			}
		});

		it("fires all occurrences accurately for sub-tick intervals", async () => {
			const fired: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				const tickSec = 60 / (120 * transport.PPQ);
				transport.scheduleRepeat(
					(time) => {
						fired.push(time);
					},
					0.25 * tickSec,
					0,
					2 * tickSec
				);
				transport.start(0);
			}, 0.05);
			const tickSec = 60 / (120 * 192);
			expect(fired.length).to.equal(8);
			for (let k = 0; k < fired.length; k++) {
				expect(fired[k]).to.be.closeTo(k * 0.25 * tickSec, 1e-6);
			}
		});

		it("immediately halts remaining sub-tick occurrences when cleared inside its callback", async () => {
			const fired: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				const tickSec = 60 / (120 * transport.PPQ);
				const repeatId = transport.scheduleRepeat((time) => {
					fired.push(time);
					if (fired.length === 2) {
						transport.clear(repeatId);
					}
				}, 0.25 * tickSec);
				transport.start(0);
			}, 0.05);
			expect(fired.length).to.equal(2);
		});

		it("fires at t=0 when start offset is an exact multiple of a fractional-tick repeat interval", async () => {
			const cases = [
				{ bpm: 120, interval: 0.3, offset: 1.5 },
				{ bpm: 120, interval: 0.3, offset: 4.5 },
				{ bpm: 140, interval: 0.5, offset: 3.5 },
				{ bpm: 128, interval: 1, offset: 3 },
			];
			for (const { bpm, interval, offset } of cases) {
				const fired: number[] = [];
				await Offline((context) => {
					const transport = context.transport;
					transport.bpm.value = bpm;
					transport.scheduleRepeat(
						(time) => {
							fired.push(time);
						},
						interval,
						0
					);
					transport.start(0, offset);
				}, interval * 1.5);
				expect(fired).to.have.length(2);
				expect(fired[0]).to.be.closeTo(0, 1e-4);
				expect(fired[1]).to.be.closeTo(interval, 1e-4);
			}
		});

		it("fires all swung scheduleRepeat hits without deadlocking and cancels in-flight deferred hits on clear()", async () => {
			const swungHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.scheduleRepeat(
					(time) => swungHits.push(time),
					"32n",
					0,
					1.0
				);
				transport.start(0);
			}, 1.05);
			const expectedHits: number[] = [];
			for (let k = 0; k < 16; k++) {
				const tick = k * 24;
				const baseTime = k * 0.0625;
				const swingOffset =
					tick % 192 === 0
						? 0
						: (Math.sin(((tick % 192) / 192) * Math.PI) * 1) / 6;
				expectedHits.push(baseTime + swingOffset);
			}
			expectedHits.sort((a, b) => a - b);
			expect(swungHits).to.have.length(16);
			for (let i = 0; i < expectedHits.length; i++) {
				expect(swungHits[i]).to.be.closeTo(expectedHits[i], 1e-4);
			}

			// Unbounded scheduleRepeat(cb, "32n", 0) also continues firing past 1.0s without deadlocking
			const unboundedHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.scheduleRepeat(
					(time) => unboundedHits.push(time),
					"32n",
					0
				);
				transport.start(0);
			}, 1.05);
			const expectedUnbounded = [...expectedHits, 1.0].sort(
				(a, b) => a - b
			);
			expect(unboundedHits).to.have.length(17);
			for (let i = 0; i < expectedUnbounded.length; i++) {
				expect(unboundedHits[i]).to.be.closeTo(
					expectedUnbounded[i],
					1e-4
				);
			}

			// Clearing a swung repeat event while hits at ticks 72 (0.3415s) and 96 (0.4167s)
			// are already deferred in-flight cancels all remaining hits cleanly
			const clearedHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				const id = transport.scheduleRepeat(
					(time) => clearedHits.push(time),
					"32n",
					0
				);
				transport.start(0);
				return atTime(0.3, () => {
					transport.clear(id);
				});
			}, 0.8);
			expect(clearedHits).to.have.length(3);
			expect(clearedHits[0]).to.be.closeTo(expectedHits[0], 1e-4);
			expect(clearedHits[1]).to.be.closeTo(expectedHits[1], 1e-4);
			expect(clearedHits[2]).to.be.closeTo(expectedHits[2], 1e-4);
		});

		it("preserves swung scheduleRepeat hits across pause/resume and discards them on seek-resume", async () => {
			// pause(0.3).start(0.5) preserves the in-flight swung "8n" (tick 96) and fires it once at 0.61667s
			const resumedHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.scheduleRepeat(
					(time) => resumedHits.push(time),
					"8n",
					0
				);
				transport.start(0).pause(0.3).start(0.5);
			}, 0.8);
			expect(resumedHits).to.have.length(3);
			expect(resumedHits[0]).to.be.closeTo(0, 1e-4);
			expect(resumedHits[1]).to.be.closeTo(
				0.5 + 0.25 + 1 / 6 - 0.3,
				1e-4
			);
			expect(resumedHits[2]).to.be.closeTo(0.7, 1e-4);

			// pause(0.3).start(0.5, 0) discards the pre-pause swung hit cleanly
			const seekResumeHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.scheduleRepeat(
					(time) => seekResumeHits.push(time),
					"8n",
					0
				);
				transport.start(0).pause(0.3).start(0.5, 0);
			}, 0.96);
			expect(seekResumeHits).to.have.length(3);
			expect(seekResumeHits[0]).to.be.closeTo(0, 1e-4);
			expect(seekResumeHits[1]).to.be.closeTo(0.5, 1e-4);
			expect(seekResumeHits[2]).to.be.closeTo(0.5 + 0.25 + 1 / 6, 1e-4);
		});

		it("does not double-fire scheduleRepeat across an exact integer-tick pause when a step undershoots by 1 ULP", async () => {
			const hits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat((time) => hits.push(time), 0.35, 0);
				transport.start(0).pause(1.75).start(2.0).stop(2.1);
			}, 2.2);
			const expected = [0, 0.35, 0.7, 1.05, 1.4, 2.0];
			expect(hits).to.have.length(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(hits[i]).to.be.closeTo(expected[i], 1e-6);
			}
		});

		it("does not double-fire scheduleRepeat across a post-integer-tick pause within snap tolerance", async () => {
			const hits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat((time) => hits.push(time), 0.35, 0);
				transport
					.start(0)
					.pause(1.75 + 2e-12)
					.start(2.0)
					.stop(2.1);
			}, 2.2);
			const expected = [0, 0.35, 0.7, 1.05, 1.4, 2.0];
			expect(hits).to.have.length(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(hits[i]).to.be.closeTo(expected[i], 1e-6);
			}
		});

		it("does not double-fire scheduleRepeat across a double-pause near an integer tick", async () => {
			const hits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat((time) => hits.push(time), 0.35, 0);
				transport
					.start(0)
					.pause(1.75)
					.start(2.0)
					.pause(2.0 + 2.5e-12)
					.start(3.0)
					.stop(3.1);
			}, 3.2);
			const expected = [0, 0.35, 0.7, 1.05, 1.4, 3.0];
			expect(hits).to.have.length(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(hits[i]).to.be.closeTo(expected[i], 1e-6);
			}

			// First pause slightly before invokeTime leaves positive remainingTime on a non-swung event
			const preBoundaryHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => preBoundaryHits.push(time),
					0.35,
					0
				);
				transport
					.start(0)
					.pause(1.75 - 1e-12)
					.start(2.0)
					.pause(2.0 + 3.2e-12)
					.start(3.0)
					.stop(3.1);
			}, 3.2);
			expect(preBoundaryHits).to.have.length(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(preBoundaryHits[i]).to.be.closeTo(expected[i], 1e-6);
			}

			// Second pause outside snap tolerance fires step 5 once at 2.0s without re-firing at 3.0s
			const outsideTolHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => outsideTolHits.push(time),
					0.35,
					0
				);
				transport
					.start(0)
					.pause(1.75)
					.start(2.0)
					.pause(2.0 + 5e-12)
					.start(3.0)
					.stop(3.1);
			}, 3.2);
			const expectedOutside = [0, 0.35, 0.7, 1.05, 1.4, 2.0];
			expect(outsideTolHits).to.have.length(expectedOutside.length);
			for (let i = 0; i < expectedOutside.length; i++) {
				expect(outsideTolHits[i]).to.be.closeTo(
					expectedOutside[i],
					1e-6
				);
			}
		});

		it("handles sub-tick repeat and plain schedule events within snap tolerance below an exact integer pause", async () => {
			const repeatHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => repeatHits.push(time),
					"0.9999999991i",
					0
				);
				transport
					.start(0)
					.pause(1 / 384)
					.start(0.01)
					.stop(0.014);
			}, 0.02);
			const expectedRepeat = [0, 0.01, 0.01 + 0.9999999982 / 384];
			expect(repeatHits).to.have.length(expectedRepeat.length);
			for (let i = 0; i < expectedRepeat.length; i++) {
				expect(repeatHits[i]).to.be.closeTo(expectedRepeat[i], 1e-6);
			}

			const outsideHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => outsideHits.push(time),
					"0.9999999989i",
					0
				);
				transport
					.start(0)
					.pause(1 / 384)
					.start(0.01)
					.stop(0.014);
			}, 0.02);
			const expectedOutside = [
				0,
				0.9999999989 / 384,
				0.01 + 0.9999999978 / 384,
			];
			expect(outsideHits).to.have.length(expectedOutside.length);
			for (let i = 0; i < expectedOutside.length; i++) {
				expect(outsideHits[i]).to.be.closeTo(expectedOutside[i], 1e-6);
			}

			const plainHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.schedule(
					(time) => plainHits.push(time),
					"0.9999999991i"
				);
				transport
					.start(0)
					.pause(1 / 384)
					.start(0.01);
			}, 0.02);
			expect(plainHits).to.have.length(1);
			expect(plainHits[0]).to.be.closeTo(0.01, 1e-6);
		});

		it("does not deadlock sub-tick scheduleRepeat when paused between snap tolerance and epsilon past start time", async () => {
			const hits: number[] = [];
			const pauseTime = 0.6 / 384 + 1e-9;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => hits.push(time),
					"0.6i",
					"0.6i"
				);
				transport.start(0).pause(pauseTime).start(0.01).stop(0.02);
			}, 0.025);
			const pausedTicks = pauseTime * 384;
			const expected = [
				0.6 / 384,
				0.01 + (1.2 - pausedTicks) / 384,
				0.01 + (1.8 - pausedTicks) / 384,
				0.01 + (2.4 - pausedTicks) / 384,
				0.01 + (3.0 - pausedTicks) / 384,
				0.01 + (3.6 - pausedTicks) / 384,
				0.01 + (4.2 - pausedTicks) / 384,
			];
			expect(hits).to.have.length(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(hits[i]).to.be.closeTo(expected[i], 1e-6);
			}

			// Fresh integer-tick start with step 0 inside [N - snapTol, N) promotes cleanly without dropping
			const freshHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => freshHits.push(time),
					"0.6i",
					"0.9999999995i"
				);
				transport.start(0, "1i").stop(0.0055);
			}, 0.01);
			const expectedFresh = [
				0,
				(0.9999999995 + 0.6 - 1) / 384,
				(0.9999999995 + 1.2 - 1) / 384,
				(0.9999999995 + 1.8 - 1) / 384,
			];
			expect(freshHits).to.have.length(expectedFresh.length);
			for (let i = 0; i < expectedFresh.length; i++) {
				expect(freshHits[i]).to.be.closeTo(expectedFresh[i], 1e-6);
			}

			// Preserved step 0 across an integer-tick pause deduplicates cleanly on resume
			const resumeStep0Hits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => resumeStep0Hits.push(time),
					"0.6i",
					"0.9999999995i"
				);
				transport
					.start(0)
					.pause(1 / 384)
					.start(0.01)
					.stop(0.0155);
			}, 0.02);
			const expectedResume = expectedFresh.map((t) => 0.01 + t);
			expect(resumeStep0Hits).to.have.length(expectedResume.length);
			for (let i = 0; i < expectedResume.length; i++) {
				expect(resumeStep0Hits[i]).to.be.closeTo(
					expectedResume[i],
					1e-6
				);
			}
		});

		it("does not drop a scheduleRepeat occurrence across a tight post-event pause within tick snap tolerance", async () => {
			const subTickHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => subTickHits.push(time),
					"0.5i",
					0
				);
				transport
					.start(0)
					.pause(0.5 / 384 + 1e-13)
					.start(0.01)
					.stop(0.011);
			}, 0.02);
			expect(subTickHits).to.have.length(2);
			expect(subTickHits[0]).to.be.closeTo(0, 1e-6);
			expect(subTickHits[1]).to.be.closeTo(0.01, 1e-6);

			const fracSecHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.scheduleRepeat(
					(time) => fracSecHits.push(time),
					0.15,
					0
				);
				transport
					.start(0)
					.pause(0.15 + 2e-12)
					.start(0.3)
					.stop(0.4);
			}, 0.5);
			expect(fracSecHits).to.have.length(2);
			expect(fracSecHits[0]).to.be.closeTo(0, 1e-6);
			expect(fracSecHits[1]).to.be.closeTo(0.3, 1e-6);
		});

		it("does not prematurely re-invoke in-flight deferred once or scheduleRepeat children on a tight swung loop wrap", async () => {
			const repeatHits: number[] = [];
			const onceHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.setLoopPoints("16n", "8n");
				transport.loop = true;
				transport.scheduleRepeat(
					(time) => repeatHits.push(time),
					"32n",
					0
				);
				transport.scheduleOnce((time) => onceHits.push(time), "72i");
				transport.start(0, "16n").stop(0.28);
				return atTime(0.13, () => {
					transport.swing = 0;
				});
			}, 0.3);

			const swing48 = (Math.sin((48 / 192) * Math.PI) * 1) / 6;
			const swing72 = (Math.sin((72 / 192) * Math.PI) * 1) / 6;
			const expectedRepeat = [
				swing48,
				0.1875,
				0.0625 + swing72,
				0.125 + swing48,
				0.25,
			];
			expect(repeatHits).to.have.length(expectedRepeat.length);
			for (let i = 0; i < expectedRepeat.length; i++) {
				expect(repeatHits[i]).to.be.closeTo(expectedRepeat[i], 1e-4);
			}
			expect(onceHits).to.have.length(1);
			expect(onceHits[0]).to.be.closeTo(0.0625 + swing72, 1e-4);
		});

		it("preserves prior-loop swung scheduleRepeat hits across post-wrap pause/resume without suppressing the new loop step", async () => {
			const swing48 = Math.sin((48 / 192) * Math.PI) / 6;
			const swing72 = Math.sin((72 / 192) * Math.PI) / 6;

			// Resume without seeking: Loop 1 step 3 (72i) fires and Loop 2 step 3 (72i) is not suppressed
			const resumedHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.PPQ = 192;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.setLoopPoints("16n", "8n");
				transport.loop = true;
				transport.scheduleRepeat(
					(time) => resumedHits.push(time),
					"32n",
					0
				);
				transport.start(0, "16n").pause(0.13).start(0.3).stop(0.53);
			}, 0.58);
			const expectedResumed = [
				swing48,
				0.3 + (0.0625 + swing72 - 0.13),
				0.3 + (0.125 + swing48 - 0.13),
				0.3575 + swing72,
			];
			expect(resumedHits).to.have.length(expectedResumed.length);
			for (let i = 0; i < expectedResumed.length; i++) {
				expect(resumedHits[i]).to.be.closeTo(expectedResumed[i], 1e-4);
			}

			// Seek-resume with explicit offset discards the paused prior-loop hit cleanly
			const seekResumeHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.PPQ = 192;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.setLoopPoints("16n", "8n");
				transport.loop = true;
				transport.scheduleRepeat(
					(time) => seekResumeHits.push(time),
					"32n",
					0
				);
				transport.start(0, "16n").pause(0.13);
				return atTime(0.2, () => {
					transport.start(0.3, "16n").stop(0.53);
				});
			}, 0.58);
			const expectedSeek = [swing48, 0.3 + swing48, 0.3625 + swing72];
			expect(seekResumeHits).to.have.length(expectedSeek.length);
			for (let i = 0; i < expectedSeek.length; i++) {
				expect(seekResumeHits[i]).to.be.closeTo(expectedSeek[i], 1e-4);
			}

			// Seeking via transport.ticks while paused also discards the paused prior-loop hit
			const tickSeekHits: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.PPQ = 192;
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				transport.setLoopPoints("16n", "8n");
				transport.loop = true;
				transport.scheduleRepeat(
					(time) => tickSeekHits.push(time),
					"32n",
					0
				);
				transport.start(0, "16n").pause(0.13);
				return atTime(0.2, () => {
					transport.ticks = 48;
					transport.start(0.3).stop(0.53);
				});
			}, 0.58);
			expect(tickSeekHits).to.have.length(expectedSeek.length);
			for (let i = 0; i < expectedSeek.length; i++) {
				expect(tickSeekHits[i]).to.be.closeTo(expectedSeek[i], 1e-4);
			}
		});
	});

	context("scheduleOnce", () => {
		it("can schedule a single event on the timeline", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				const eventID = transport.scheduleOnce(() => {}, 0);
				expect(eventID).to.be.a("number");
			});
		});

		it("scheduled event gets invoked with the time of the event", async () => {
			let invoked = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const startTime = 0.1;
				const eventID = transport.scheduleOnce((time) => {
					invoked = true;
					transport.clear(eventID);
					expect(time).to.be.closeTo(startTime, 0.01);
				}, 0);
				transport.start(startTime);
			}, 0.2);
			expect(invoked).to.equal(true);
		});

		it("can schedule events with TransportTime", async () => {
			let invoked = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const startTime = 0.1;
				const eighth = transport.toSeconds("8n");
				transport.scheduleOnce((time) => {
					expect(time).to.be.closeTo(startTime + eighth, 0.01);
					invoked = true;
				}, TransportTime("8n"));
				transport.start(startTime);
			}, 0.5);
			expect(invoked).to.equal(true);
		});

		it("can clear a scheduled event", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				const eventID = transport.scheduleOnce(() => {
					throw new Error("should not call this function");
				}, 0);
				transport.clear(eventID);
				transport.start();
			});
		});

		it("can be scheduled in the future", async () => {
			let invoked = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const startTime = transport.now() + 0.1;
				const eventID = transport.scheduleOnce((time) => {
					transport.clear(eventID);
					expect(time).to.be.closeTo(startTime + 0.3, 0.01);
					invoked = true;
				}, 0.3);
				transport.start(startTime);
			}, 0.5);
			expect(invoked).to.equal(true);
		});

		it("the event is removed after is is invoked", async () => {
			let iterations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.scheduleOnce(() => {
					iterations++;
				}, 0);
				transport.start().stop("+0.1").start("+0.2");
			}, 0.5);
			expect(iterations).to.be.lessThan(2);
		});

		it("clears a scheduleOnce event before invoking its callback", async () => {
			let calls = 0;
			let clearedBeforeCallback = false;
			let clearSpy: sinon.SinonSpy | undefined;
			try {
				await Offline((context) => {
					const transport = new TransportInstance({ context });
					clearSpy = sinon.spy(transport, "clear");
					const id = transport.scheduleOnce(() => {
						calls++;
						clearedBeforeCallback = Boolean(
							clearSpy?.calledWith(id)
						);
					}, 0);
					transport.start(0).stop(0.05).start(0.1);
				}, 0.2);
			} finally {
				clearSpy?.restore();
			}
			expect(calls).to.equal(1);
			expect(clearedBeforeCallback).to.equal(true);
		});

		it("coerces cross-context TicksClass values to the target Transport context in scheduleOnce", async () => {
			const otherCtx = new OfflineContext(1, 0.1, 44100);
			otherCtx.transport.bpm.value = 60;
			const otherQuarter = new TicksClass(otherCtx, "4n");
			const firedTimes: number[] = [];
			try {
				await Offline((context) => {
					const transport = context.transport;
					transport.bpm.value = 120;
					transport.scheduleOnce(
						(time) => firedTimes.push(time),
						otherQuarter
					);
					transport.start(0);
				}, 1.2);
			} finally {
				otherCtx.dispose();
			}
			expect(firedTimes).to.have.length(1);
			expect(firedTimes[0]).to.be.closeTo(1.0, 1e-3);
		});
	});

	context("events", () => {
		it("invokes start/stop/pause events", async () => {
			let invocations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.on("start", () => {
					invocations++;
				});
				transport.on("stop", () => {
					invocations++;
				});
				transport.on("pause", () => {
					invocations++;
				});
				transport.start().stop(0.1).start(0.2);
			}, 0.5);
			expect(invocations).to.equal(3);
		});

		it("does not drop the transport's stop event when stop/start outrun the clock's tick loop (#1419)", async () => {
			const stopEvents: number[] = [];
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.on("stop", (time) => {
					stopEvents.push(time);
				});
				transport.start(0);
				return atTime(
					0.02,
					holdClock(transport, () => {
						transport.stop(0.015);
						transport.start(0.018);
					})
				);
			}, 0.03);
			expect(stopEvents).to.deep.equal([0.015]);
		});

		it("does not fire an event scheduled after stop() from the previous run (#1502)", async () => {
			const invocations: number[] = [];
			let restartTime = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.start(0);
				return atTime(
					0.02,
					holdClock(transport, (time) => {
						transport.stop(time);
						// For the next run, at a position the previous run passed
						// between its last processed tick and the stop.
						transport.schedule((t) => invocations.push(t), "5i");
						restartTime = time + 0.005;
						transport.start(restartTime);
					})
				);
			}, 0.05);
			expect(invocations).to.have.length(1);
			expect(invocations[0]).to.be.at.least(restartTime);
		});

		it("invokes start event with correct offset", async () => {
			let wasCalled = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.on("start", (time, offset) => {
					expect(time).to.be.closeTo(0.2, 0.01);
					expect(offset).to.be.closeTo(0.5, 0.001);
					wasCalled = true;
				});
				transport.start(0.2, "4n");
			}, 0.3);
			expect(wasCalled).to.equal(true);
		});

		it("invokes the event just before the scheduled time", async () => {
			let invoked = false;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.on("start", (time, offset) => {
					expect(time - transport.context.currentTime).to.be.closeTo(
						0,
						0.01
					);
					expect(offset).to.equal(0);
					invoked = true;
				});
				transport.start(0.2);
			}, 0.3);
			expect(invoked).to.equal(true);
		});

		it("passes in the time argument to the events", async () => {
			let invocations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const now = transport.now();
				transport.on("start", (time) => {
					invocations++;
					expect(time).to.be.closeTo(now + 0.1, 0.01);
				});
				transport.on("stop", (time) => {
					invocations++;
					expect(time).to.be.closeTo(now + 0.2, 0.01);
				});
				transport.start("+0.1").stop("+0.2");
			}, 0.3);
			expect(invocations).to.equal(2);
		});

		it("invokes the 'loop' method on loop", async () => {
			let loops = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				const sixteenth = transport.toSeconds("16n");
				transport.setLoopPoints(0, sixteenth);
				transport.loop = true;
				let lastLoop = -1;
				transport.on("loop", (time) => {
					loops++;
					if (lastLoop !== -1) {
						expect(time - lastLoop).to.be.closeTo(sixteenth, 0.001);
					}
					lastLoop = time;
				});
				transport.start(0).stop(sixteenth * 5.1);
			}, 0.7);
			expect(loops).to.equal(5);
		});

		it("updates ticks before emitting 'ticks' event when stopped", () => {
			return Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				let seenTicks = -1;
				let seenCurrentTicks = -1;
				let seenSeconds = -1;
				transport.on("ticks", (time) => {
					seenTicks = transport.getTicksAtTime(time);
					seenCurrentTicks = transport.ticks;
					seenSeconds = transport.getSecondsAtTime(time);
				});
				transport.ticks = 384;
				expect(seenTicks).to.equal(384);
				expect(seenCurrentTicks).to.equal(384);
				expect(seenSeconds).to.be.closeTo(1, 0.001);
			});
		});

		it("updates ticks before emitting 'ticks' event when paused", async () => {
			let seenTicks = -1;
			let seenCurrentTicks = -1;
			let seenSeconds = -1;
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.start(0).pause(0.25);
				return atTime(0.3, () => {
					transport.on("ticks", (time) => {
						seenTicks = transport.getTicksAtTime(time);
						seenCurrentTicks = transport.ticks;
						seenSeconds = transport.getSecondsAtTime(time);
					});
					transport.ticks = 768;
				});
			}, 0.4);
			expect(seenTicks).to.equal(768);
			expect(seenCurrentTicks).to.equal(768);
			expect(seenSeconds).to.be.closeTo(2, 0.001);
		});
	});

	context("swing", () => {
		it("can get/set the swing subdivision", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.swingSubdivision = "8n";
				expect(transport.swingSubdivision).to.equal("8n");
				transport.swingSubdivision = "4n";
				expect(transport.swingSubdivision).to.equal("4n");
			});
		});

		it("can get/set the swing amount", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.swing = 0.5;
				expect(transport.swing).to.equal(0.5);
				transport.swing = 0;
				expect(transport.swing).to.equal(0);
			});
		});

		it("can swing", async () => {
			let invocations = 0;
			await Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.swing = 1;
				transport.swingSubdivision = "8n";
				const eightNote = transport.toSeconds("8n");
				// downbeat, no swing
				transport.schedule((time) => {
					invocations++;
					expect(time).is.closeTo(0, 0.001);
				}, 0);
				// eighth note has swing
				transport.schedule((time) => {
					invocations++;
					expect(time).is.closeTo((eightNote * 5) / 3, 0.001);
				}, "8n");
				// sixteenth note is also swung
				transport.schedule((time) => {
					invocations++;
					expect(time).is.closeTo(eightNote, 0.05);
				}, "16n");
				// no swing on the quarter
				transport.schedule((time) => {
					invocations++;
					expect(time).is.closeTo(eightNote * 2, 0.001);
				}, "4n");
				transport.start(0).stop(0.7);
			}, 0.7);
			expect(invocations).to.equal(4);
		});

		it("avoids NaN or Infinity swing offset with zero swingSubdivision or 0 BPM", async () => {
			const zeroSubdivTimes: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.swing = 0.5;
				transport.swingSubdivision = "0";
				transport.schedule((time) => zeroSubdivTimes.push(time), "8n");
				transport.start(0);
			}, 0.4);
			expect(zeroSubdivTimes).to.have.length(1);
			expect(zeroSubdivTimes[0]).to.be.closeTo(0.25, 1e-4);

			const zeroBpmTimes: number[] = [];
			await Offline((context) => {
				const transport = context.transport;
				transport.swing = 0.5;
				transport.swingSubdivision = "8n";
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 0.25);
				transport.schedule((time) => zeroBpmTimes.push(time), "8n");
				transport.start(0);
			}, 0.4);
			expect(zeroBpmTimes).to.have.length(1);
			expect(zeroBpmTimes[0]).to.be.closeTo(0.25, 1e-4);
		});
	});

	context("dispose", () => {
		it("cleans up scheduled events, synced signal nodes, loop state, and listeners safely on repeated calls", () => {
			return Offline((context) => {
				const transport = new TransportInstance({ context });
				transport.schedule(() => {}, "4n");
				transport.scheduleOnce(() => {}, "8n");
				transport.scheduleRepeat(() => {}, "16n");
				transport.loop = true;

				const freqSignal = new Signal(440, "frequency");
				const timeSignal = new Signal(0.5, "time");
				transport.syncSignal(freqSignal);
				transport.syncSignal(timeSignal);

				interface TransportInternals {
					_loop: { disposed: boolean };
					_scheduledEvents: Record<string, unknown>;
					_syncedSignals: Array<{
						nodes: Array<{ disposed: boolean }>;
					}>;
					_events?: Record<string, unknown>;
				}
				const internals = transport as unknown as TransportInternals;
				const syncedNodes: Array<{ disposed: boolean }> = [];
				for (const entry of internals._syncedSignals) {
					syncedNodes.push(...entry.nodes);
				}
				expect(syncedNodes.length).to.be.greaterThan(0);

				// Externally dispose one synced signal before transport.dispose()
				freqSignal.dispose();

				let listenerCalls = 0;
				transport.on("start", () => {
					listenerCalls++;
				});

				expect(() => {
					transport.dispose();
					transport.dispose();
				}).to.not.throw();

				expect(transport.disposed).to.equal(true);
				expect(internals._loop.disposed).to.equal(true);
				expect(Object.keys(internals._scheduledEvents)).to.have.length(
					0
				);
				expect(internals._syncedSignals).to.have.length(0);
				for (const node of syncedNodes) {
					expect(node.disposed).to.equal(true);
				}
				expect(internals._events).to.equal(undefined);

				transport.emit("start", 0, 0);
				expect(listenerCalls).to.equal(0);

				timeSignal.dispose();
			});
		});

		it("supports syncSignal on non-global contexts", async () => {
			const isolatedContext = new OfflineContext(1, 0.1, 44100);
			const isolatedTransport = new TransportInstance({
				context: isolatedContext,
			});
			const isolatedFreq = new Signal({
				context: isolatedContext,
				units: "frequency",
				value: 440,
			});
			const isolatedTime = new Signal({
				context: isolatedContext,
				units: "time",
				value: 0.5,
			});
			expect(() => {
				isolatedTransport.syncSignal(isolatedFreq);
				isolatedTransport.syncSignal(isolatedTime);
			}).to.not.throw();
			isolatedTransport.unsyncSignal(isolatedFreq);
			isolatedTransport.unsyncSignal(isolatedTime);
			expect(isolatedFreq.value).to.equal(440);
			expect(isolatedTime.value).to.equal(0.5);
			isolatedTransport.dispose();
			isolatedFreq.dispose();
			isolatedTime.dispose();
			await isolatedContext.close();
		});

		it("disconnects transport.bpm from synced signal nodes on unsyncSignal and Oscillator/Tremolo dispose without affecting other synced signals", async () => {
			const buffer = await Offline((context) => {
				const { transport } = context;
				transport.bpm.value = 120;
				const bpmNative = (
					transport.bpm as unknown as {
						output: { output: { output: AudioNode } };
					}
				).output.output.output;
				try {
					const connectSpy = sinon.spy(bpmNative, "connect");
					const disconnectSpy = sinon.spy(bpmNative, "disconnect");

					const sigA = new Signal(440, "frequency");
					const sigB = new Signal(0.5, "time");
					const repeatedSig = new Signal(330, "frequency");
					const osc = new Oscillator(440);
					const tremolo = new Tremolo(4, 0.5);

					transport.syncSignal(sigA);
					transport.syncSignal(sigB);
					transport.syncSignal(repeatedSig);
					transport.syncSignal(repeatedSig);
					osc.syncFrequency();
					tremolo.sync();

					expect(connectSpy.callCount).to.equal(8);
					const connectedTargets = connectSpy
						.getCalls()
						.map((call) => (call.args as unknown[])[0]);

					transport.unsyncSignal(sigA);
					transport.unsyncSignal(sigB);
					transport.unsyncSignal(repeatedSig);
					osc.dispose();
					tremolo.dispose();
					expect(repeatedSig.value).to.be.closeTo(330, 0.01);
					sigA.dispose();
					sigB.dispose();
					repeatedSig.dispose();

					expect(disconnectSpy.callCount).to.equal(
						connectSpy.callCount
					);
					const disconnectedTargets = disconnectSpy
						.getCalls()
						.map((call) => (call.args as unknown[])[0]);
					expect(disconnectedTargets).to.have.members(
						connectedTargets
					);

					// Verify transport.dispose() also disconnects synced nodes from bpm
					// and unsyncSignal works alongside a direct override connection on bpm
					const extraTransport = new TransportInstance({ context });
					const extraBpmNative = (
						extraTransport.bpm as unknown as {
							output: { output: { output: AudioNode } };
						}
					).output.output.output;
					const extraConnectSpy = sinon.spy(
						extraBpmNative,
						"connect"
					);
					const extraDisconnectSpy = sinon.spy(
						extraBpmNative,
						"disconnect"
					);
					const directTarget = new Signal({ context, value: 7 });
					(extraTransport.bpm as unknown as Signal).connect(
						directTarget
					);
					expect(directTarget.overridden).to.equal(true);
					const extraFreqSig = new Signal({
						context,
						units: "frequency",
						value: 220,
					});
					const extraTimeSig = new Signal({
						context,
						units: "time",
						value: 0.25,
					});
					const extraDropSig = new Signal({
						context,
						units: "frequency",
						value: 110,
					});
					extraTransport.syncSignal(extraFreqSig);
					extraTransport.syncSignal(extraTimeSig);
					extraTransport.syncSignal(extraDropSig);
					expect(extraConnectSpy.callCount).to.equal(4);
					const extraSyncedTargets = extraConnectSpy
						.getCalls()
						.slice(1)
						.map((call) => (call.args as unknown[])[0]);
					extraTransport.unsyncSignal(extraDropSig);
					expect(directTarget.overridden).to.equal(true);
					extraTransport.dispose();
					const extraDisconnectedTargets = extraDisconnectSpy
						.getCalls()
						.map((call) => (call.args as unknown[])[0])
						.filter((target) => target !== undefined);
					expect(extraDisconnectedTargets).to.have.members(
						extraSyncedTargets
					);
					expect(directTarget.overridden).to.equal(false);
					expect(directTarget.value).to.be.closeTo(7, 0.01);
					extraFreqSig.dispose();
					extraTimeSig.dispose();
					extraDropSig.dispose();
					directTarget.dispose();

					// Verify unsyncing one signal leaves another synced signal tracking bpm
					const keepSig = new Signal(5).toDestination();
					const dropSig = new Signal(10);
					transport.syncSignal(keepSig);
					transport.syncSignal(dropSig);
					const dropTarget = (
						connectSpy.lastCall.args as unknown[]
					)[0];
					transport.unsyncSignal(dropSig);
					expect(disconnectSpy.callCount).to.equal(9);
					expect(
						(disconnectSpy.lastCall.args as unknown[])[0]
					).to.equal(dropTarget);
					dropSig.dispose();
					transport.bpm.value = 240;
				} finally {
					sinon.restore();
				}
			}, 0.1);
			expect(buffer.value()).to.be.closeTo(10, 0.01);

			// Verify unsyncing a time-domain signal leaves another time-domain synced signal tracking bpm
			const timeBuffer = await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const keepTimeSig = new Signal("4n", "time").toDestination();
				const dropTimeSig = new Signal("8n", "time");
				transport.syncSignal(keepTimeSig);
				transport.syncSignal(dropTimeSig);
				transport.unsyncSignal(dropTimeSig);
				dropTimeSig.dispose();
				transport.bpm.value = 240;
			}, 0.01);
			expect(timeBuffer.value()).to.be.closeTo(0.25, 0.01);
		});
	});

	context("syncSignal / unsyncSignal lookAhead", () => {
		it("keeps LFO(2).sync() frequency flat at 2.0 across [0, 0.2s) under lookAhead=0.1", async () => {
			const buffer = await Offline(
				(ctx) => {
					ctx.lookAhead = 0.1;
					ctx.now = () => ctx.currentTime + ctx.lookAhead;
					const lfo = new LFO(2);
					lfo.sync();
					lfo.frequency.toDestination();
					expect(
						lfo.frequency.getValueAtTime(ctx.immediate())
					).to.equal(0);
					expect(lfo.frequency.value).to.equal(0);
				},
				0.2,
				1
			);
			const samples = buffer.toArray()[0];
			let maxStep = 0;
			for (let i = 0; i < samples.length; i++) {
				expect(samples[i]).to.be.closeTo(2, 1e-4);
				if (i > 0) {
					maxStep = Math.max(
						maxStep,
						Math.abs(samples[i] - samples[i - 1])
					);
				}
			}
			expect(maxStep).to.be.lessThan(1e-4);
		});

		it("matches lookAhead=0 and avoids a click across [0.095, 0.105] when syncing PingPongDelay.delayTime", async () => {
			const render = (lookAhead: number) =>
				Offline(
					(ctx) => {
						if (lookAhead > 0) {
							ctx.lookAhead = lookAhead;
							ctx.now = () => ctx.currentTime + ctx.lookAhead;
						}
						const delay = new PingPongDelay({
							delayTime: 0.04,
							feedback: 0,
							wet: 1,
						}).toDestination();
						new Oscillator(440, "sine").connect(delay).start(0);
						ctx.transport.syncSignal(delay.delayTime);
					},
					0.2,
					2
				);

			const refBuffer = await render(0);
			const testBuffer = await render(0.1);
			const refChannels = refBuffer.toArray();
			const testChannels = testBuffer.toArray();
			const maxSineStep =
				(2 * Math.PI * 440) / testBuffer.sampleRate + 0.01;
			const startIdx = Math.floor(0.095 * testBuffer.sampleRate);
			const endIdx = Math.ceil(0.105 * testBuffer.sampleRate);

			for (let ch = 0; ch < 2; ch++) {
				const ref = refChannels[ch];
				const actual = testChannels[ch];
				let maxDiff = 0;
				for (let i = 0; i < actual.length; i++) {
					maxDiff = Math.max(maxDiff, Math.abs(actual[i] - ref[i]));
				}
				expect(maxDiff).to.be.lessThan(1e-4);

				let maxAbs = 0;
				let maxWindowStep = 0;
				for (let i = Math.max(1, startIdx); i <= endIdx; i++) {
					maxAbs = Math.max(maxAbs, Math.abs(actual[i]));
					maxWindowStep = Math.max(
						maxWindowStep,
						Math.abs(actual[i] - actual[i - 1])
					);
				}
				expect(maxAbs).to.be.greaterThan(0.9);
				expect(maxWindowStep).to.be.lessThan(maxSineStep);
			}
		});

		it("matches lookAhead=0 without dropout or double-click when unsyncing PingPongDelay.delayTime at t=0", async () => {
			let restoredImmediate = -1;
			const render = (lookAhead: number) =>
				Offline(
					(ctx) => {
						if (lookAhead > 0) {
							ctx.lookAhead = lookAhead;
							ctx.now = () => ctx.currentTime + ctx.lookAhead;
						}
						const delay = new PingPongDelay({
							delayTime: 0.04,
							feedback: 0,
							wet: 1,
						}).toDestination();
						new Oscillator(440, "sine").connect(delay).start(0);
						ctx.transport.syncSignal(delay.delayTime);
						ctx.transport.unsyncSignal(delay.delayTime);
						if (lookAhead > 0) {
							restoredImmediate = delay.delayTime.getValueAtTime(
								ctx.immediate()
							) as number;
						}
					},
					0.2,
					2
				);

			const refBuffer = await render(0);
			const testBuffer = await render(0.1);
			expect(restoredImmediate).to.be.closeTo(0.04, 1e-6);

			const refChannels = refBuffer.toArray();
			const testChannels = testBuffer.toArray();
			const maxSineStep =
				(2 * Math.PI * 440) / testBuffer.sampleRate + 0.01;
			const silenceEndIdx = Math.floor(0.039 * testBuffer.sampleRate);
			const startIdx = Math.floor(0.095 * testBuffer.sampleRate);
			const endIdx = Math.ceil(0.105 * testBuffer.sampleRate);

			for (let ch = 0; ch < 2; ch++) {
				const ref = refChannels[ch];
				const actual = testChannels[ch];
				let maxDiff = 0;
				for (let i = 0; i < actual.length; i++) {
					maxDiff = Math.max(maxDiff, Math.abs(actual[i] - ref[i]));
				}
				expect(maxDiff).to.be.lessThan(1e-4);

				for (let i = 0; i <= silenceEndIdx; i++) {
					expect(Math.abs(actual[i])).to.be.lessThan(1e-6);
				}

				let maxAbs = 0;
				let maxWindowStep = 0;
				for (let i = Math.max(1, startIdx); i <= endIdx; i++) {
					maxAbs = Math.max(maxAbs, Math.abs(actual[i]));
					maxWindowStep = Math.max(
						maxWindowStep,
						Math.abs(actual[i] - actual[i - 1])
					);
				}
				expect(maxAbs).to.be.greaterThan(0.9);
				expect(maxWindowStep).to.be.lessThan(maxSineStep);
			}
		});

		it("matches lookAhead=0 without a 100ms 0s dropout when unsyncing PingPongDelay.delayTime mid-playback at t=0.05", async () => {
			const render = async (lookAhead: number) => {
				let unsyncTime = -1;
				let immediateAfterUnsync = -1;
				let midLookAheadValue = -1;
				const buffer = await Offline(
					(ctx) => {
						if (lookAhead > 0) {
							ctx.lookAhead = lookAhead;
							ctx.now = () => ctx.currentTime + ctx.lookAhead;
						}
						const delay = new PingPongDelay({
							delayTime: 0.04,
							feedback: 0,
							wet: 1,
						}).toDestination();
						new Oscillator(440, "sine").connect(delay).start(0);
						ctx.transport.syncSignal(delay.delayTime);
						return atTime(0.05 + ctx.lookAhead, () => {
							unsyncTime = ctx.immediate();
							ctx.transport.unsyncSignal(delay.delayTime);
							immediateAfterUnsync =
								delay.delayTime.getValueAtTime(
									unsyncTime
								) as number;
							midLookAheadValue = delay.delayTime.getValueAtTime(
								unsyncTime + 0.05
							) as number;
						});
					},
					0.25,
					2
				);
				return {
					buffer,
					immediateAfterUnsync,
					midLookAheadValue,
					unsyncTime,
				};
			};

			const ref = await render(0);
			const actual = await render(0.1);
			expect(actual.unsyncTime).to.be.greaterThan(0.049);
			expect(actual.unsyncTime).to.be.closeTo(ref.unsyncTime, 1e-9);
			expect(actual.immediateAfterUnsync).to.be.closeTo(0.04, 1e-6);
			expect(actual.midLookAheadValue).to.be.closeTo(0.04, 1e-6);

			const refChannels = ref.buffer.toArray();
			const testChannels = actual.buffer.toArray();
			const maxSineStep =
				(2 * Math.PI * 440) / actual.buffer.sampleRate + 0.01;
			const startIdx = Math.floor(0.145 * actual.buffer.sampleRate);
			const endIdx = Math.ceil(0.16 * actual.buffer.sampleRate);

			for (let ch = 0; ch < 2; ch++) {
				const refSamples = refChannels[ch];
				const testSamples = testChannels[ch];
				let maxDiff = 0;
				for (let i = 0; i < testSamples.length; i++) {
					maxDiff = Math.max(
						maxDiff,
						Math.abs(testSamples[i] - refSamples[i])
					);
				}
				expect(maxDiff).to.be.lessThan(1e-4);

				let maxAbs = 0;
				let maxWindowStep = 0;
				for (let i = Math.max(1, startIdx); i <= endIdx; i++) {
					maxAbs = Math.max(maxAbs, Math.abs(testSamples[i]));
					maxWindowStep = Math.max(
						maxWindowStep,
						Math.abs(testSamples[i] - testSamples[i - 1])
					);
				}
				expect(maxAbs).to.be.greaterThan(0.9);
				expect(maxWindowStep).to.be.lessThan(maxSineStep);
			}
		});

		it("avoids 2x jump and 0 Hz dropout on Oscillator.syncFrequency() and mid-playback unsyncFrequency()", async () => {
			const syncBuffer = await Offline(
				(ctx) => {
					ctx.lookAhead = 0.1;
					ctx.now = () => ctx.currentTime + ctx.lookAhead;
					const osc = new Oscillator(440);
					osc.frequency.toDestination();
					osc.syncFrequency();
				},
				0.2,
				1
			);
			const syncSamples = syncBuffer.toArray()[0];
			for (let i = 0; i < syncSamples.length; i++) {
				expect(syncSamples[i]).to.be.closeTo(440, 1e-3);
			}

			const renderUnsync = async (lookAhead: number) => {
				let unsyncTime = -1;
				let restoredImmediate = -1;
				const buffer = await Offline(
					(ctx) => {
						if (lookAhead > 0) {
							ctx.lookAhead = lookAhead;
							ctx.now = () => ctx.currentTime + ctx.lookAhead;
						}
						const osc = new Oscillator(440);
						osc.frequency.toDestination();
						osc.syncFrequency();
						return atTime(0.05 + ctx.lookAhead, () => {
							unsyncTime = ctx.immediate();
							osc.unsyncFrequency();
							restoredImmediate = osc.frequency.getValueAtTime(
								unsyncTime
							) as number;
						});
					},
					0.25,
					1
				);
				return { buffer, restoredImmediate, unsyncTime };
			};

			const ref = await renderUnsync(0);
			const actual = await renderUnsync(0.1);
			expect(actual.unsyncTime).to.be.closeTo(ref.unsyncTime, 1e-9);
			expect(actual.restoredImmediate).to.be.closeTo(440, 1e-6);

			const refSamples = ref.buffer.toArray()[0];
			const testSamples = actual.buffer.toArray()[0];
			let maxDiff = 0;
			for (let i = 0; i < testSamples.length; i++) {
				maxDiff = Math.max(
					maxDiff,
					Math.abs(testSamples[i] - refSamples[i])
				);
			}
			expect(maxDiff).to.be.lessThan(1e-4);

			const postUnsyncIdx =
				Math.ceil(actual.unsyncTime * actual.buffer.sampleRate) + 1;
			for (let i = postUnsyncIdx; i < testSamples.length; i++) {
				expect(testSamples[i]).to.be.closeTo(440, 1e-3);
			}
		});

		it("honors pending signal.value and bpm.value writes before syncSignal, double-syncSignal, and unsyncSignal on disposed signals", async () => {
			const pendingSignalBuffer = await Offline(
				(ctx) => {
					ctx.lookAhead = 0.1;
					ctx.now = () => ctx.currentTime + ctx.lookAhead;
					const sig = new Signal(1).toDestination();
					sig.value = 2;
					ctx.transport.syncSignal(sig);

					const roundTrip = new Signal(1);
					roundTrip.value = 2;
					ctx.transport.syncSignal(roundTrip);
					ctx.transport.unsyncSignal(roundTrip);
					expect(
						roundTrip.getValueAtTime(ctx.immediate())
					).to.be.closeTo(2, 1e-6);
					expect(roundTrip.value).to.be.closeTo(2, 1e-6);
					roundTrip.dispose();
				},
				0.2,
				1
			);
			const pendingSamples = pendingSignalBuffer.toArray()[0];
			for (let i = 0; i < pendingSamples.length; i++) {
				expect(pendingSamples[i]).to.be.closeTo(2, 1e-4);
			}

			const pendingBpmBuffer = await Offline(
				(ctx) => {
					ctx.lookAhead = 0.1;
					ctx.now = () => ctx.currentTime + ctx.lookAhead;
					ctx.transport.bpm.value = 180;
					const sig = new Signal(2).toDestination();
					ctx.transport.syncSignal(sig);
				},
				0.2,
				1
			);
			const bpmSamples = pendingBpmBuffer.toArray()[0];
			const beforeBpmIdx = Math.floor(
				0.095 * pendingBpmBuffer.sampleRate
			);
			const afterBpmIdx = Math.ceil(0.105 * pendingBpmBuffer.sampleRate);
			for (let i = 0; i <= beforeBpmIdx; i++) {
				expect(bpmSamples[i]).to.be.closeTo(4 / 3, 1e-3);
			}
			for (let i = afterBpmIdx; i < bpmSamples.length; i++) {
				expect(bpmSamples[i]).to.be.closeTo(2, 1e-3);
			}

			const doubleSyncBuffer = await Offline(
				(ctx) => {
					ctx.lookAhead = 0.1;
					ctx.now = () => ctx.currentTime + ctx.lookAhead;
					const dup = new Signal(330, "frequency").toDestination();
					ctx.transport.syncSignal(dup);
					ctx.transport.syncSignal(dup);

					const dupUnsync = new Signal(330, "frequency");
					ctx.transport.syncSignal(dupUnsync);
					ctx.transport.syncSignal(dupUnsync);
					ctx.transport.unsyncSignal(dupUnsync);
					expect(
						dupUnsync.getValueAtTime(ctx.immediate())
					).to.be.closeTo(330, 1e-4);
					expect(dupUnsync.value).to.be.closeTo(330, 1e-4);
					dupUnsync.dispose();

					const internals = ctx.transport as unknown as {
						_syncedSignals: Array<{
							signal: unknown;
							nodes: Array<{ disposed: boolean }>;
						}>;
					};
					const disposedSig = new Signal(440, "frequency");
					ctx.transport.syncSignal(disposedSig);
					const entryNodes =
						internals._syncedSignals[
							internals._syncedSignals.length - 1
						].nodes;
					disposedSig.dispose();
					expect(() => {
						ctx.transport.unsyncSignal(disposedSig);
					}).to.not.throw();
					for (const node of entryNodes) {
						expect(node.disposed).to.equal(true);
					}
					expect(
						internals._syncedSignals.some(
							(entry) => entry.signal === disposedSig
						)
					).to.equal(false);
				},
				0.2,
				1
			);
			const dupSamples = doubleSyncBuffer.toArray()[0];
			for (let i = 0; i < dupSamples.length; i++) {
				expect(dupSamples[i]).to.be.closeTo(330, 1e-3);
			}
		});
	});
});
