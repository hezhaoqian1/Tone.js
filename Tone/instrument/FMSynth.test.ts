import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { InstrumentTest } from "../../test/helper/InstrumentTests.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { FMSynth } from "./FMSynth.js";

describe("FMSynth", () => {
	BasicTests(FMSynth);
	InstrumentTest(FMSynth, "C4");

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const synth = new FMSynth().toDestination();
				synth.triggerAttackRelease("G4", 0.1, 0.05);
			},
			"fmSynth.wav",
			0.08
		);
	});

	context("API", () => {
		it("can get and set carrier attributes", () => {
			const fmSynth = new FMSynth();
			fmSynth.oscillator.type = "triangle";
			expect(fmSynth.oscillator.type).to.equal("triangle");
			fmSynth.dispose();
		});

		it("invokes the onsilence callback", (done) => {
			Offline(() => {
				const synth = new FMSynth({
					onsilence: () => done(),
				});
				synth.triggerAttackRelease("C3", 0.2, 0);
			}, 2);
		});

		it("can get and set modulator attributes", () => {
			const fmSynth = new FMSynth();
			fmSynth.modulationEnvelope.attack = 0.24;
			expect(fmSynth.modulationEnvelope.attack).to.equal(0.24);
			fmSynth.dispose();
		});

		it("can get and set harmonicity", () => {
			const fmSynth = new FMSynth();
			fmSynth.harmonicity.value = 2;
			expect(fmSynth.harmonicity.value).to.equal(2);
			fmSynth.dispose();
		});

		it("can be constructed with an options object", () => {
			const fmSynth = new FMSynth({
				envelope: {
					release: 0.3,
				},
			});
			expect(fmSynth.envelope.release).to.equal(0.3);
			fmSynth.dispose();
		});

		it("can get/set attributes", () => {
			const fmSynth = new FMSynth();
			fmSynth.set({
				harmonicity: 1.5,
				detune: 1200,
			});
			expect(fmSynth.get().harmonicity).to.equal(1.5);
			expect(fmSynth.get().detune).to.be.closeTo(1200, 1);
			fmSynth.dispose();
		});

		it("stops the modulator and resets modulationEnvelope when envelope sustain is 0", async () => {
			let modulatorStateBeforeStop = "";
			let modulatorStateAfterStop = "";
			let modEnvDuringNote = 0;
			let modEnvAfterStop = -1;
			let modulatorStopCount = 0;
			let silenceCount = 0;
			let preservedModRelease: unknown;

			const buffer = await Offline(() => {
				const synth = new FMSynth({
					envelope: {
						attack: 0.01,
						decay: 0.1,
						sustain: 0,
						release: 0.5,
					},
					modulationEnvelope: {
						attack: 0.01,
						decay: 0.05,
						sustain: 0.8,
						release: 0.5,
					},
					onsilence: () => {
						silenceCount++;
					},
				}).toDestination();
				synth.modulation.onstop = () => {
					modulatorStopCount++;
				};
				synth.triggerAttack("C4", 0);
				preservedModRelease = synth.modulationEnvelope.release;
				return [
					atTime(0.08, () => {
						modulatorStateBeforeStop = synth.modulation.state;
						modEnvDuringNote =
							synth.modulationEnvelope.getValueAtTime(0.08);
					}),
					atTime(0.15, () => {
						modulatorStateAfterStop = synth.modulation.state;
						modEnvAfterStop =
							synth.modulationEnvelope.getValueAtTime(0.15);
					}),
				];
			}, 0.4);

			expect(preservedModRelease).to.equal(0.5);
			expect(modulatorStateBeforeStop).to.equal("started");
			expect(modEnvDuringNote).to.be.closeTo(0.8, 0.01);
			expect(silenceCount).to.equal(1);
			expect(modulatorStateAfterStop).to.equal("stopped");
			expect(modEnvAfterStop).to.equal(0);
			expect(modulatorStopCount).to.equal(1);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.11, 0.01);
			expect(buffer.getRmsAtTime(0.15)).to.equal(0);
		});

		it("handles retrigger and earlier triggerRelease when envelope sustain is 0", async () => {
			// 1. Retrigger before stopTime extends the modulator stop to the second note's end
			let stateAtFirstEnd = "";
			let stateAfterSecondEnd = "";
			let retriggerModStopCount = 0;

			const retriggerBuf = await Offline(() => {
				const synth = new FMSynth({
					envelope: {
						attack: 0.01,
						decay: 0.1,
						sustain: 0,
						release: 0.5,
					},
					modulationEnvelope: {
						attack: 0.01,
						decay: 0.05,
						sustain: 0.8,
						release: 0.5,
					},
				}).toDestination();
				synth.modulation.onstop = () => {
					retriggerModStopCount++;
				};
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("E4", 0.06);
				return [
					atTime(0.12, () => {
						stateAtFirstEnd = synth.modulation.state;
					}),
					atTime(0.22, () => {
						stateAfterSecondEnd = synth.modulation.state;
					}),
				];
			}, 0.35);

			expect(stateAtFirstEnd).to.equal("started");
			expect(stateAfterSecondEnd).to.equal("stopped");
			expect(retriggerModStopCount).to.equal(1);
			expect(retriggerBuf.getTimeOfLastSound()).to.be.closeTo(0.17, 0.01);
			expect(retriggerBuf.getRmsAtTime(0.22)).to.equal(0);

			// 2. Earlier triggerRelease before stopTime respects modulationEnvelope.release and stops cleanly
			let stateAfterEarlyRelease = "";
			let modEnvDuringRelease = -1;
			let modEnvAfterEarlyRelease = -1;
			let earlyReleaseModStopCount = 0;

			await Offline(() => {
				const synth = new FMSynth({
					envelope: {
						attack: 0.01,
						decay: 0.2,
						sustain: 0,
						release: 0.05,
					},
					modulationEnvelope: {
						attack: 0.01,
						decay: 0.02,
						sustain: 1,
						release: 0.04,
					},
				}).toDestination();
				synth.modulation.onstop = () => {
					earlyReleaseModStopCount++;
				};
				synth.triggerAttackRelease("C4", 0.05, 0);
				expect(synth.modulationEnvelope.release).to.equal(0.04);
				modEnvDuringRelease =
					synth.modulationEnvelope.getValueAtTime(0.06);
				modEnvAfterEarlyRelease =
					synth.modulationEnvelope.getValueAtTime(0.1);
				return atTime(0.12, () => {
					stateAfterEarlyRelease = synth.modulation.state;
				});
			}, 0.3);

			expect(modEnvDuringRelease).to.be.within(0.05, 0.99);
			expect(modEnvAfterEarlyRelease).to.equal(0);
			expect(stateAfterEarlyRelease).to.equal("stopped");
			expect(earlyReleaseModStopCount).to.equal(1);

			// 3. Subsequent note after stopTime starts cleanly from modulationEnvelope = 0
			let modEnvBeforeSecondNote = -1;
			let modEnvMidSecondAttack = -1;
			let modEnvAfterSecondNote = -1;

			await Offline(() => {
				const synth = new FMSynth({
					envelope: {
						attack: 0.01,
						decay: 0.09,
						sustain: 0,
					},
					modulationEnvelope: {
						attack: 0.2,
						decay: 0,
						sustain: 1,
						release: 0.5,
					},
				}).toDestination();
				synth.triggerAttack("C4", 0);
				modEnvBeforeSecondNote =
					synth.modulationEnvelope.getValueAtTime(0.15);
				synth.triggerAttack("C4", 0.2);
				modEnvMidSecondAttack =
					synth.modulationEnvelope.getValueAtTime(0.25);
				modEnvAfterSecondNote =
					synth.modulationEnvelope.getValueAtTime(0.35);
			}, 0.4);

			expect(modEnvBeforeSecondNote).to.equal(0);
			expect(modEnvMidSecondAttack).to.be.closeTo(0.25, 0.02);
			expect(modEnvAfterSecondNote).to.equal(0);
		});
	});
});
