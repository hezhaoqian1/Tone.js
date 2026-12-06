import { expect } from "chai";
import sinon from "sinon";
import { Note } from "tonal";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { Param } from "../core/context/Param.js";
import { Synth } from "../instrument/Synth.js";
import { Scale } from "../signal/Scale.js";
import { Signal } from "../signal/Signal.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { AutoWah } from "./AutoWah.js";

describe("AutoWah", () => {
	BasicTests(AutoWah);
	EffectTests(AutoWah);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const wah = new AutoWah().toDestination();
				wah.follower = 0.4;
				const synth = new Synth().connect(wah);
				synth.triggerAttackRelease("C4", 0.5);
			},
			"autoWah.wav",
			0.01
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const autoWah = new AutoWah({
				baseFrequency: 150,
				octaves: 3,
				sensitivity: -10,
			});
			expect(autoWah.baseFrequency).to.be.closeTo(150, 0.01);
			autoWah.baseFrequency = 250;
			expect(autoWah.baseFrequency).to.be.closeTo(250, 0.01);
			expect(autoWah.octaves).to.be.closeTo(3, 0.01);
			autoWah.octaves = 2;
			expect(autoWah.octaves).to.be.closeTo(2, 0.01);
			expect(autoWah.sensitivity).to.be.closeTo(-10, 0.1);
			autoWah.sensitivity = -20;
			expect(autoWah.sensitivity).to.be.closeTo(-20, 0.1);
			autoWah.dispose();
		});

		it("can get/set the options", () => {
			const autoWah = new AutoWah();
			autoWah.set({
				Q: 2.4,
			});
			expect(autoWah.get().Q).to.be.closeTo(2.4, 0.01);
			autoWah.dispose();
		});

		it("can set the gain and follower values", () => {
			const autoWah = new AutoWah();
			autoWah.gain.value = 1.2;
			autoWah.follower = 0.4;
			expect(autoWah.gain.value).to.be.closeTo(1.2, 0.01);
			expect(autoWah.follower).to.be.closeTo(0.4, 0.01);
			autoWah.dispose();
		});

		it("accepts baseFrequency as note and time strings", () => {
			const autoWah = new AutoWah("C2", 4, -10);
			expect(autoWah.baseFrequency).to.be.closeTo(
				Note.freq("C2") as number,
				0.01
			);
			expect(autoWah.octaves).to.equal(4);
			expect(autoWah.sensitivity).to.be.closeTo(-10, 0.1);

			autoWah.baseFrequency = "4n";
			expect(autoWah.baseFrequency).to.be.closeTo(
				autoWah.toFrequency("4n"),
				0.01
			);

			autoWah.set({
				baseFrequency: "C3",
				octaves: 3,
				sensitivity: -15,
				Q: 3,
				gain: 4,
				follower: 0.3,
			});
			const values = autoWah.get();
			expect(values.baseFrequency).to.be.closeTo(
				Note.freq("C3") as number,
				0.01
			);
			expect(values.octaves).to.equal(3);
			expect(values.sensitivity).to.be.closeTo(-15, 0.1);
			expect(values.Q).to.be.closeTo(3, 0.01);
			expect(values.gain).to.be.closeTo(4, 0.01);
			expect(values.follower).to.be.closeTo(0.3, 0.01);
			autoWah.dispose();
		});

		const assertNoLookAheadChokeOrPop = async (
			createAutoWah: () => AutoWah
		) => {
			const lookAheadBuffer = await Offline((ctx) => {
				ctx.lookAhead = 0.1;
				ctx.now = () => ctx.currentTime + ctx.lookAhead;
				const autoWah = createAutoWah().toDestination();
				new Oscillator(220, "sine").connect(autoWah).start(0);
			}, 0.15);

			const referenceBuffer = await Offline(() => {
				const autoWah = createAutoWah().toDestination();
				new Oscillator(220, "sine").connect(autoWah).start(0);
			}, 0.15);

			let sumSq = 0;
			let count = 0;
			lookAheadBuffer.forEachBetween(
				(sample) => {
					sumSq += sample * sample;
					count++;
				},
				0.02,
				0.08
			);
			const rms = Math.sqrt(sumSq / count);
			expect(rms).to.be.greaterThan(0.5);

			const samples = lookAheadBuffer.toArray()[0];
			const refSamples = referenceBuffer.toArray()[0];
			expect(samples.length).to.equal(refSamples.length);
			let maxDiff = 0;
			for (let i = 0; i < samples.length; i++) {
				maxDiff = Math.max(
					maxDiff,
					Math.abs(samples[i] - refSamples[i])
				);
			}
			expect(maxDiff).to.be.lessThan(1e-4);

			const startIdx = Math.floor(0.095 * lookAheadBuffer.sampleRate);
			const endIdx = Math.floor(0.105 * lookAheadBuffer.sampleRate);
			let maxStep = 0;
			let maxAbs = 0;
			for (let i = startIdx; i < endIdx; i++) {
				maxStep = Math.max(
					maxStep,
					Math.abs(samples[i] - samples[i - 1])
				);
				maxAbs = Math.max(maxAbs, Math.abs(samples[i]));
			}
			expect(maxStep).to.be.lessThan(0.06);
			expect(maxAbs).to.be.lessThan(1.15);
		};

		it("initializes default AutoWah without a lookAhead choke or pop", async () => {
			await assertNoLookAheadChokeOrPop(() => new AutoWah());
		});

		it("initializes configured AutoWah options immediately without a lookAhead choke or pop", async () => {
			await assertNoLookAheadChokeOrPop(
				() =>
					new AutoWah({
						baseFrequency: 200,
						octaves: 4,
						sensitivity: -12,
						Q: 4,
						gain: 6,
						follower: 0.1,
					})
			);

			let autoWah: AutoWah | undefined;
			try {
				const minSpy = sinon.spy(Scale.prototype, "min", ["set"]);
				const maxSpy = sinon.spy(Scale.prototype, "max", ["set"]);
				const paramValueSpy = sinon.spy(Param.prototype, "value", [
					"set",
				]);
				const signalValueSpy = sinon.spy(Signal.prototype, "value", [
					"set",
				]);
				autoWah = new AutoWah({
					baseFrequency: 200,
					octaves: 4,
					sensitivity: -12,
					Q: 4,
					gain: 6,
					follower: 0.1,
				});
				expect(minSpy.set.callCount).to.equal(0);
				expect(maxSpy.set.callCount).to.equal(0);
				expect(paramValueSpy.set.callCount).to.equal(0);
				expect(signalValueSpy.set.callCount).to.equal(0);
				expect(autoWah.baseFrequency).to.be.closeTo(200, 0.01);
				expect(autoWah.octaves).to.equal(4);
				expect(autoWah.sensitivity).to.be.closeTo(-12, 0.1);
				expect(autoWah.Q.value).to.be.closeTo(4, 0.01);
				expect(autoWah.gain.value).to.be.closeTo(6, 0.01);
				expect(autoWah.gain.getValueAtTime(0)).to.be.closeTo(6, 0.01);
				expect(autoWah.follower).to.be.closeTo(0.1, 0.01);
			} finally {
				sinon.restore();
				autoWah?.dispose();
			}
		});
	});
});
