import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { atTime, Offline } from "../../../test/helper/Offline.js";
import { OfflineContext } from "../context/OfflineContext.js";
import { getContext } from "../Global.js";
import { Frequency, FrequencyClass } from "./Frequency.js";
import { Ticks, TicksClass } from "./Ticks.js";
import { Time, TimeClass } from "./Time.js";
import { TransportTime, TransportTimeClass } from "./TransportTime.js";

describe("TransportTimeClass", () => {
	BasicTests(TransportTime);

	context("Constructor", () => {
		it("can be made with or without 'new'", () => {
			const t0 = TransportTime();
			expect(t0).to.be.instanceOf(TransportTimeClass);
			t0.dispose();
			const t1 = new TransportTimeClass(getContext());
			expect(t1).to.be.instanceOf(TransportTimeClass);
			t1.dispose();
		});

		it("can pass in a number in the constructor", () => {
			return Offline(() => {
				const time = TransportTime(1);
				expect(time).to.be.instanceOf(TransportTimeClass);
				expect(time.valueOf()).to.equal(1);
				time.dispose();
			});
		});

		it("can pass in a string in the constructor", () => {
			return Offline((context) => {
				const time = TransportTime("1");
				expect(time).to.be.instanceOf(TransportTimeClass);
				expect(time.valueOf()).to.equal(1);
				time.dispose();
			});
		});

		it("can pass in a value and a type", () => {
			return Offline((context) => {
				expect(TransportTime(4, "m").valueOf()).to.equal(8);
			});
		});

		it("with no arguments evaluates to 0 when the transport is stopped", () => {
			return Offline(() => {
				expect(TransportTime().valueOf()).to.equal(0);
			});
		});

		it("with no arguments evaluates to the current ticks when the transport is started", () => {
			return Offline((context) => {
				const transport = context.transport;
				transport.start();
				return atTime(0.29, () => {
					expect(new TransportTimeClass(context).valueOf()).to.equal(
						transport.seconds
					);
					transport.stop();
				});
			}, 0.3);
		});

		it("is evaluated in equations and comparisons using valueOf", () => {
			// @ts-ignore
			expect(TransportTime("1") + 1).to.equal(2);
			// @ts-ignore
			expect(TransportTime("1") + TransportTime("1")).to.equal(2);
			expect(TransportTime("1") > TransportTime(0)).to.be.true;
			expect(+TransportTime("1")).to.equal(1);
		});

		it("can convert from Time", () => {
			expect(TransportTime(Time(2)).valueOf()).to.equal(2);
			expect(TransportTime(Time("4n")).valueOf()).to.equal(0.5);
		});

		it("can convert from Frequency", () => {
			expect(TransportTime(Frequency(2)).valueOf()).to.equal(0.5);
			expect(TransportTime(Frequency("4n")).valueOf()).to.equal(0.5);
		});

		it("can convert from TransportTime", () => {
			expect(TransportTime(TransportTime(2)).valueOf()).to.equal(2);
			expect(TransportTime(TransportTime("4n")).valueOf()).to.equal(0.5);
		});

		it("can convert from Ticks", () => {
			return Offline((context) => {
				const transport = context.transport;
				expect(TransportTime(Ticks(transport.PPQ)).valueOf()).to.equal(
					0.5
				);
				expect(TransportTime(Ticks("4n")).valueOf()).to.equal(0.5);
			});
		});

		it("can convert from an Object", () => {
			return Offline(() => {
				expect(TransportTime({ "4n": 2 }).valueOf()).to.equal(1);
				expect(
					TransportTime({ "1n": 1, "8t": 2 }).valueOf()
				).to.be.closeTo(2.333, 0.01);
			});
		});
	});

	context("Quantizes values", () => {
		it("can quantize values", () => {
			return Offline((context) => {
				expect(
					TransportTime("4t").quantize("4n").valueOf()
				).to.be.closeTo(0.5, 0.01);
			});
		});

		it("can get the next subdivision when the transport is started", () => {
			return Offline((context) => {
				const transport = context.transport;
				transport.start();
				return atTime(0.59, () => {
					expect(
						new TransportTimeClass(context, "@1m").valueOf()
					).to.be.closeTo(2, 0.01);
					expect(
						new TransportTimeClass(context, "@4n").valueOf()
					).to.be.closeTo(1, 0.01);
				});
			}, 0.6);
		});

		it("returns transport time (not AudioContext time)", () => {
			// Address #401
			return Offline((context) => {
				const transport = context.transport;
				transport.start(0.1);
				return atTime(0.69, () => {
					expect(
						new TransportTimeClass(context, "@4n").valueOf()
					).to.be.closeTo(1.0, 0.01);
					expect(
						new TransportTimeClass(context, "@1m").valueOf()
					).to.be.closeTo(2.0, 0.01);
				});
			}, 0.7);
		});

		it("computes accurate @-quantized ticks and seconds when a future stop or pause is scheduled before the next subdivision", async () => {
			let stopTicks = -1;
			let stopSeconds = -1;
			const scheduledAfterStopTimes: number[] = [];
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 120;
					transport.start(0).stop(0.3).start(0.5);
					return atTime(0.125, () => {
						stopTicks = new TransportTimeClass(
							context,
							"@4n"
						).toTicks();
						stopSeconds = new TransportTimeClass(
							context,
							"@4n"
						).toSeconds();
						transport.schedule((time) => {
							scheduledAfterStopTimes.push(time);
						}, "@4n");
					});
				},
				1.1,
				1,
				16384
			);
			expect(stopTicks).to.equal(192);
			expect(stopSeconds).to.be.closeTo(0.5, 1e-9);
			expect(scheduledAfterStopTimes).to.have.lengthOf(1);
			expect(scheduledAfterStopTimes[0]).to.be.closeTo(1.0, 1e-6);

			let pauseTicks = -1;
			let pauseSeconds = -1;
			const scheduledAfterPauseTimes: number[] = [];
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 120;
					transport.start(0).pause(0.3).start(0.5);
					return atTime(0.125, () => {
						pauseTicks = new TransportTimeClass(
							context,
							"@4n"
						).toTicks();
						pauseSeconds = new TransportTimeClass(
							context,
							"@4n"
						).toSeconds();
						transport.schedule((time) => {
							scheduledAfterPauseTimes.push(time);
						}, "@4n");
					});
				},
				0.8,
				1,
				16384
			);
			expect(pauseTicks).to.equal(192);
			expect(pauseSeconds).to.be.closeTo(0.5, 1e-9);
			expect(scheduledAfterPauseTimes).to.have.lengthOf(1);
			expect(scheduledAfterPauseTimes[0]).to.be.closeTo(0.7, 1e-6);

			let zeroBpmStopTicks = -1;
			let zeroBpmStopSeconds = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 0;
					transport.start(0).stop(0.3);
					return atTime(0.125, () => {
						zeroBpmStopTicks = new TransportTimeClass(
							context,
							"@4n"
						).toTicks();
						zeroBpmStopSeconds = new TransportTimeClass(
							context,
							"@4n"
						).toSeconds();
					});
				},
				0.2,
				1,
				16384
			);
			expect(zeroBpmStopTicks).to.equal(192);
			expect(zeroBpmStopSeconds).to.equal(Infinity);

			let zeroBpmPauseTicks = -1;
			let zeroBpmPauseSeconds = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 0;
					transport.start(0).pause(0.3);
					return atTime(0.125, () => {
						zeroBpmPauseTicks = new TransportTimeClass(
							context,
							"@4n"
						).toTicks();
						zeroBpmPauseSeconds = new TransportTimeClass(
							context,
							"@4n"
						).toSeconds();
					});
				},
				0.2,
				1,
				16384
			);
			expect(zeroBpmPauseTicks).to.equal(192);
			expect(zeroBpmPauseSeconds).to.equal(Infinity);

			let resumedStopTicks = -1;
			let resumedStopSeconds = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 120;
					transport.start(0).pause(0.5).start(1.5).stop(1.8);
					return atTime(1.625, () => {
						resumedStopTicks = new TransportTimeClass(
							context,
							"@4n"
						).toTicks();
						resumedStopSeconds = new TransportTimeClass(
							context,
							"@4n"
						).toSeconds();
					});
				},
				1.7,
				1,
				16384
			);
			expect(resumedStopTicks).to.equal(384);
			expect(resumedStopSeconds).to.be.closeTo(1.0, 1e-9);

			let bpmChangeStopTicks = -1;
			let bpmChangeStopSeconds = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 60;
					transport.start(0).stop(2.2);
					return atTime(2.0, () => {
						transport.bpm.value = 120;
						bpmChangeStopTicks = new TransportTimeClass(
							context,
							"@4n"
						).toTicks();
						bpmChangeStopSeconds = new TransportTimeClass(
							context,
							"@4n"
						).toSeconds();
					});
				},
				2.1,
				1,
				16384
			);
			expect(bpmChangeStopTicks).to.equal(576);
			expect(bpmChangeStopSeconds).to.be.closeTo(2.5, 1e-9);
		});
	});

	context("Operators", () => {
		it("can add the current time", () => {
			return Offline((context) => {
				const transport = context.transport;
				transport.start();
				return atTime(0.59, () => {
					const now = transport.seconds;
					const quarterNote = 60 / transport.bpm.value;
					expect(
						new TransportTimeClass(context, "+4i").valueOf()
					).to.be.closeTo(4 / transport.PPQ + now, 0.1);
					expect(
						new TransportTimeClass(context, "+2n").valueOf()
					).to.be.closeTo(quarterNote * 2 + now, 0.1);
					transport.stop();
				});
			}, 0.6);
		});
	});

	context("Conversions", () => {
		it("converts time into notation", () => {
			return Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.timeSignature = 4;
				expect(TransportTime("4n").toNotation()).to.equal("4n");
				expect(TransportTime(1.5).toNotation()).to.equal("2n.");
				expect(TransportTime(0).toNotation()).to.equal("0");
				expect(TransportTime("1:0:0").toNotation()).to.equal("1m");
			});
		});

		it("converts time into samples", () => {
			return Offline((context) => {
				expect(TransportTime(2).toSamples()).to.equal(
					2 * context.sampleRate
				);
			});
		});

		it("converts time into frequency", () => {
			return Offline(() => {
				expect(TransportTime(2).toFrequency()).to.equal(0.5);
			});
		});

		it("converts time into seconds", () => {
			return Offline(() => {
				expect(TransportTime("2n").toSeconds()).to.equal(1);
			});
		});

		it("converts time into BarsBeatsSixteenths", () => {
			return Offline(() => {
				expect(TransportTime("3:1:3").toBarsBeatsSixteenths()).to.equal(
					"3:1:3"
				);
				expect(TransportTime(2).toBarsBeatsSixteenths()).to.equal(
					"1:0:0"
				);
			});
		});

		it("computes accurate ticks for +relative and @quantized expressions after a BPM change", async () => {
			let plusZeroTicks = -1;
			let plusQuarterTicks = -1;
			let plusQuarterAfterSecondsTicks = -1;
			let plusQuarterSeconds = -1;
			let wrappedPlusQuarterTicks = -1;
			let quantQuarterTicks = -1;
			let quantQuarterAfterSecondsTicks = -1;
			let quantQuarterSeconds = -1;
			let quantMeasureTicks = -1;
			let wrappedQuantQuarterTicks = -1;
			let midBeatPlusZeroTicks = -1;
			let midBeatPlusQuarterTicks = -1;
			let midBeatQuantQuarterTicks = -1;
			let stoppedQuantTicks = -1;
			let stoppedQuantSeconds = -1;
			let pausedPlusQuarterTicks = -1;
			let pausedQuantTicks = -1;
			let scheduledPlusTime = -1;
			let scheduledQuantTime = -1;

			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 60;
					stoppedQuantTicks = new TransportTimeClass(
						context,
						"@4n"
					).toTicks();
					stoppedQuantSeconds = new TransportTimeClass(
						context,
						"@4n"
					).valueOf();
					transport.start(0);
					return [
						atTime(2.0, () => {
							transport.bpm.value = 120;
							plusZeroTicks = new TransportTimeClass(
								context,
								"+0"
							).toTicks();
							plusQuarterTicks = new TransportTimeClass(
								context,
								"+4n"
							).toTicks();
							const plusQuarter = new TransportTimeClass(
								context,
								"+4n"
							);
							plusQuarterSeconds = plusQuarter.toSeconds();
							plusQuarterAfterSecondsTicks =
								plusQuarter.toTicks();
							wrappedPlusQuarterTicks = new TransportTimeClass(
								context,
								new TransportTimeClass(context, "+4n")
							).toTicks();

							quantQuarterTicks = new TransportTimeClass(
								context,
								"@4n"
							).toTicks();
							const quantQuarter = new TransportTimeClass(
								context,
								"@4n"
							);
							quantQuarterSeconds = quantQuarter.toSeconds();
							quantQuarterAfterSecondsTicks =
								quantQuarter.toTicks();
							quantMeasureTicks = new TransportTimeClass(
								context,
								"@1m"
							).toTicks();
							wrappedQuantQuarterTicks = new TransportTimeClass(
								context,
								new TransportTimeClass(context, "@4n")
							).toTicks();

							transport.schedule((time) => {
								scheduledPlusTime = time;
							}, "+4n");
							transport.schedule((time) => {
								scheduledQuantTime = time;
							}, "@4n");
						}),
						atTime(2.125, () => {
							midBeatPlusZeroTicks = new TransportTimeClass(
								context,
								"+0"
							).toTicks();
							midBeatPlusQuarterTicks = new TransportTimeClass(
								context,
								"+4n"
							).toTicks();
							midBeatQuantQuarterTicks = new TransportTimeClass(
								context,
								"@4n"
							).toTicks();
						}),
						atTime(2.625, () => {
							transport.pause(2.625);
							pausedPlusQuarterTicks = new TransportTimeClass(
								context,
								"+4n"
							).toTicks();
							pausedQuantTicks = new TransportTimeClass(
								context,
								"@4n"
							).toTicks();
						}),
					];
				},
				2.8,
				1,
				16384
			);

			expect(stoppedQuantTicks).to.equal(0);
			expect(stoppedQuantSeconds).to.equal(0);
			expect(plusZeroTicks).to.equal(384);
			expect(plusQuarterTicks).to.equal(576);
			expect(plusQuarterSeconds).to.be.closeTo(2.5, 1e-9);
			expect(plusQuarterAfterSecondsTicks).to.equal(576);
			expect(wrappedPlusQuarterTicks).to.equal(576);
			expect(quantQuarterTicks).to.equal(576);
			expect(quantQuarterSeconds).to.be.closeTo(2.5, 1e-9);
			expect(quantQuarterAfterSecondsTicks).to.equal(576);
			expect(quantMeasureTicks).to.equal(768);
			expect(wrappedQuantQuarterTicks).to.equal(576);
			expect(scheduledPlusTime).to.be.closeTo(2.5, 1e-6);
			expect(scheduledQuantTime).to.be.closeTo(2.5, 1e-6);
			expect(midBeatPlusZeroTicks).to.equal(432);
			expect(midBeatPlusQuarterTicks).to.equal(624);
			expect(midBeatQuantQuarterTicks).to.equal(576);
			expect(pausedPlusQuarterTicks).to.equal(624 + 192);
			expect(pausedQuantTicks).to.equal(0);
		});

		it("snaps @-quantized ticks to exact integer boundaries past 65536 ticks at repeating-decimal BPMs", async () => {
			for (const { bpm, queryTime, expectedTicks } of [
				{
					bpm: 191 * 1024,
					queryTime: 0.125,
					expectedTicks: 78336,
				},
				{
					bpm: 113 * 1024,
					queryTime: 0.25,
					expectedTicks: 92736,
				},
			]) {
				let rawTicks = -1;
				let quantTicks = -1;
				let fired = false;
				await Offline(
					(context) => {
						const transport = context.transport;
						transport.bpm.value = bpm;
						const ticksPerSecond = 1 / (60 / bpm / transport.PPQ);
						const startTicks = queryTime * ticksPerSecond;
						transport
							.start(queryTime, `${startTicks}i`)
							.stop(queryTime + 0.005);
						return atTime(queryTime, () => {
							const nextSubdivisionTime =
								transport.nextSubdivision(
									new TimeClass(context, "4n").valueOf()
								);
							rawTicks =
								transport.getTicksAtTime(nextSubdivisionTime);
							quantTicks = new TransportTimeClass(
								context,
								"@4n"
							).toTicks();
							transport.schedule(() => {
								fired = true;
							}, "@4n");
						});
					},
					queryTime + 0.01,
					1,
					16384
				);
				expect(Math.abs(rawTicks - expectedTicks)).to.be.greaterThan(
					1e-11
				);
				expect(quantTicks).to.equal(expectedTicks);
				expect(fired).to.be.true;
			}
		});

		it("does not mutate wrapped TransportTime instances on valueOf/toSeconds while fromType still snapshots", async () => {
			let wrappedPlusSeconds = -1;
			let wrappedPlusTicks = -1;
			let wrappedPlusLaterSeconds = -1;
			let wrappedPlusLaterTicks = -1;
			let wrappedQuantSeconds = -1;
			let wrappedQuantTicks = -1;
			let snapshottedSeconds = -1;
			let snapshottedLaterSeconds = -1;

			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 60;
					transport.start(0);
					let wrappedPlus: TransportTimeClass | undefined;
					let snapshotted: TransportTimeClass | undefined;
					return [
						atTime(2.0, () => {
							transport.bpm.value = 120;
							wrappedPlus = new TransportTimeClass(
								context,
								new TransportTimeClass(context, "+4n")
							);
							wrappedPlusSeconds = wrappedPlus.toSeconds();
							wrappedPlusTicks = wrappedPlus.toTicks();

							const wrappedQuant = new TransportTimeClass(
								context,
								new TransportTimeClass(context, "@4n")
							);
							wrappedQuantSeconds = wrappedQuant.toSeconds();
							wrappedQuantTicks = wrappedQuant.toTicks();

							snapshotted = new TransportTimeClass(
								context
							).fromType(new TransportTimeClass(context, "+4n"));
							snapshottedSeconds = snapshotted.toSeconds();
						}),
						atTime(2.125, () => {
							wrappedPlusLaterSeconds = wrappedPlus
								? wrappedPlus.toSeconds()
								: -1;
							wrappedPlusLaterTicks = wrappedPlus
								? wrappedPlus.toTicks()
								: -1;
							snapshottedLaterSeconds = snapshotted
								? snapshotted.toSeconds()
								: -1;
						}),
					];
				},
				2.2,
				1,
				16384
			);

			expect(wrappedPlusSeconds).to.be.closeTo(2.5, 1e-9);
			expect(wrappedPlusTicks).to.equal(576);
			expect(wrappedPlusLaterSeconds).to.be.closeTo(2.625, 1e-9);
			expect(wrappedPlusLaterTicks).to.equal(624);
			expect(wrappedQuantSeconds).to.be.closeTo(2.5, 1e-9);
			expect(wrappedQuantTicks).to.equal(576);
			expect(snapshottedSeconds).to.be.closeTo(2.5, 1e-9);
			expect(snapshottedLaterSeconds).to.be.closeTo(2.5, 1e-9);
		});

		it("snaps exact-tick ULP overshoot in current/relative toTicks while still ceiling mid-tick offsets", async () => {
			let noArgTicks = -1;
			let plusZeroTicks = -1;
			let plusQuarterTicks = -1;
			let rawMidTicks = -1;
			let midNoArgTicks = -1;
			let midPlusZeroTicks = -1;
			let midPlusQuarterTicks = -1;

			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 92;
					transport.start(0);
					return [
						atTime(1.25, () => {
							noArgTicks = new TransportTimeClass(
								context
							).toTicks();
							plusZeroTicks = new TransportTimeClass(
								context,
								"+0"
							).toTicks();
							plusQuarterTicks = new TransportTimeClass(
								context,
								"+4n"
							).toTicks();
						}),
						atTime(1.25 + 1 / 128, () => {
							rawMidTicks = transport.getTicksAtTime(
								transport.now()
							);
							midNoArgTicks = new TransportTimeClass(
								context
							).toTicks();
							midPlusZeroTicks = new TransportTimeClass(
								context,
								"+0"
							).toTicks();
							midPlusQuarterTicks = new TransportTimeClass(
								context,
								"+4n"
							).toTicks();
						}),
					];
				},
				1.3,
				1,
				16384
			);

			expect(noArgTicks).to.equal(368);
			expect(plusZeroTicks).to.equal(368);
			expect(plusQuarterTicks).to.equal(560);
			expect(rawMidTicks).to.be.closeTo(370.3, 1e-9);
			expect(midNoArgTicks).to.equal(371);
			expect(midPlusZeroTicks).to.equal(371);
			expect(midPlusQuarterTicks).to.equal(563);
		});

		it("converts wrapped cross-context TransportTimeClass and TicksClass values using target context BPM and PPQ", () => {
			const ctx1 = new OfflineContext(1, 0.1, 44100);
			const ctx2 = new OfflineContext(1, 0.1, 44100);
			try {
				ctx1.transport.bpm.value = 120;
				ctx2.transport.bpm.value = 60;
				expect(
					new TransportTimeClass(
						ctx2,
						new TransportTimeClass(ctx1, 1)
					).toTicks()
				).to.equal(192);
				expect(
					new TransportTimeClass(
						ctx2,
						new TransportTimeClass(ctx1, "4n")
					).toTicks()
				).to.equal(96);
				expect(
					new TransportTimeClass(
						ctx2,
						new TicksClass(ctx1, 192)
					).toTicks()
				).to.equal(96);

				ctx1.transport.bpm.value = 0;
				ctx2.transport.bpm.value = 120;
				expect(
					new TransportTimeClass(
						ctx2,
						new TransportTimeClass(ctx1, 1)
					).toTicks()
				).to.equal(384);
				expect(
					new TransportTimeClass(
						ctx1,
						new TicksClass(ctx1, 192)
					).toTicks()
				).to.equal(192);

				ctx1.transport.bpm.value = 120;
				ctx2.transport.bpm.value = 0;
				expect(
					new TransportTimeClass(
						ctx2,
						new TransportTimeClass(ctx1, 1)
					).toTicks()
				).to.equal(0);

				ctx1.transport.bpm.value = 120;
				ctx2.transport.bpm.value = 120;
				ctx2.transport.PPQ = 384;
				expect(
					new TransportTimeClass(
						ctx2,
						new TransportTimeClass(ctx1, "4n")
					).toTicks()
				).to.equal(384);
				expect(
					new TransportTimeClass(
						ctx2,
						new TicksClass(ctx1, 192)
					).toTicks()
				).to.equal(384);
			} finally {
				ctx1.dispose();
				ctx2.dispose();
			}
		});

		it("computes accurate ticks for TimeObject expressions across BPM changes, 0 BPM, and wrapped types", async () => {
			let plusObjTicks = -1;
			let quantObjTicks = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 60;
					transport.start(0);
					return atTime(2.0, () => {
						transport.bpm.value = 120;
						plusObjTicks = new TransportTimeClass(context, {
							"+4n": 1,
							"8n": 1,
						} as Record<string, number>).toTicks();
						quantObjTicks = new TransportTimeClass(context, {
							"@4n": 1,
							"8n": 1,
						} as Record<string, number>).toTicks();
					});
				},
				2.2,
				1,
				16384
			);
			expect(plusObjTicks).to.equal(672);
			expect(quantObjTicks).to.equal(672);

			await Offline((context) => {
				const transport = context.transport;
				transport.PPQ = 100;
				expect(
					new TransportTimeClass(context, { "4t": 3 }).toTicks()
				).to.equal(200);

				transport.PPQ = 192;
				transport.bpm.value = 0;
				expect(
					new TransportTimeClass(context, {
						"4n": 0,
						"8n": 1,
					}).toTicks()
				).to.equal(96);
				expect(
					new TransportTimeClass(context, {
						"0hz": 0,
						"4n": 1,
					} as Record<string, number>).toTicks()
				).to.equal(192);
				expect(
					new TransportTimeClass(
						context,
						new FrequencyClass(context, "4n")
					).toTicks()
				).to.equal(192);
				expect(
					new TransportTimeClass(
						context,
						new FrequencyClass(context, { "4n": 2 })
					).toTicks()
				).to.equal(384);

				transport.start(0);
				expect(
					new TransportTimeClass(context, "@4n").toTicks()
				).to.equal(192);
				expect(new TicksClass(context, "@4n").valueOf()).to.equal(192);
			}, 0.05);

			let resumedTimeSec = -1;
			let resumedTicks = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.setValueAtTime(0, 0);
					transport.bpm.setValueAtTime(120, 0.5);
					transport.start(0);
					return atTime(0.25, () => {
						resumedTimeSec = new TimeClass(
							context,
							"@4n"
						).toSeconds();
						resumedTicks = new TransportTimeClass(
							context,
							"@4n"
						).toTicks();
					});
				},
				0.3,
				1,
				16384
			);
			expect(resumedTimeSec).to.be.closeTo(1.0, 1e-6);
			expect(resumedTicks).to.equal(192);
		});

		it("converts Transport-relative expressions to BarsBeatsSixteenths across BPM step changes and ramps", async () => {
			let stepTransportPosition = "";
			let stepNoArg = "";
			let stepPlusZero = "";
			let stepPlusQuarter = "";
			let stepPlusHalfSecond = "";
			let stepQuantQuarter = "";
			let stepQuantMeasure = "";
			let stepObjPlus = "";
			let stepObjQuant = "";
			let stepWrappedPlus = "";
			let stepLiteral = "";
			let stepTicksUnit = "";

			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.setValueAtTime(120, 0);
					transport.bpm.setValueAtTime(60, 2);
					transport.start(0);
					return atTime(4.0, () => {
						stepTransportPosition = String(transport.position);
						stepNoArg = new TransportTimeClass(
							context
						).toBarsBeatsSixteenths();
						stepPlusZero = new TransportTimeClass(
							context,
							"+0"
						).toBarsBeatsSixteenths();
						stepPlusQuarter = new TransportTimeClass(
							context,
							"+4n"
						).toBarsBeatsSixteenths();
						stepPlusHalfSecond = new TransportTimeClass(
							context,
							"+0.5"
						).toBarsBeatsSixteenths();
						stepQuantQuarter = new TransportTimeClass(
							context,
							"@4n"
						).toBarsBeatsSixteenths();
						stepQuantMeasure = new TransportTimeClass(
							context,
							"@1m"
						).toBarsBeatsSixteenths();
						stepObjPlus = new TransportTimeClass(context, {
							"+4n": 1,
							"8n": 1,
						} as Record<string, number>).toBarsBeatsSixteenths();
						stepObjQuant = new TransportTimeClass(context, {
							"@4n": 1,
							"8n": 1,
						} as Record<string, number>).toBarsBeatsSixteenths();
						stepWrappedPlus = new TransportTimeClass(
							context,
							new TransportTimeClass(context, "+4n")
						).toBarsBeatsSixteenths();
						stepLiteral = new TransportTimeClass(
							context,
							"1:2:0"
						).toBarsBeatsSixteenths();
						stepTicksUnit = new TransportTimeClass(
							context,
							1152,
							"i"
						).toBarsBeatsSixteenths();
					});
				},
				4.1,
				1,
				16384
			);

			expect(stepTransportPosition).to.equal("1:2:0");
			expect(stepNoArg).to.equal(stepTransportPosition);
			expect(stepPlusZero).to.equal("1:2:0");
			expect(stepPlusQuarter).to.equal("1:3:0");
			expect(stepPlusHalfSecond).to.equal("1:2:2");
			expect(stepQuantQuarter).to.equal("1:3:0");
			expect(stepQuantMeasure).to.equal("2:0:0");
			expect(stepObjPlus).to.equal("1:3:2");
			expect(stepObjQuant).to.equal("1:3:2");
			expect(stepWrappedPlus).to.equal("1:3:0");
			expect(stepLiteral).to.equal("1:2:0");
			expect(stepTicksUnit).to.equal("1:2:0");

			let rampStartQuantQuarter = "";
			let rampMidQuantQuarter = "";
			let rampEndTransportPosition = "";
			let rampEndNoArg = "";
			let rampEndPlusQuarter = "";
			let rampEndQuantMeasure = "";

			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.setValueAtTime(120, 0);
					transport.bpm.linearRampToValueAtTime(60, 2);
					transport.start(0);
					rampStartQuantQuarter = new TransportTimeClass(
						context,
						"@4n"
					).toBarsBeatsSixteenths();
					return [
						atTime(0.25, () => {
							rampMidQuantQuarter = new TransportTimeClass(
								context,
								"@4n"
							).toBarsBeatsSixteenths();
						}),
						atTime(2.0, () => {
							rampEndTransportPosition = String(
								transport.position
							);
							rampEndNoArg = new TransportTimeClass(
								context
							).toBarsBeatsSixteenths();
							rampEndPlusQuarter = new TransportTimeClass(
								context,
								"+4n"
							).toBarsBeatsSixteenths();
							rampEndQuantMeasure = new TransportTimeClass(
								context,
								"@1m"
							).toBarsBeatsSixteenths();
						}),
					];
				},
				2.1,
				1,
				16384
			);

			expect(rampStartQuantQuarter).to.equal("0:1:0");
			expect(rampMidQuantQuarter).to.equal("0:1:0");
			expect(rampEndTransportPosition).to.equal("0:3:0");
			expect(rampEndNoArg).to.equal(rampEndTransportPosition);
			expect(rampEndPlusQuarter).to.equal("1:0:0");
			expect(rampEndQuantMeasure).to.equal("1:0:0");

			let pausedResumedTransportPosition = "";
			let pausedResumedNoArg = "";
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.setValueAtTime(120, 0);
					transport.bpm.setValueAtTime(60, 2);
					transport.start(0).pause(1).start(2);
					return atTime(3.0, () => {
						pausedResumedTransportPosition = String(
							transport.position
						);
						pausedResumedNoArg = new TransportTimeClass(
							context
						).toBarsBeatsSixteenths();
					});
				},
				3.1,
				1,
				16384
			);

			expect(pausedResumedTransportPosition).to.equal("0:3:0");
			expect(pausedResumedNoArg).to.equal(pausedResumedTransportPosition);
		});

		it("converts BarsBeatsSixteenths accurately at 0 BPM, non-4/4 time signatures, custom PPQ, and negative or cross-context values", async () => {
			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 0;
				transport.ticks = 384;
				expect(
					new TransportTimeClass(
						context,
						"1:2:0"
					).toBarsBeatsSixteenths()
				).to.equal("1:2:0");
				expect(
					new TransportTimeClass(
						context,
						"4n"
					).toBarsBeatsSixteenths()
				).to.equal("0:1:0");
				expect(
					new TransportTimeClass(
						context,
						192,
						"i"
					).toBarsBeatsSixteenths()
				).to.equal("0:1:0");
				expect(
					new TransportTimeClass(context, 0).toBarsBeatsSixteenths()
				).to.equal("0:0:0");
				expect(
					new TransportTimeClass(context).toBarsBeatsSixteenths()
				).to.equal("0:2:0");
				expect(
					new TransportTimeClass(
						context,
						"+4n"
					).toBarsBeatsSixteenths()
				).to.equal("0:3:0");
				expect(
					new TransportTimeClass(context, {
						"+4n": 1,
						"8n": 1,
					} as Record<string, number>).toBarsBeatsSixteenths()
				).to.equal("0:3:2");
				transport.start(0);
				expect(
					new TransportTimeClass(
						context,
						"@4n"
					).toBarsBeatsSixteenths()
				).to.equal("0:3:0");
			}, 0.05);

			let waltzPosition = "";
			let waltzNoArg = "";
			let waltzQuantMeasure = "";
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.timeSignature = 3;
					transport.PPQ = 96;
					transport.bpm.setValueAtTime(120, 0);
					transport.bpm.setValueAtTime(60, 2);
					transport.start(0);
					return atTime(4.0, () => {
						waltzPosition = String(transport.position);
						waltzNoArg = new TransportTimeClass(
							context
						).toBarsBeatsSixteenths();
						waltzQuantMeasure = new TransportTimeClass(
							context,
							"@1m"
						).toBarsBeatsSixteenths();
					});
				},
				4.1,
				1,
				16384
			);
			expect(waltzPosition).to.equal("2:0:0");
			expect(waltzNoArg).to.equal(waltzPosition);
			expect(waltzQuantMeasure).to.equal("3:0:0");

			await Offline((context) => {
				const transport = context.transport;
				transport.bpm.value = 120;
				transport.timeSignature = [6, 8];
				expect(
					new TransportTimeClass(
						context,
						"2:1:2"
					).toBarsBeatsSixteenths()
				).to.equal("2:1:2");
				expect(
					new TransportTimeClass(
						context,
						6 * transport.PPQ,
						"i"
					).toBarsBeatsSixteenths()
				).to.equal("2:0:0");

				transport.timeSignature = [7, 8];
				expect(
					new TransportTimeClass(
						context,
						"0:3:2"
					).toBarsBeatsSixteenths()
				).to.equal("1:0:0");
				expect(
					new TransportTimeClass(
						context,
						"1:1:2"
					).toBarsBeatsSixteenths()
				).to.equal("1:1:2");
			}, 0.05);

			const ctx1 = new OfflineContext(1, 0.1, 44100);
			const ctx2 = new OfflineContext(1, 0.1, 44100);
			try {
				ctx1.transport.bpm.value = 120;
				ctx2.transport.bpm.value = 60;
				ctx2.transport.timeSignature = 3;
				ctx2.transport.PPQ = 480;
				expect(
					new TransportTimeClass(ctx1, -0.5).toBarsBeatsSixteenths()
				).to.equal("-1:3:0");
				expect(
					new TransportTimeClass(ctx1, {
						"4n": -1,
					}).toBarsBeatsSixteenths()
				).to.equal("-1:3:0");
				expect(
					new TransportTimeClass(
						ctx2,
						"1:2:0"
					).toBarsBeatsSixteenths()
				).to.equal("1:2:0");
				expect(
					new TransportTimeClass(
						ctx2,
						480 * 3,
						"i"
					).toBarsBeatsSixteenths()
				).to.equal("1:0:0");
				expect(
					new TransportTimeClass(
						ctx2,
						new TransportTimeClass(ctx1, "4n")
					).toBarsBeatsSixteenths()
				).to.equal("0:0:2");
			} finally {
				ctx1.dispose();
				ctx2.dispose();
			}
		});
	});
});
