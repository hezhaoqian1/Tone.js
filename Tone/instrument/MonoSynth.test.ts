import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { InstrumentTest } from "../../test/helper/InstrumentTests.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { Frequency } from "../core/type/Frequency.js";
import { MonoSynth } from "./MonoSynth.js";
import { PolySynth } from "./PolySynth.js";

describe("MonoSynth", () => {
	BasicTests(MonoSynth);
	InstrumentTest(MonoSynth, "C4");

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const synth = new MonoSynth().toDestination();
				synth.triggerAttackRelease("C4", 0.1, 0.05);
			},
			"monoSynth.wav",
			0.01
		);
	});

	context("API", () => {
		it("can get and set oscillator attributes", () => {
			const monoSynth = new MonoSynth();
			monoSynth.oscillator.type = "triangle";
			expect(monoSynth.oscillator.type).to.equal("triangle");
			monoSynth.dispose();
		});

		it("can get and set envelope attributes", () => {
			const monoSynth = new MonoSynth();
			monoSynth.envelope.attack = 0.24;
			expect(monoSynth.envelope.attack).to.equal(0.24);
			monoSynth.dispose();
		});

		it("can get and set filter attributes", () => {
			const monoSynth = new MonoSynth();
			monoSynth.filter.Q.value = 0.4;
			expect(monoSynth.filter.Q.value).to.be.closeTo(0.4, 0.001);
			monoSynth.dispose();
		});

		it("can get and set filterEnvelope attributes", () => {
			const monoSynth = new MonoSynth();
			monoSynth.filterEnvelope.baseFrequency = 400;
			expect(monoSynth.filterEnvelope.baseFrequency).to.equal(400);
			monoSynth.dispose();
		});

		it("can be constructed with an options object", () => {
			const monoSynth = new MonoSynth({
				envelope: {
					sustain: 0.3,
				},
			});
			expect(monoSynth.envelope.sustain).to.equal(0.3);
			monoSynth.dispose();
		});

		it("can get/set attributes", () => {
			const monoSynth = new MonoSynth();
			monoSynth.set({
				envelope: {
					decay: 0.24,
				},
			});
			expect(monoSynth.get().envelope.decay).to.equal(0.24);
			monoSynth.dispose();
		});

		it("is silent after triggerAttack if sustain is 0", async () => {
			const buffer = await Offline(() => {
				const synth = new MonoSynth({
					envelope: {
						attack: 0.1,
						decay: 0.1,
						sustain: 0,
					},
				}).toDestination();
				synth.triggerAttack("C4", 0);
			}, 0.5);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.2, 0.01);
		});

		it("does not include frequency or detune in oscillator get() and preserves chord pitches on PolySynth set(get())", async () => {
			const monoSynth = new MonoSynth();
			try {
				const oscillator = monoSynth.get().oscillator;
				expect(oscillator).to.not.have.property("frequency");
				expect(oscillator).to.not.have.property("detune");
				expect(Object.keys(oscillator)).to.include("type");
			} finally {
				monoSynth.dispose();
			}

			await Offline(() => {
				const poly = new PolySynth(MonoSynth);
				try {
					poly.triggerAttack(["C4", "E4", "G4"], 0);
					poly.set(poly.get());

					const { _activeVoices } = poly as unknown as {
						_activeVoices: Array<{ voice: MonoSynth }>;
					};
					expect(_activeVoices).to.have.lengthOf(3);
					const freqs = _activeVoices
						.map(({ voice }) =>
							Number(voice.frequency.getValueAtTime(0.05))
						)
						.sort((a, b) => a - b);
					expect(freqs[0]).to.be.closeTo(261.63, 1);
					expect(freqs[1]).to.be.closeTo(329.63, 1);
					expect(freqs[2]).to.be.closeTo(392.0, 1);
				} finally {
					poly.dispose();
				}

				const synthA = new MonoSynth();
				const synthB = new MonoSynth();
				try {
					synthB.triggerAttack("C4", 0);
					synthB.set(synthA.get());
					expect(synthB.frequency.getValueAtTime(0.05)).to.be.closeTo(
						261.63,
						0.5
					);
					synthB.set({
						detune: 50,
						oscillator: synthA.get().oscillator,
					});
					expect(synthB.detune.getValueAtTime(0.05)).to.be.closeTo(
						50,
						0.5
					);
				} finally {
					synthA.dispose();
					synthB.dispose();
				}
			}, 0.1);
		});

		it("releases filterEnvelope after triggerAttack when envelope sustain is 0", async () => {
			let valueBeforeStop = -1;
			let valueAfterRelease = -1;
			const buffer = await Offline(() => {
				const synth = new MonoSynth({
					envelope: {
						attack: 0.05,
						decay: 0.15,
						sustain: 0,
					},
					filterEnvelope: {
						attack: 0.02,
						baseFrequency: 200,
						decay: 0.02,
						exponent: 1,
						octaves: 3,
						release: 0.05,
						sustain: 0.5,
					},
				});
				synth.filter.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				return [
					atTime(0.1, () => {
						valueBeforeStop = synth.filterEnvelope.value;
					}),
					atTime(0.3, () => {
						valueAfterRelease = synth.filterEnvelope.value;
					}),
				];
			}, 0.4);
			expect(valueBeforeStop).to.be.closeTo(0.5, 0.01);
			expect(valueAfterRelease).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.1) as number).to.be.closeTo(900, 10);
			expect(buffer.getValueAtTime(0.3) as number).to.be.closeTo(200, 5);
		});

		it("cancels scheduled filterEnvelope release on overlapping re-attack when sustain is 0", async () => {
			let valueDuringSecondNote = -1;
			let valueAfterSecondRelease = -1;
			const buffer = await Offline(() => {
				const synth = new MonoSynth({
					envelope: {
						attack: 0.05,
						decay: 0.15,
						sustain: 0,
					},
					filterEnvelope: {
						attack: 0.02,
						baseFrequency: 200,
						decay: 0.02,
						exponent: 1,
						octaves: 3,
						release: 0.05,
						sustain: 0.8,
					},
				});
				synth.filter.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				// re-attack before the first note's stop time (0.2)
				synth.triggerAttack("E4", 0.1);
				return [
					atTime(0.25, () => {
						valueDuringSecondNote = synth.filterEnvelope.value;
					}),
					atTime(0.4, () => {
						valueAfterSecondRelease = synth.filterEnvelope.value;
					}),
				];
			}, 0.45);
			expect(valueDuringSecondNote).to.be.closeTo(0.8, 0.01);
			expect(valueAfterSecondRelease).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.25) as number).to.be.closeTo(
				1320,
				10
			);
			expect(buffer.getValueAtTime(0.4) as number).to.be.closeTo(200, 5);
		});

		it("cancels scheduled filterEnvelope release on earlier triggerRelease when sustain is 0", async () => {
			let valueAfterEarlyRelease = -1;
			let valueAfterOriginalStop = -1;
			const buffer = await Offline(() => {
				const synth = new MonoSynth({
					envelope: {
						attack: 0.1,
						decay: 0.2,
						release: 0.05,
						sustain: 0,
					},
					filterEnvelope: {
						attack: 0.02,
						baseFrequency: 200,
						decay: 0.02,
						exponent: 1,
						octaves: 3,
						release: 0.05,
						sustain: 0.8,
					},
				});
				synth.filter.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				// release earlier than the sustain-0 stop time (0.3)
				synth.triggerRelease(0.08);
				return [
					atTime(0.16, () => {
						valueAfterEarlyRelease = synth.filterEnvelope.value;
					}),
					atTime(0.36, () => {
						valueAfterOriginalStop = synth.filterEnvelope.value;
					}),
				];
			}, 0.4);
			expect(valueAfterEarlyRelease).to.be.closeTo(0, 0.01);
			expect(valueAfterOriginalStop).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.06) as number).to.be.closeTo(
				1320,
				10
			);
			expect(buffer.getValueAtTime(0.16) as number).to.be.closeTo(200, 5);
			expect(buffer.getValueAtTime(0.36) as number).to.be.closeTo(200, 5);
		});
	});

	context("Portamento", () => {
		it("snaps notes from silence and glides legato notes when attack is 0", async () => {
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();
			const g5 = Frequency("G5").toFrequency();
			const midFreq = Math.sqrt(c5 * c4);
			const buffer = await Offline(() => {
				const synth = new MonoSynth({
					envelope: {
						attack: 0,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: 0.2,
				});
				synth.frequency.toDestination();
				synth.triggerAttack("C5", 0);
				synth.triggerAttackRelease("C4", 0.25, 0.1);
				synth.triggerAttack("G5", 0.5);
			}, 0.75);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0,
				0.095
			);
			expect(Number(buffer.getValueAtTime(0.2))).to.be.closeTo(
				midFreq,
				5
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0.305,
				0.495
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(g5, 1);
				},
				0.505,
				0.75
			);
		});
	});
});
