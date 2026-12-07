import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { InstrumentTest } from "../../test/helper/InstrumentTests.js";
import { MonophonicTest } from "../../test/helper/MonophonicTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { RecursivePartial } from "../core/util/Interface.js";
import { MetalSynth, MetalSynthOptions } from "./MetalSynth.js";

describe("MetalSynth", () => {
	BasicTests(MetalSynth);

	InstrumentTest(MetalSynth, "C2", undefined, undefined, true);
	MonophonicTest(MetalSynth, "C4");

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const synth = new MetalSynth().toDestination();
				synth.triggerAttackRelease(200, 0.1, 0.05);
			},
			"metalSynth.wav",
			2
		);
	});

	context("API", () => {
		it("can be constructed with octave and harmonicity values", () => {
			const cymbal = new MetalSynth({
				harmonicity: 3.1,
				octaves: 0.4,
				resonance: 2300,
			});
			expect(cymbal.harmonicity).to.be.closeTo(3.1, 0.01);
			expect(cymbal.octaves).to.be.closeTo(0.4, 0.01);
			expect(cymbal.resonance).to.be.closeTo(2300, 0.01);
			cymbal.dispose();
		});

		it("can get and set envelope attributes", () => {
			const cymbal = new MetalSynth();
			cymbal.envelope.attack = 0.024;
			cymbal.envelope.decay = 0.9;
			expect(cymbal.envelope.attack).to.equal(0.024);
			expect(cymbal.envelope.decay).to.equal(0.9);
			cymbal.dispose();
		});

		it("can set the modulationIndex", () => {
			const cymbal = new MetalSynth();
			cymbal.modulationIndex = 82;
			expect(cymbal.modulationIndex).to.be.closeTo(82, 0.01);
			cymbal.dispose();
		});

		it("can get/set attributes", () => {
			const cymbal = new MetalSynth();
			cymbal.set({
				modulationIndex: 5,
			});
			expect(cymbal.get().modulationIndex).to.be.closeTo(5, 0.01);
			cymbal.harmonicity = 2;
			expect(cymbal.harmonicity).to.be.closeTo(2, 0.01);
			cymbal.resonance = 2222;
			expect(cymbal.resonance).to.be.closeTo(2222, 1);
			cymbal.dispose();
		});

		it("preserves default envelope values including sustain 0", () => {
			const defaults = MetalSynth.getDefaults();
			expect(defaults.envelope.attack).to.equal(0.001);
			expect(defaults.envelope.attackCurve).to.equal("linear");
			expect(defaults.envelope.decay).to.equal(1.4);
			expect(defaults.envelope.decayCurve).to.equal("exponential");
			expect(defaults.envelope.sustain).to.equal(0);
			expect(defaults.envelope.release).to.equal(0.2);
			expect(defaults.envelope.releaseCurve).to.equal("exponential");

			const cymbal = new MetalSynth();
			expect(cymbal.envelope.attack).to.equal(0.001);
			expect(cymbal.envelope.attackCurve).to.equal("linear");
			expect(cymbal.envelope.decay).to.equal(1.4);
			expect(cymbal.envelope.decayCurve).to.equal("exponential");
			expect(cymbal.envelope.sustain).to.equal(0);
			expect(cymbal.envelope.release).to.equal(0.2);
			expect(cymbal.envelope.releaseCurve).to.equal("exponential");
			cymbal.dispose();
		});

		it("honors constructor envelope.sustain and holds audio until triggerRelease", async () => {
			const onsilenceTimes: number[] = [];
			let levelDuringSustain = 0;
			const buffer = await Offline((context) => {
				const cymbal = new MetalSynth({
					envelope: {
						attack: 0.01,
						decay: 0.04,
						release: 0.04,
						sustain: 0.6,
					},
					onsilence: () => {
						onsilenceTimes.push(context.currentTime);
					},
					resonance: 2000,
				}).toDestination();
				expect(cymbal.envelope.sustain).to.equal(0.6);
				cymbal.triggerAttack(200, 0);
				levelDuringSustain = cymbal.getLevelAtTime(0.15);
				cymbal.triggerRelease(0.2);
			}, 0.35);

			expect(levelDuringSustain).to.be.closeTo(0.6, 0.01);
			expect(buffer.getRmsAtTime(0.15)).to.be.greaterThan(0.1);
			expect(buffer.getRmsAtTime(0.3)).to.equal(0);
			expect(onsilenceTimes.length).to.equal(1);
			expect(onsilenceTimes[0]).to.be.closeTo(0.24, 0.02);
		});

		it("honors constructor envelope curves including custom arrays", async () => {
			const maxAbsDiff = (a: Float32Array, b: Float32Array): number => {
				expect(a.length).to.equal(b.length);
				let maxDiff = 0;
				for (let i = 0; i < a.length; i++) {
					maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]));
				}
				return maxDiff;
			};

			let attackMid = 0;
			let decayMid = 0;
			let releaseMid = 0;
			const fromCtor = await Offline(() => {
				const cymbal = new MetalSynth({
					envelope: {
						attack: 0.1,
						attackCurve: "exponential",
						decay: 0.1,
						decayCurve: "linear",
						release: 0.1,
						releaseCurve: "linear",
						sustain: 0.2,
					},
				}).toDestination();
				expect(cymbal.envelope.attackCurve).to.equal("exponential");
				expect(cymbal.envelope.decayCurve).to.equal("linear");
				expect(cymbal.envelope.releaseCurve).to.equal("linear");
				expect(cymbal.envelope.sustain).to.equal(0.2);
				cymbal.triggerAttack(200, 0);
				cymbal.triggerRelease(0.25);
				attackMid = cymbal.getLevelAtTime(0.05);
				decayMid = cymbal.getLevelAtTime(0.15);
				releaseMid = cymbal.getLevelAtTime(0.3);
			}, 0.4);

			const fromSetters = await Offline(() => {
				const cymbal = new MetalSynth({
					envelope: {
						attack: 0.1,
						decay: 0.1,
						release: 0.1,
					},
				}).toDestination();
				cymbal.envelope.attackCurve = "exponential";
				cymbal.envelope.decayCurve = "linear";
				cymbal.envelope.releaseCurve = "linear";
				cymbal.envelope.sustain = 0.2;
				cymbal.triggerAttack(200, 0);
				cymbal.triggerRelease(0.25);
			}, 0.4);

			expect(attackMid).to.be.greaterThan(0.85);
			expect(decayMid).to.be.closeTo(0.6, 0.01);
			expect(releaseMid).to.be.closeTo(0.1, 0.01);
			expect(fromCtor.isSilent()).to.equal(false);
			expect(
				maxAbsDiff(fromCtor.toArray()[0], fromSetters.toArray()[0])
			).to.be.lessThan(1e-4);

			const custom = new MetalSynth({
				envelope: {
					attackCurve: [0, 0.8, 1],
					releaseCurve: [1, 0.8, 0],
				},
			});
			const attackCurve = custom.envelope.attackCurve;
			const releaseCurve = custom.envelope.releaseCurve;
			expect(Array.isArray(attackCurve)).to.equal(true);
			if (Array.isArray(attackCurve)) {
				expect(attackCurve.length).to.equal(3);
				expect(attackCurve[0]).to.equal(0);
				expect(attackCurve[1]).to.equal(0.8);
				expect(attackCurve[2]).to.equal(1);
			}
			expect(Array.isArray(releaseCurve)).to.equal(true);
			if (Array.isArray(releaseCurve)) {
				expect(releaseCurve.length).to.equal(3);
				expect(releaseCurve[0]).to.equal(1);
				expect(releaseCurve[1]).to.equal(0.8);
				expect(releaseCurve[2]).to.equal(0);
			}
			custom.dispose();
		});

		it("initializes filter frequency scaler and oscillator params immediately under lookAhead without a jump at 0.10s", async () => {
			const renderWithAndWithoutLookAhead = async (
				options?: RecursivePartial<MetalSynthOptions>,
				duration = 0.25
			) => {
				const reference = await Offline(() => {
					const cymbal = new MetalSynth(options).toDestination();
					cymbal.triggerAttackRelease(200, 0.2, 0);
				}, duration);
				const withLookAhead = await Offline((ctx) => {
					ctx.lookAhead = 0.1;
					ctx.now = () => ctx.currentTime + ctx.lookAhead;
					const cymbal = new MetalSynth(options).toDestination();
					cymbal.triggerAttackRelease(200, 0.2, 0);
				}, duration);
				const refSamples = reference.toArray()[0];
				const lookAheadSamples = withLookAhead.toArray()[0];
				expect(lookAheadSamples.length).to.equal(refSamples.length);
				let maxDiff = 0;
				for (let i = 0; i < refSamples.length; i++) {
					maxDiff = Math.max(
						maxDiff,
						Math.abs(lookAheadSamples[i] - refSamples[i])
					);
				}
				return { reference, maxDiff };
			};

			const defaultRender = await renderWithAndWithoutLookAhead();
			expect(defaultRender.reference.isSilent()).to.equal(false);
			expect(defaultRender.maxDiff).to.be.lessThan(1e-4);

			const customRender = await renderWithAndWithoutLookAhead({
				detune: -50,
				envelope: {
					attack: 0.005,
					decay: 0.05,
					release: 0.05,
					sustain: 0.8,
				},
				harmonicity: 3.1,
				modulationIndex: 18,
				octaves: 0.5,
				resonance: 1200,
				volume: -3,
			});
			expect(customRender.reference.isSilent()).to.equal(false);
			expect(customRender.maxDiff).to.be.lessThan(1e-4);
		});
	});
});
