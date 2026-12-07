import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { InstrumentTest } from "../../test/helper/InstrumentTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { Frequency } from "../core/type/Frequency.js";
import { MembraneSynth } from "./MembraneSynth.js";

describe("MembraneSynth", () => {
	BasicTests(MembraneSynth);
	InstrumentTest(MembraneSynth, "C2");

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const synth = new MembraneSynth().toDestination();
				synth.triggerAttackRelease("F#2", 0.1, 0.05);
			},
			"membraneSynth.wav",
			0.5
		);
	});

	it("matches another file", () => {
		return CompareToFile(
			() => {
				const synth = new MembraneSynth({
					envelope: {
						sustain: 0,
					},
				}).toDestination();
				synth.triggerAttackRelease("C2", 0.1);
			},
			"membraneSynth2.wav",
			0.5
		);
	});

	context("API", () => {
		it("can get and set oscillator attributes", () => {
			const drumSynth = new MembraneSynth();
			drumSynth.oscillator.type = "triangle";
			expect(drumSynth.oscillator.type).to.equal("triangle");
			drumSynth.dispose();
		});

		it("can get and set envelope attributes", () => {
			const drumSynth = new MembraneSynth();
			drumSynth.envelope.attack = 0.24;
			expect(drumSynth.envelope.attack).to.equal(0.24);
			drumSynth.dispose();
		});

		it("can get and set the octaves and pitch decay", () => {
			const drumSynth = new MembraneSynth();
			drumSynth.octaves = 8;
			drumSynth.pitchDecay = 0.2;
			expect(drumSynth.pitchDecay).to.equal(0.2);
			expect(drumSynth.octaves).to.equal(8);
			drumSynth.dispose();
		});

		it("validates octaves range", () => {
			const drumSynth = new MembraneSynth();
			// Test minimum boundary
			drumSynth.octaves = 0.5;
			expect(drumSynth.octaves).to.equal(0.5);
			// Test maximum boundary
			drumSynth.octaves = 8;
			expect(drumSynth.octaves).to.equal(8);
			drumSynth.dispose();
		});

		it("validates pitchDecay range", () => {
			const drumSynth = new MembraneSynth();
			drumSynth.pitchDecay = 0;
			expect(drumSynth.pitchDecay).to.equal(0);
			drumSynth.pitchDecay = 0.5;
			expect(drumSynth.pitchDecay).to.equal(0.5);
			drumSynth.dispose();
		});

		it("Finds correct maximum note frequency", () => {
			const drumSynth = new MembraneSynth();
			const hertz = 65.4; // C2
			drumSynth.octaves = 8;
			const maxNote = hertz * Math.pow(2, drumSynth.octaves);
			expect(maxNote).to.equal(16742.4); // C2 + 8 octaves
			drumSynth.dispose();
		});

		it("can be constructed with an options object", () => {
			const drumSynth = new MembraneSynth({
				envelope: {
					sustain: 0.3,
				},
			});
			expect(drumSynth.envelope.sustain).to.equal(0.3);
			drumSynth.dispose();
		});

		it("can get/set attributes", () => {
			const drumSynth = new MembraneSynth();
			drumSynth.set({
				envelope: { decay: 0.24 },
			});
			expect(drumSynth.get().envelope.decay).to.equal(0.24);
			drumSynth.dispose();
		});

		it("cancels stale pitchDecay ramps on rapid different-pitch retriggers", async () => {
			const c2 = Frequency("C2").toFrequency();
			const c3 = Frequency("C3").toFrequency();
			const octaves = 8;
			const pitchDecay = 0.2;
			const maxC2 = c2 * Math.pow(2, octaves);
			const maxC3 = c3 * Math.pow(2, octaves);
			const expectedHit1 = (time: number): number =>
				maxC2 * Math.pow(c2 / maxC2, time / pitchDecay);
			const expectedHit2 = (time: number): number =>
				time >= 0.25
					? c3
					: maxC3 * Math.pow(c3 / maxC3, (time - 0.05) / pitchDecay);

			const buffer = await Offline(() => {
				const synth = new MembraneSynth({
					octaves,
					pitchDecay,
				});
				synth.oscillator.frequency.toDestination();
				synth.triggerAttack("C2", 0);
				synth.triggerAttack("C3", 0.05);

				// Hit 1 curve up to the retrigger at 0.05 is preserved
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0))
				).to.be.closeTo(maxC2, 1);
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.02))
				).to.be.closeTo(expectedHit1(0.02), 1);
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.04))
				).to.be.closeTo(expectedHit1(0.04), 1);

				// Hit 2 decays cleanly from maxC3 to C3 over [0.05, 0.25]
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.05))
				).to.be.closeTo(maxC3, 1);
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.1))
				).to.be.closeTo(expectedHit2(0.1), 1);
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.15))
				).to.be.closeTo(expectedHit2(0.15), 1);
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.2))
				).to.be.closeTo(expectedHit2(0.2), 1);
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.25))
				).to.be.closeTo(c3, 0.1);
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.28))
				).to.be.closeTo(c3, 0.1);
			}, 0.3);

			buffer.forEachBetween(
				(val, time) => {
					const expected = expectedHit1(time);
					expect(val).to.be.closeTo(
						expected,
						Math.max(1, expected * 0.005)
					);
				},
				0,
				0.05
			);

			let previous = Infinity;
			buffer.forEachBetween(
				(val, time) => {
					const expected = expectedHit2(time);
					expect(val).to.be.closeTo(
						expected,
						Math.max(1, expected * 0.005)
					);
					expect(val).to.be.at.most(previous);
					expect(val).to.be.at.least(c3 - 0.5);
					previous = val;
				},
				0.05,
				0.25 + 1 / buffer.sampleRate
			);

			expect(Number(buffer.getValueAtTime(0.2))).to.be.closeTo(
				expectedHit2(0.2),
				2
			);
			expect(Number(buffer.getValueAtTime(0.25))).to.be.closeTo(c3, 0.5);
			expect(Number(buffer.getValueAtTime(0.28))).to.be.closeTo(c3, 0.5);
		});

		it("preserves full pitchDecay duration on rapid same-pitch retriggers", async () => {
			const c2 = Frequency("C2").toFrequency();
			const octaves = 8;
			const pitchDecay = 0.2;
			const expectedAt020 =
				c2 * Math.pow(2, octaves * (1 - (0.2 - 0.05) / pitchDecay));

			const retriggerBuffer = await Offline(() => {
				const synth = new MembraneSynth({
					octaves,
					pitchDecay,
				});
				synth.oscillator.frequency.toDestination();
				synth.triggerAttack("C2", 0);
				synth.triggerAttack("C2", 0.05);

				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.2))
				).to.be.closeTo(expectedAt020, 1);
				expect(
					Number(synth.oscillator.frequency.getValueAtTime(0.25))
				).to.be.closeTo(c2, 0.1);
			}, 0.3);

			const singleHitBuffer = await Offline(() => {
				const synth = new MembraneSynth({
					octaves,
					pitchDecay,
				});
				synth.oscillator.frequency.toDestination();
				synth.triggerAttack("C2", 0.05);
			}, 0.3);

			expect(Number(retriggerBuffer.getValueAtTime(0.2))).to.be.above(
				c2 * 3
			);
			expect(Number(retriggerBuffer.getValueAtTime(0.2))).to.be.closeTo(
				expectedAt020,
				2
			);
			expect(Number(retriggerBuffer.getValueAtTime(0.2))).to.be.closeTo(
				Number(singleHitBuffer.getValueAtTime(0.2)),
				1
			);

			const singleSamples = singleHitBuffer.toArray()[0];
			retriggerBuffer.forEachBetween(
				(val, time) => {
					const sampleIndex = Math.round(
						time * singleHitBuffer.sampleRate
					);
					const expected = singleSamples[sampleIndex];
					expect(val).to.be.closeTo(
						expected,
						Math.max(0.5, expected * 0.005)
					);
				},
				0.05,
				0.3
			);

			expect(Number(retriggerBuffer.getValueAtTime(0.25))).to.be.closeTo(
				c2,
				0.5
			);
			expect(Number(retriggerBuffer.getValueAtTime(0.28))).to.be.closeTo(
				c2,
				0.5
			);
		});
	});
});
