import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { atTime, Offline } from "../../../test/helper/Offline.js";
import { OfflineContext } from "../context/OfflineContext.js";
import { getContext } from "../Global.js";
import { Frequency, FrequencyClass } from "./Frequency.js";
import { Ticks, TicksClass } from "./Ticks.js";
import { Time, TimeClass } from "./Time.js";
import { TransportTime, TransportTimeClass } from "./TransportTime.js";

describe("TicksClass", () => {
	BasicTests(Ticks);

	context("Constructor", () => {
		it("can be made with or without 'new'", () => {
			const t0 = Ticks();
			expect(t0).to.be.instanceOf(TicksClass);
			t0.dispose();
			const t1 = new TicksClass(getContext());
			expect(t1).to.be.instanceOf(TicksClass);
			t1.dispose();
		});

		it("can pass in a number in the constructor", () => {
			return Offline(({ transport }) => {
				const time = Ticks(1);
				expect(time).to.be.instanceOf(TicksClass);
				expect(time.valueOf()).to.equal(1);
				time.dispose();
			});
		});

		it("can pass in a string in the constructor", () => {
			return Offline(({ transport }) => {
				const time = Ticks("1");
				expect(time).to.be.instanceOf(TicksClass);
				expect(time.valueOf()).to.equal(1);
				time.dispose();
			});
		});

		it("can pass in a value and a type", () => {
			return Offline(({ transport }) => {
				expect(Ticks(4, "m").valueOf()).to.equal(transport.PPQ * 16);
			});
		});

		it("with no arguments evaluates to 0 when the transport is stopped", () => {
			return Offline(() => {
				expect(Ticks().valueOf()).to.equal(0);
			});
		});

		it("with no arguments evaluates to the current ticks when the transport is started", () => {
			return Offline((context) => {
				context.transport.start();
				return atTime(0.29, () => {
					expect(new TicksClass(context).valueOf()).to.equal(
						context.transport.ticks
					);
					context.transport.stop();
				});
			}, 0.3);
		});

		it("is evaluated in equations and comparisons using valueOf", () => {
			// @ts-ignore
			expect(Ticks("1i") + 1).to.equal(2);
			// @ts-ignore
			expect(Ticks("1i") + Ticks("1i")).to.equal(2);
			expect(Ticks("1i") > Ticks(0)).to.be.true;
			expect(+Ticks("1i")).to.equal(1);
		});

		it("can convert from Time", () => {
			return Offline(({ transport }) => {
				expect(Ticks(Time(2)).valueOf()).to.equal(transport.PPQ * 4);
				expect(Ticks(Time("4n")).valueOf()).to.equal(transport.PPQ);
				expect(Ticks(Time(4, "n")).valueOf()).to.equal(transport.PPQ);
			});
		});

		it("can convert from Frequency", () => {
			return Offline(({ transport }) => {
				expect(Ticks(Frequency(2)).valueOf()).to.equal(transport.PPQ);
				expect(Ticks(Frequency("4n")).valueOf()).to.equal(
					transport.PPQ
				);
				expect(Ticks(Frequency(4, "n")).valueOf()).to.equal(
					transport.PPQ
				);
			});
		});

		it("can convert from TransportTime", () => {
			return Offline(({ transport }) => {
				expect(Ticks(TransportTime(2)).valueOf()).to.equal(
					transport.PPQ * 4
				);
				expect(Ticks(TransportTime("4n")).valueOf()).to.equal(
					transport.PPQ
				);
			});
		});

		it("can convert from Ticks", () => {
			return Offline(({ transport }) => {
				expect(Ticks(Ticks(transport.PPQ)).valueOf()).to.equal(
					transport.PPQ
				);
				expect(Ticks(Ticks("4n")).valueOf()).to.equal(transport.PPQ);
			});
		});

		it("can convert from an Object", () => {
			return Offline(({ transport }) => {
				expect(Ticks({ "4n": 2 }).valueOf()).to.equal(
					transport.PPQ * 2
				);
				expect(Ticks({ "1n": 1, "8t": 2 }).valueOf()).to.equal(
					transport.PPQ * 4 + transport.PPQ * (2 / 3)
				);
			});
		});

		it("converts samples and hertz strings into ticks", () => {
			return Offline(
				({ transport }) => {
					transport.bpm.value = 120;
					expect(Ticks("44100samples").valueOf()).to.equal(
						transport.PPQ * 2
					);
					expect(Ticks("22050samples").valueOf()).to.equal(
						transport.PPQ
					);
					expect(Ticks("1hz").valueOf()).to.equal(transport.PPQ * 2);
					expect(Ticks("2hz").valueOf()).to.equal(transport.PPQ);
					expect(Ticks("4hz").valueOf()).to.equal(transport.PPQ / 2);
				},
				0.1,
				1,
				44100
			);
		});

		it("preserves fractional tick values with explicit 'i' unit and decimal 'i' strings", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 120;
				expect(Ticks(4.8, "i").valueOf()).to.equal(4.8);
				expect(Ticks("4.8i").valueOf()).to.equal(4.8);
				expect(Time(4.8, "i").toSeconds()).to.be.closeTo(
					(4.8 / transport.PPQ) * 0.5,
					1e-12
				);
				expect(Time("4.8i").toSeconds()).to.be.closeTo(
					(4.8 / transport.PPQ) * 0.5,
					1e-12
				);
				transport.loopEnd = 0.2;
				expect(transport.loopEnd).to.be.closeTo(0.2, 1e-12);
			});
		});

		it("does not drop a tick on exact integer tick counts at repeating-decimal BPMs", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 124;
				expect(Ticks("5s").valueOf()).to.equal(1984);
				transport.bpm.value = 113;
				expect(Ticks("45s").valueOf()).to.equal(16272);
				transport.bpm.value = 140;
				expect(Ticks("3s").valueOf()).to.equal(1344);
				// non-integer tick counts still floor properly
				transport.bpm.value = 120;
				expect(Ticks("0.499999s").valueOf()).to.equal(191);
				expect(Ticks(Infinity, "s").valueOf()).to.equal(Infinity);
				expect(Ticks(-Infinity, "s").valueOf()).to.equal(-Infinity);
			});
		});
	});

	context("Quantizes values", () => {
		it("can quantize values", () => {
			return Offline(({ transport }) => {
				expect(Ticks("4t").quantize("4n").valueOf()).to.be.closeTo(
					transport.PPQ,
					0.01
				);
			});
		});

		it("can get the next subdivision when the transport is started", () => {
			return Offline((context) => {
				const transport = context.transport;
				transport.start();
				return atTime(0.59, () => {
					expect(
						new TicksClass(context, "@1m").valueOf()
					).to.be.closeTo(4 * transport.PPQ, 1);
					expect(
						new TicksClass(context, "@4n").valueOf()
					).to.be.closeTo(transport.PPQ * 2, 1);
				});
			}, 0.6);
		});

		it("computes @-quantized ticks accurately after a BPM change and returns 0 when not started", async () => {
			let atBoundary4n = -1;
			let atBoundary1m = -1;
			let midBeat4n = -1;
			let midBeat1m = -1;
			let stoppedQuant = -1;
			let pausedQuant = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 60;
					stoppedQuant = new TicksClass(context, "@4n").valueOf();
					transport.start(0);
					return [
						atTime(2.0, () => {
							transport.bpm.value = 120;
							atBoundary4n = new TicksClass(
								context,
								"@4n"
							).valueOf();
							atBoundary1m = new TicksClass(
								context,
								"@1m"
							).toTicks();
						}),
						atTime(2.125, () => {
							midBeat4n = new TicksClass(
								context,
								"@4n"
							).valueOf();
							midBeat1m = new TicksClass(
								context,
								"@1m"
							).valueOf();
							transport.pause(2.125);
							pausedQuant = new TicksClass(
								context,
								"@4n"
							).valueOf();
						}),
					];
				},
				2.5,
				1,
				16384
			);
			expect(stoppedQuant).to.equal(0);
			expect(atBoundary4n).to.equal(576);
			expect(atBoundary1m).to.equal(768);
			expect(midBeat4n).to.equal(576);
			expect(midBeat1m).to.equal(768);
			expect(pausedQuant).to.equal(0);
		});

		it("computes accurate @-quantized ticks when a future stop or pause is scheduled before the next subdivision", async () => {
			let stopTicks = -1;
			let stopToTicks = -1;
			let stopToSeconds = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 120;
					transport.start(0).stop(0.3);
					return atTime(0.125, () => {
						stopTicks = new TicksClass(context, "@4n").valueOf();
						stopToTicks = new TicksClass(context, "@4n").toTicks();
						stopToSeconds = new TicksClass(
							context,
							"@4n"
						).toSeconds();
					});
				},
				0.2,
				1,
				16384
			);
			expect(stopTicks).to.equal(192);
			expect(stopToTicks).to.equal(192);
			expect(stopToSeconds).to.be.closeTo(0.5, 1e-9);

			let pauseTicks = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 120;
					transport.start(0).pause(0.3);
					return atTime(0.125, () => {
						pauseTicks = new TicksClass(context, "@4n").valueOf();
					});
				},
				0.2,
				1,
				16384
			);
			expect(pauseTicks).to.equal(192);

			let zeroBpmStopTicks = -1;
			let zeroBpmStopSeconds = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 0;
					transport.start(0).stop(0.3);
					return atTime(0.125, () => {
						zeroBpmStopTicks = new TicksClass(
							context,
							"@4n"
						).valueOf();
						zeroBpmStopSeconds = new TicksClass(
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

			let bpmChangeStopTicks = -1;
			await Offline(
				(context) => {
					const transport = context.transport;
					transport.bpm.value = 60;
					transport.start(0).stop(2.2);
					return atTime(2.0, () => {
						transport.bpm.value = 120;
						bpmChangeStopTicks = new TicksClass(
							context,
							"@4n"
						).valueOf();
					});
				},
				2.1,
				1,
				16384
			);
			expect(bpmChangeStopTicks).to.equal(576);
		});
	});

	context("Operators", () => {
		it("can add the current time", () => {
			return Offline((context) => {
				context.transport.start();
				return atTime(0.59, () => {
					const now = context.transport.ticks;
					expect(
						new TicksClass(context, "+4i").valueOf()
					).to.be.closeTo(4 + now, 0.01);
					expect(
						new TicksClass(context, "+2n").valueOf()
					).to.be.closeTo(context.transport.PPQ * 2 + now, 0.01);
					expect(
						new TicksClass(context, "+2n").valueOf()
					).to.be.closeTo(context.transport.PPQ * 2 + now, 0.01);
					context.transport.stop();
				});
			}, 0.6);
		});
	});

	context("Conversions", () => {
		it("converts time into notation", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.timeSignature = 4;
				expect(Ticks("4n").toNotation()).to.equal("4n");
				// expect(Ticks(1.5 * transport.PPQ).toNotation()).to.equal("2n + 4n");
				expect(Ticks(0).toNotation()).to.equal("0");
				// expect(Ticks("1:2:3").toNotation()).to.equal("1m + 2n + 8n + 16n");
			});
		});

		it("converts time into samples", () => {
			return Offline(({ transport }) => {
				expect(Ticks(transport.PPQ).toSamples()).to.equal(
					0.5 * getContext().sampleRate
				);
			});
		});

		it("converts time into frequency", () => {
			return Offline(({ transport }) => {
				expect(Ticks(transport.PPQ * 4).toFrequency()).to.equal(0.5);
				expect(Ticks("2n").toFrequency()).to.equal(1);
			});
		});

		it("converts time into seconds", () => {
			return Offline(() => {
				expect(Ticks("2n").toSeconds()).to.equal(1);
			});
		});

		it("converts time into BarsBeatsSixteenths", () => {
			return Offline(({ transport }) => {
				expect(Ticks("3:1:3").toBarsBeatsSixteenths()).to.equal(
					"3:1:3"
				);
				expect(
					Ticks(4 * transport.PPQ).toBarsBeatsSixteenths()
				).to.equal("1:0:0");
				// a fractional tick just before a beat, as the transport position can be
				expect(
					Ticks(3 * transport.PPQ - 0.02).toBarsBeatsSixteenths()
				).to.equal("0:3:0");
			});
		});

		it("avoids NaN for zero ticks and infinite seconds at 0 BPM", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 0;
				expect(Ticks(0).toSeconds()).to.equal(0);
				expect(Ticks("0i").toSeconds()).to.equal(0);
				expect(Ticks(Infinity, "s").valueOf()).to.equal(Infinity);
				expect(Ticks(-Infinity, "s").valueOf()).to.equal(-Infinity);
				expect(Ticks(192).toSeconds()).to.equal(Infinity);
				expect(Ticks("1s").valueOf()).to.equal(0);
			});
		});

		it("converts cross-context TimeBase values using target context BPM and PPQ", () => {
			const ctx1 = new OfflineContext(1, 0.1, 44100);
			const ctx2 = new OfflineContext(1, 0.1, 44100);
			try {
				ctx1.transport.bpm.value = 120;
				ctx2.transport.bpm.value = 60;
				expect(
					new TicksClass(ctx2, new TimeClass(ctx1, 1)).valueOf()
				).to.equal(192);
				expect(
					new TicksClass(ctx2, new TimeClass(ctx1, 1)).toTicks()
				).to.equal(192);
				expect(
					new TicksClass(ctx2, new TimeClass(ctx1, 1)).toSeconds()
				).to.equal(1);
				expect(
					new TicksClass(
						ctx2,
						new TransportTimeClass(ctx1, 1)
					).valueOf()
				).to.equal(192);
				expect(
					new TicksClass(
						ctx2,
						new TransportTimeClass(ctx1, "4n")
					).valueOf()
				).to.equal(96);
				expect(
					new TicksClass(ctx2, new TicksClass(ctx1, 192)).valueOf()
				).to.equal(96);
				expect(
					new TicksClass(ctx2, new FrequencyClass(ctx1, 2)).valueOf()
				).to.equal(96);
				expect(
					new TicksClass(ctx2)
						.fromType(new TimeClass(ctx1, 1))
						.valueOf()
				).to.equal(192);
				expect(
					new TicksClass(ctx2)
						.fromType(new TicksClass(ctx1, 192))
						.valueOf()
				).to.equal(96);

				ctx1.transport.bpm.value = 120;
				ctx2.transport.bpm.value = 120;
				ctx2.transport.PPQ = 384;
				expect(
					new TicksClass(ctx2, new TicksClass(ctx1, 192)).valueOf()
				).to.equal(384);
				expect(
					new TicksClass(ctx2, new TimeClass(ctx1, "4n")).valueOf()
				).to.equal(384);
				expect(
					new TicksClass(ctx2)
						.fromType(new TicksClass(ctx1, 192))
						.valueOf()
				).to.equal(384);

				ctx2.transport.PPQ = 192;
				ctx1.transport.bpm.value = 120;
				ctx2.transport.bpm.value = 0;
				expect(
					new TicksClass(ctx2, new TimeClass(ctx1, 1)).valueOf()
				).to.equal(0);
				expect(
					new TicksClass(ctx2, new TicksClass(ctx1, 192)).valueOf()
				).to.equal(0);
				expect(
					new TicksClass(ctx2)
						.fromType(new TimeClass(ctx1, 1))
						.valueOf()
				).to.equal(0);

				ctx1.transport.bpm.value = 0;
				ctx2.transport.bpm.value = 120;
				expect(
					new TicksClass(ctx2, new TimeClass(ctx1, 1)).valueOf()
				).to.equal(384);
				expect(
					new TicksClass(
						ctx2,
						new TransportTimeClass(ctx1, 1)
					).valueOf()
				).to.equal(384);
				expect(
					new TicksClass(ctx2, new TicksClass(ctx1, 192)).valueOf()
				).to.equal(Infinity);
				expect(
					new TicksClass(ctx2, new TicksClass(ctx1, 0)).valueOf()
				).to.equal(0);

				expect(
					new TicksClass(ctx1, new TicksClass(ctx1, 192)).valueOf()
				).to.equal(192);
				expect(
					new TicksClass(ctx1, new TimeClass(ctx1, "4n")).valueOf()
				).to.equal(192);
				expect(
					new TicksClass(ctx1)
						.fromType(new TicksClass(ctx1, 192))
						.valueOf()
				).to.equal(192);

				ctx1.transport.bpm.value = 120;
				expect(
					new TicksClass(ctx1, new TicksClass(ctx1, 4.8)).valueOf()
				).to.equal(4.8);
				expect(
					new TicksClass(ctx1, new TimeClass(ctx1, "4.8i")).valueOf()
				).to.equal(4.8);
			} finally {
				ctx1.dispose();
				ctx2.dispose();
			}
		});
	});
});
