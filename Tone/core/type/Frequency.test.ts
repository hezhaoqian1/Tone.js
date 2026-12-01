import { expect } from "chai";
import { Midi as TonalMidi, Note } from "tonal";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { getContext } from "../Global.js";
import { Frequency, FrequencyClass } from "./Frequency.js";
import { Midi } from "./Midi.js";
import { Ticks } from "./Ticks.js";
import { Time } from "./Time.js";
import { TransportTime } from "./TransportTime.js";

describe("FrequencyClass", () => {
	BasicTests(Frequency);

	context("Constructor", () => {
		it("can be made with or without 'new'", () => {
			const f0 = Frequency();
			expect(f0).to.be.instanceOf(FrequencyClass);
			f0.dispose();
			const f1 = new FrequencyClass(getContext());
			expect(f1).to.be.instanceOf(FrequencyClass);
			f1.dispose();
		});

		it("can pass in a number in the constructor", () => {
			const frequency = Frequency(1);
			expect(frequency).to.be.instanceOf(FrequencyClass);
			frequency.dispose();
		});

		it("can pass in a string in the constructor", () => {
			const frequency = Frequency("1");
			expect(frequency).to.be.instanceOf(FrequencyClass);
			frequency.dispose();
		});

		it("can pass in a value and a type", () => {
			expect(Frequency(4, "n").valueOf()).to.equal(2);
		});

		it("with no arguments evaluates to 0", () => {
			expect(Frequency().valueOf()).to.equal(0);
		});

		it("is evaluated in equations and comparisons using valueOf", () => {
			// @ts-ignore
			expect(Frequency(1) + 1).to.equal(2);
			// @ts-ignore
			expect(Frequency(1) + Frequency(1)).to.equal(2);
			// @ts-ignore
			expect(Frequency(1) > Frequency(0)).to.be.true;
			// @ts-ignore
			expect(+Frequency(1)).to.equal(1);
		});

		it("can convert from Time", () => {
			expect(Frequency(Time(2)).valueOf()).to.equal(0.5);
			expect(Frequency(Time("4n")).valueOf()).to.equal(2);
			expect(Frequency(Time(4, "n")).valueOf()).to.equal(2);
		});

		it("can convert from Frequency", () => {
			expect(Frequency(Frequency(2)).valueOf()).to.equal(2);
			expect(Frequency(Frequency("4n")).valueOf()).to.equal(2);
			expect(Frequency(Frequency(4, "n")).valueOf()).to.equal(2);
		});

		it("can convert from TransportTime", () => {
			expect(Frequency(TransportTime(2)).valueOf()).to.equal(0.5);
			expect(Frequency(TransportTime("4n")).valueOf()).to.equal(2);
		});

		it("can convert from Midi", () => {
			expect(Frequency(Midi("C4")).valueOf()).to.equal(
				Frequency("C4").valueOf()
			);
			expect(Frequency(Midi(60)).valueOf()).to.equal(
				Frequency("C4").valueOf()
			);
			expect(Frequency(Midi(61)).valueOf()).to.equal(
				Frequency("C#4").valueOf()
			);
		});

		it("can convert from Ticks", () => {
			return Offline(({ transport }) => {
				expect(Frequency(Ticks(transport.PPQ)).valueOf()).to.equal(2);
				expect(Frequency(Ticks("4n")).valueOf()).to.equal(2);
			});
		});
	});

	context("Eval Types", () => {
		it("evaluates numbers as frequency", () => {
			expect(Frequency("1").valueOf()).to.equal(1);
			expect(Frequency("123").valueOf()).to.equal(123);
			expect(Frequency(3.2).valueOf()).to.equal(3.2);
		});

		it("evaluates notation", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.timeSignature = 4;
				expect(Frequency("4n").valueOf()).to.equal(2);
				expect(Frequency("8n").valueOf()).to.equal(4);
				expect(Frequency(16, "n").valueOf()).to.equal(8);
				transport.bpm.value = 60;
				transport.timeSignature = [5, 4];
				expect(Frequency("1m").valueOf()).to.equal(1 / 5);
				transport.bpm.value = 120;
				transport.timeSignature = 4;
			});
		});

		it("evaluates dotted note notation without inverting the dot scalar", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.timeSignature = 4;
				expect(Frequency("4n.").toFrequency()).to.be.closeTo(
					4 / 3,
					1e-12
				);
				expect(Frequency("4n.").toSeconds()).to.be.closeTo(0.75, 1e-12);
				expect(Frequency("4n.").toTicks()).to.equal(
					transport.PPQ * 1.5
				);
				expect(Frequency("4n.").valueOf()).to.be.closeTo(
					Frequency(Time("4n.")).valueOf(),
					1e-12
				);
				expect(Frequency("8n.").toFrequency()).to.be.closeTo(
					8 / 3,
					1e-12
				);
				expect(Frequency("8n.").toSeconds()).to.be.closeTo(
					0.375,
					1e-12
				);
				expect(Frequency("1n.").toFrequency()).to.be.closeTo(
					1 / 3,
					1e-12
				);
				expect(Frequency("1n.").toSeconds()).to.be.closeTo(3, 1e-12);

				transport.bpm.value = 60;
				transport.timeSignature = [5, 4];
				expect(Frequency("1n.").toFrequency()).to.be.closeTo(
					1 / 7.5,
					1e-12
				);
				expect(Frequency("1n.").toSeconds()).to.be.closeTo(7.5, 1e-12);
			});
		});

		it("evaluates hertz", () => {
			expect(Frequency("1hz").valueOf()).to.equal(1);
			expect(Frequency("2hz").valueOf()).to.equal(2);
			expect(Frequency(4, "hz").valueOf()).to.equal(4);
			expect(Frequency("0.25hz").valueOf()).to.equal(0.25);
		});

		it("evaluates ticks", () => {
			return Offline(({ transport }) => {
				expect(Frequency(transport.PPQ, "i").valueOf()).to.equal(2);
				expect(Frequency(1, "i").valueOf()).to.equal(transport.PPQ * 2);
			});
		});

		it("evaluates transport time", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.timeSignature = 4;
				expect(Frequency("1:0").valueOf()).to.equal(0.5);
				expect(Frequency("2:0:0").valueOf()).to.equal(0.25);
				expect(Frequency("1:1").valueOf()).to.be.closeTo(0.4, 0.0001);
				expect(Frequency("1:0:2").valueOf()).to.be.closeTo(
					120 / (60 * 4.5),
					0.0001
				);
			});
		});

		it("evaluates midi", () => {
			expect(Frequency(48, "midi").valueOf()).to.be.closeTo(
				TonalMidi.midiToFreq(48),
				0.0001
			);
			expect(Frequency(69, "midi").valueOf()).to.be.closeTo(
				TonalMidi.midiToFreq(69),
				0.0001
			);
		});

		it("evaluates hz", () => {
			expect(Frequency(48, "hz").valueOf()).to.equal(48);
			expect(Frequency(480, "hz").valueOf()).to.equal(480);
		});

		it("can convert notes into frequencies", () => {
			expect(Frequency("C4").valueOf()).to.be.closeTo(
				Note.freq("C4") as number,
				0.0001
			);
			expect(Frequency("D4").valueOf()).to.be.closeTo(
				Note.freq("D4") as number,
				0.0001
			);
			expect(Frequency("Db4").valueOf()).to.be.closeTo(
				Note.freq("Db4") as number,
				0.0001
			);
			expect(Frequency("E4").valueOf()).to.be.closeTo(
				Note.freq("E4") as number,
				0.0001
			);
			expect(Frequency("F2").valueOf()).to.be.closeTo(
				Note.freq("F2") as number,
				0.0001
			);
			expect(Frequency("Gb-1").valueOf()).to.be.closeTo(
				Note.freq("Gb-1") as number,
				0.0001
			);
			expect(Frequency("A#10").valueOf()).to.be.closeTo(
				Note.freq("A#10") as number,
				0.0001
			);
			expect(Frequency("Bb2").valueOf()).to.be.closeTo(
				Note.freq("Bb2") as number,
				0.0001
			);
		});

		it("handles double accidentals", () => {
			expect(Frequency("Cbb4").valueOf()).to.be.closeTo(
				Note.freq("Cbb4") as number,
				0.0001
			);
			expect(Frequency("Dx4").valueOf()).to.be.closeTo(
				Note.freq("Dx4") as number,
				0.0001
			);
			expect(Frequency("Dbb4").valueOf()).to.be.closeTo(
				Note.freq("Dbb4") as number,
				0.0001
			);
			expect(Frequency("Ex4").valueOf()).to.be.closeTo(
				Note.freq("Ex4") as number,
				0.0001
			);
			expect(Frequency("Fx2").valueOf()).to.be.closeTo(
				Note.freq("Fx2") as number,
				0.0001
			);
			expect(Frequency("Gbb-1").valueOf()).to.be.closeTo(
				Note.freq("Gbb-1") as number,
				0.0001
			);
			expect(Frequency("Ax10").valueOf()).to.be.closeTo(
				Note.freq("Ax10") as number,
				0.0001
			);
			expect(Frequency("Bbb2").valueOf()).to.be.closeTo(
				Note.freq("Bbb2") as number,
				0.0001
			);
		});

		it("can accommodate different concert tuning", () => {
			FrequencyClass.A4 = 444;
			expect(Frequency("C4").valueOf()).to.be.closeTo(
				TonalMidi.midiToFreq(
					TonalMidi.toMidi("C4") as number,
					FrequencyClass.A4
				),
				0.0001
			);
			expect(Frequency("D1").valueOf()).to.be.closeTo(
				TonalMidi.midiToFreq(
					TonalMidi.toMidi("D1") as number,
					FrequencyClass.A4
				),
				0.0001
			);
			FrequencyClass.A4 = 100;
			expect(Frequency("C4").valueOf()).to.be.closeTo(
				TonalMidi.midiToFreq(
					TonalMidi.toMidi("C4") as number,
					FrequencyClass.A4
				),
				0.0001
			);
			// return it to normal
			FrequencyClass.A4 = 440;
		});
	});

	context("transpose/harmonize", () => {
		it("can transpose a value", () => {
			expect(Frequency("A4").transpose(3).toMidi()).to.equal(72);
			expect(Frequency("A4").transpose(-3).toMidi()).to.equal(66);
			expect(Frequency(440).transpose(-12).valueOf()).to.equal(220);
		});

		it("can harmonize a value", () => {
			expect(Frequency("A4").harmonize([0, 3])).to.be.an("array");
			expect(Frequency("A4").harmonize([0, 3]).length).to.equal(2);
			expect(Frequency("A4").harmonize([0, 3])[0].toNote()).to.equal(
				"A4"
			);
			expect(Frequency("A4").harmonize([0, 3])[1].toNote()).to.equal(
				"C5"
			);

			expect(Frequency("A4").harmonize([-12, 0, 12])).to.be.an("array");
			expect(Frequency("A4").harmonize([-12, 0, 12]).length).to.equal(3);
			expect(
				Frequency("A4").harmonize([-12, 0, 12])[0].toNote()
			).to.equal("A3");
			expect(
				Frequency("A4").harmonize([-12, 0, 12])[1].toNote()
			).to.equal("A4");
			expect(
				Frequency("A4").harmonize([-12, 0, 12])[2].toNote()
			).to.equal("A5");
		});
	});

	context("Conversions", () => {
		it("can convert frequencies into notes", () => {
			expect(Frequency(261.625).toNote()).to.equal(
				Note.fromFreq(261.625)
			);
			expect(Frequency(440).toNote()).to.equal(Note.fromFreq(440));
			expect(Frequency(220).toNote()).to.equal(Note.fromFreq(220));
			expect(Frequency(13.75).toNote()).to.equal(Note.fromFreq(13.75));
			expect(Frequency(4979).toNote()).to.equal("D#8");
		});

		it("can convert note to midi values", () => {
			expect(Frequency("C4").toMidi()).to.equal(
				TonalMidi.toMidi("C4") as number
			);
			expect(Frequency("C#0").toMidi()).to.equal(
				TonalMidi.toMidi("C#0") as number
			);
			expect(Frequency("A-1").toMidi()).to.equal(
				TonalMidi.toMidi("A-1") as number
			);
		});

		it("can convert hertz to seconds", () => {
			expect(Frequency(4).toSeconds()).to.equal(0.25);
			expect(Frequency("2hz").toSeconds()).to.equal(0.5);
		});

		it("returns exact hertz from toFrequency and reciprocal seconds from toSeconds", () => {
			expect(Frequency(49).toFrequency()).to.equal(49);
			expect(Frequency(440).toFrequency()).to.equal(440);
			expect(Frequency(0).toFrequency()).to.equal(0);
			expect(Frequency("A4").toSeconds()).to.equal(1 / 440);
			expect(Frequency(0).toSeconds()).to.equal(Infinity);
		});

		it("can convert frequencies, samples, and midi to ticks", () => {
			return Offline(
				({ transport }) => {
					transport.bpm.value = 120;
					expect(Frequency("2n").toTicks()).to.equal(
						transport.PPQ * 2
					);
					expect(Frequency("4n").toTicks()).to.equal(transport.PPQ);
					expect(Frequency("8n").toTicks()).to.equal(
						transport.PPQ / 2
					);
					expect(Frequency(1).toTicks()).to.equal(transport.PPQ * 2);
					expect(Frequency(4).toTicks()).to.equal(transport.PPQ / 2);
					expect(Frequency(0).toTicks()).to.equal(Infinity);
					expect(Frequency("22050samples").toFrequency()).to.equal(2);
					expect(Frequency("44100samples").toTicks()).to.equal(
						transport.PPQ * 2
					);
					// Repeating-decimal BPM (140 BPM -> 140/60 Hz quarter note)
					transport.bpm.value = 140;
					expect(Frequency(140 / 60).toTicks()).to.equal(
						transport.PPQ
					);
					// MidiClass inherits FrequencyClass.toTicks()
					transport.bpm.value = 120;
					expect(Midi("4n").toTicks()).to.equal(
						Math.floor(Time(1 / Midi("4n").toFrequency()).toTicks())
					);
					expect(Midi(60).toTicks()).to.equal(
						Math.floor(Time(1 / Midi(60).toFrequency()).toTicks())
					);
				},
				0.1,
				1,
				44100
			);
		});

		it("evaluates TimeObject expressions by summing cycle durations in seconds", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.timeSignature = 4;
				expect(Frequency({ "4n": 2 }).toSeconds()).to.be.closeTo(
					Time({ "4n": 2 }).toSeconds(),
					1e-12
				);
				expect(Frequency({ "4n": 2 }).toFrequency()).to.be.closeTo(
					1,
					1e-12
				);
				expect(
					Frequency({ "4n": 1, "8n": 1 }).toSeconds()
				).to.be.closeTo(0.75, 1e-12);
				expect(
					Frequency({ "4n": 1, "8n": 1 }).toFrequency()
				).to.be.closeTo(4 / 3, 1e-12);
				expect(Frequency({ "4n": 1, "8n": 1 }).toTicks()).to.equal(288);
				expect(
					Frequency({ "4n": 1, 0: 1 }).toFrequency()
				).to.be.closeTo(2, 1e-12);
				expect(
					Frequency({ "2n": 1, "8n": -1 }).toSeconds()
				).to.be.closeTo(0.75, 1e-12);
				expect(Midi({ "128n": 2 }).toMidi()).to.equal(
					Midi("64n").toMidi()
				);
				expect(Midi({ "4n": 1, "8n": 1 }).toMidi()).to.equal(
					Midi("4n.").toMidi()
				);

				transport.bpm.value = 0;
				expect(Frequency({ "4n": 0 }).toFrequency()).to.equal(Infinity);
				expect(
					Frequency({
						"4n": 0,
						"1s": 2,
					} as Record<string, number>).toFrequency()
				).to.equal(0.5);
				expect(Frequency({ "4n": 1 }).toFrequency()).to.equal(0);
				expect(Frequency("0i").toFrequency()).to.equal(Infinity);
			});
		});

		it("converts Frequency and Midi values to BarsBeatsSixteenths without inversion and at 0 BPM", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.timeSignature = 4;
				expect(Frequency("1m").toBarsBeatsSixteenths()).to.equal(
					"1:0:0"
				);
				expect(Frequency("2n").toBarsBeatsSixteenths()).to.equal(
					"0:2:0"
				);
				expect(Frequency("4n").toBarsBeatsSixteenths()).to.equal(
					"0:1:0"
				);
				expect(Frequency("16n").toBarsBeatsSixteenths()).to.equal(
					"0:0:1"
				);
				expect(Frequency("3:1:3").toBarsBeatsSixteenths()).to.equal(
					"3:1:3"
				);
				expect(
					Frequency({ "4n": 1, "8n": 1 }).toBarsBeatsSixteenths()
				).to.equal("0:1:2");
				expect(Frequency(0.5).toBarsBeatsSixteenths()).to.equal(
					"1:0:0"
				);
				expect(Midi(69).toBarsBeatsSixteenths()).to.equal(
					Time(Midi(69).toSeconds()).toBarsBeatsSixteenths()
				);
				expect(Midi("1m").toBarsBeatsSixteenths()).to.equal(
					Time(Midi("1m").toSeconds()).toBarsBeatsSixteenths()
				);

				transport.bpm.value = 0;
				expect(Frequency("1m").toBarsBeatsSixteenths()).to.equal(
					"1:0:0"
				);
				expect(Frequency("3:1:3").toBarsBeatsSixteenths()).to.equal(
					"3:1:3"
				);
				expect(
					Frequency({ "4n": 2, "8n": 1 }).toBarsBeatsSixteenths()
				).to.equal("0:2:2");
				expect(Midi("1m").toBarsBeatsSixteenths()).to.equal("1:0:0");
			});
		});

		it("converts Frequency and Midi values to ticks accurately at 0 BPM without NaN", () => {
			return Offline(({ transport }) => {
				transport.bpm.value = 0;
				expect(Frequency("4n").toTicks()).to.equal(transport.PPQ);
				expect(Frequency("1m").toTicks()).to.equal(transport.PPQ * 4);
				expect(Frequency("4n.").toTicks()).to.equal(
					transport.PPQ * 1.5
				);
				expect(Frequency("192i").toTicks()).to.equal(192);
				expect(Frequency("1:1:2").toTicks()).to.equal(1056);
				expect(Frequency({ "4n": 1, "8n": 1 }).toTicks()).to.equal(288);
				expect(Frequency({ "4n": 0, "8n": 1 }).toTicks()).to.equal(96);
				expect(Frequency({ "4n": 1, 0: 1 }).toTicks()).to.equal(192);
				expect(Frequency(Time("4n")).toTicks()).to.equal(192);
				expect(Frequency(Ticks(96)).toTicks()).to.equal(96);
				expect(Frequency(0).toTicks()).to.equal(Infinity);
				expect(Frequency("0hz").toTicks()).to.equal(Infinity);
				expect(Frequency(440).toTicks()).to.equal(0);
				expect(Frequency("A4").toTicks()).to.equal(0);
				expect(Frequency("1s").toTicks()).to.equal(0);
				expect(Number.isNaN(Frequency(NaN).toTicks())).to.be.true;
				expect(Midi("4n").toTicks()).to.equal(192);
				expect(Midi(60).toTicks()).to.equal(0);
				expect(Ticks(Frequency("4n")).valueOf()).to.equal(192);
			});
		});
	});
});
