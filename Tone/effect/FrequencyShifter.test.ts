import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { Merge } from "../component/channel/Merge.js";
import { Negate } from "../signal/Negate.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { FrequencyShifter } from "./FrequencyShifter.js";

describe("FrequencyShifter", () => {
	BasicTests(FrequencyShifter);
	EffectTests(FrequencyShifter);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const shifter = new FrequencyShifter().toDestination();
				shifter.frequency.value = -60;
				const osc = new Oscillator().connect(shifter);
				osc.start(0);
			},
			"frequencyShifter.wav",
			0.1
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const shifter = new FrequencyShifter({
				frequency: -20,
			});
			expect(shifter.frequency.value).to.be.closeTo(-20, 0.001);
			shifter.dispose();
		});

		it("can get/set the options", () => {
			const shifter = new FrequencyShifter();
			shifter.set({
				frequency: 40,
			});
			expect(shifter.get().frequency).to.be.closeTo(40, 0.001);
			shifter.dispose();
		});

		it("passes audio from input to output", async () => {
			const buffer = await Offline(() => {
				const osc = new Oscillator();
				osc.start(0).stop(0.1);
				const shifter = new FrequencyShifter(0.2).toDestination();
				osc.connect(shifter);
			}, 0.3);
			expect(buffer.getRmsAtTime(0.05)).to.be.greaterThan(0);
			expect(buffer.getRmsAtTime(0.1)).to.be.greaterThan(0);
			expect(buffer.getRmsAtTime(0.2)).to.be.greaterThan(0);
		});
	});

	context("Stereo", () => {
		function toneMagnitude(
			samples: Float32Array,
			frequency: number,
			sampleRate: number,
			startTime = 0.1,
			duration = 0.2
		): number {
			const start = Math.floor(startTime * sampleRate);
			const count = Math.floor(duration * sampleRate);
			let real = 0;
			let imag = 0;
			const omega = (2 * Math.PI * frequency) / sampleRate;
			for (let i = 0; i < count; i++) {
				const sample = samples[start + i];
				const angle = omega * i;
				real += sample * Math.cos(angle);
				imag -= sample * Math.sin(angle);
			}
			return (2 / count) * Math.hypot(real, imag);
		}

		it("does not bleed a hard-panned left signal into the silent right channel", async () => {
			const buffer = await Offline(
				() => {
					const merge = new Merge(2);
					const osc = new Oscillator(440)
						.connect(merge, 0, 0)
						.start(0);
					const shifter = new FrequencyShifter(100).toDestination();
					merge.connect(shifter);
				},
				0.3,
				2
			);

			const rms = buffer.getRmsAtTime(0.15);
			expect(rms).to.be.an("array");
			if (Array.isArray(rms)) {
				expect(rms[0]).to.be.greaterThan(0.3);
				expect(rms[1]).to.be.lessThan(1e-6);
			}

			const right = buffer.toArray()[1];
			let maxRightAbs = 0;
			for (let i = 0; i < right.length; i++) {
				const abs = Math.abs(right[i]);
				if (abs > maxRightAbs) {
					maxRightAbs = abs;
				}
			}
			expect(maxRightAbs).to.be.lessThan(1e-6);
		});

		it("matches mono output on a hard-panned stereo channel", async () => {
			const monoBuffer = await Offline(
				() => {
					const osc = new Oscillator(440).start(0);
					const shifter = new FrequencyShifter(100).toDestination();
					osc.connect(shifter);
				},
				0.3,
				1
			);

			const leftPannedBuffer = await Offline(
				() => {
					const merge = new Merge(2);
					const osc = new Oscillator(440)
						.connect(merge, 0, 0)
						.start(0);
					const shifter = new FrequencyShifter(100).toDestination();
					merge.connect(shifter);
				},
				0.3,
				2
			);

			const rightPannedBuffer = await Offline(
				() => {
					const merge = new Merge(2);
					const osc = new Oscillator(440)
						.connect(merge, 0, 1)
						.start(0);
					const shifter = new FrequencyShifter(100).toDestination();
					merge.connect(shifter);
				},
				0.3,
				2
			);

			const mono = monoBuffer.toArray()[0];
			const [leftActive, rightSilent] = leftPannedBuffer.toArray();
			const [leftSilent, rightActive] = rightPannedBuffer.toArray();

			expect(monoBuffer.getRmsAtTime(0.15)).to.be.greaterThan(0.3);

			let maxLeftDiff = 0;
			let maxRightSilentAbs = 0;
			let maxRightDiff = 0;
			let maxLeftSilentAbs = 0;
			for (let i = 0; i < mono.length; i++) {
				maxLeftDiff = Math.max(
					maxLeftDiff,
					Math.abs(leftActive[i] - mono[i])
				);
				maxRightSilentAbs = Math.max(
					maxRightSilentAbs,
					Math.abs(rightSilent[i])
				);
				maxRightDiff = Math.max(
					maxRightDiff,
					Math.abs(rightActive[i] - mono[i])
				);
				maxLeftSilentAbs = Math.max(
					maxLeftSilentAbs,
					Math.abs(leftSilent[i])
				);
			}

			expect(maxLeftDiff).to.be.lessThan(1e-5);
			expect(maxRightSilentAbs).to.be.lessThan(1e-6);
			expect(maxRightDiff).to.be.lessThan(1e-5);
			expect(maxLeftSilentAbs).to.be.lessThan(1e-6);
		});

		it("preserves single-sideband quadrature cancellation for anti-phase stereo input", async () => {
			const monoBuffer = await Offline(
				() => {
					const osc = new Oscillator(440).start(0);
					const shifter = new FrequencyShifter(100).toDestination();
					osc.connect(shifter);
				},
				0.3,
				1
			);

			const antiPhaseBuffer = await Offline(
				() => {
					const merge = new Merge(2);
					const invert = new Negate();
					const osc = new Oscillator(440).start(0);
					osc.connect(merge, 0, 0);
					osc.connect(invert);
					invert.connect(merge, 0, 1);
					const shifter = new FrequencyShifter(100).toDestination();
					merge.connect(shifter);
				},
				0.3,
				2
			);

			const mono = monoBuffer.toArray()[0];
			const [left, right] = antiPhaseBuffer.toArray();

			expect(monoBuffer.getRmsAtTime(0.15)).to.be.greaterThan(0.3);

			let maxLeftDiff = 0;
			let maxRightDiff = 0;
			for (let i = 0; i < mono.length; i++) {
				maxLeftDiff = Math.max(
					maxLeftDiff,
					Math.abs(left[i] - mono[i])
				);
				maxRightDiff = Math.max(
					maxRightDiff,
					Math.abs(right[i] + mono[i])
				);
			}

			expect(maxLeftDiff).to.be.lessThan(1e-5);
			expect(maxRightDiff).to.be.lessThan(1e-5);

			// Verify actual single-sideband image rejection on both stereo channels
			const sr = antiPhaseBuffer.sampleRate;
			expect(toneMagnitude(left, 540, sr)).to.be.greaterThan(0.9);
			expect(toneMagnitude(left, 340, sr)).to.be.lessThan(0.02);
			expect(toneMagnitude(right, 540, sr)).to.be.greaterThan(0.9);
			expect(toneMagnitude(right, 340, sr)).to.be.lessThan(0.02);
		});

		it("independently shifts distinct stereo channels for positive and negative frequencies", async () => {
			const upBuffer = await Offline(
				() => {
					const merge = new Merge(2);
					new Oscillator(440).connect(merge, 0, 0).start(0);
					new Oscillator(700).connect(merge, 0, 1).start(0);
					const shifter = new FrequencyShifter(100).toDestination();
					merge.connect(shifter);
				},
				0.3,
				2
			);

			const [upLeft, upRight] = upBuffer.toArray();
			const upSr = upBuffer.sampleRate;
			// Left: 440 + 100 = 540 Hz desired, 340 Hz image rejected, no bleed from Right (600 / 800 Hz)
			expect(toneMagnitude(upLeft, 540, upSr)).to.be.greaterThan(0.9);
			expect(toneMagnitude(upLeft, 340, upSr)).to.be.lessThan(0.02);
			expect(toneMagnitude(upLeft, 800, upSr)).to.be.lessThan(1e-5);
			expect(toneMagnitude(upLeft, 600, upSr)).to.be.lessThan(1e-5);
			// Right: 700 + 100 = 800 Hz desired, 600 Hz image rejected, no bleed from Left (340 / 540 Hz)
			expect(toneMagnitude(upRight, 800, upSr)).to.be.greaterThan(0.9);
			expect(toneMagnitude(upRight, 600, upSr)).to.be.lessThan(0.02);
			expect(toneMagnitude(upRight, 540, upSr)).to.be.lessThan(1e-5);
			expect(toneMagnitude(upRight, 340, upSr)).to.be.lessThan(1e-5);

			const downBuffer = await Offline(
				() => {
					const merge = new Merge(2);
					new Oscillator(440).connect(merge, 0, 0).start(0);
					new Oscillator(700).connect(merge, 0, 1).start(0);
					const shifter = new FrequencyShifter(-100).toDestination();
					merge.connect(shifter);
				},
				0.3,
				2
			);

			const [downLeft, downRight] = downBuffer.toArray();
			const downSr = downBuffer.sampleRate;
			// Left: 440 - 100 = 340 Hz desired, 540 Hz image rejected, no bleed from Right (600 / 800 Hz)
			expect(toneMagnitude(downLeft, 340, downSr)).to.be.greaterThan(0.9);
			expect(toneMagnitude(downLeft, 540, downSr)).to.be.lessThan(0.02);
			expect(toneMagnitude(downLeft, 600, downSr)).to.be.lessThan(1e-5);
			expect(toneMagnitude(downLeft, 800, downSr)).to.be.lessThan(1e-5);
			// Right: 700 - 100 = 600 Hz desired, 800 Hz image rejected, no bleed from Left (340 / 540 Hz)
			expect(toneMagnitude(downRight, 600, downSr)).to.be.greaterThan(
				0.9
			);
			expect(toneMagnitude(downRight, 800, downSr)).to.be.lessThan(0.02);
			expect(toneMagnitude(downRight, 340, downSr)).to.be.lessThan(1e-5);
			expect(toneMagnitude(downRight, 540, downSr)).to.be.lessThan(1e-5);
		});

		it("preserves stereo isolation with partial wet mix and modulated frequency", async () => {
			const monoBuffer = await Offline(
				() => {
					const osc = new Oscillator(440).start(0);
					const shifter = new FrequencyShifter({
						frequency: -100,
						wet: 0.5,
					}).toDestination();
					shifter.frequency.linearRampToValueAtTime(100, 0.25);
					osc.connect(shifter);
				},
				0.3,
				1
			);

			const stereoBuffer = await Offline(
				() => {
					const merge = new Merge(2);
					new Oscillator(440).connect(merge, 0, 0).start(0);
					const shifter = new FrequencyShifter({
						frequency: -100,
						wet: 0.5,
					}).toDestination();
					shifter.frequency.linearRampToValueAtTime(100, 0.25);
					merge.connect(shifter);
				},
				0.3,
				2
			);

			const mono = monoBuffer.toArray()[0];
			const [left, right] = stereoBuffer.toArray();
			expect(monoBuffer.getRmsAtTime(0.15)).to.be.greaterThan(0.3);

			let maxLeftDiff = 0;
			let maxRightAbs = 0;
			for (let i = 0; i < mono.length; i++) {
				maxLeftDiff = Math.max(
					maxLeftDiff,
					Math.abs(left[i] - mono[i])
				);
				maxRightAbs = Math.max(maxRightAbs, Math.abs(right[i]));
			}

			expect(maxLeftDiff).to.be.lessThan(1e-5);
			expect(maxRightAbs).to.be.lessThan(1e-6);
		});
	});
});
