import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { Player } from "../source/buffer/Player.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { PitchShift } from "./PitchShift.js";

function radix2Fft(re: Float64Array, im: Float64Array): void {
	const n = re.length;
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) {
			j ^= bit;
		}
		j ^= bit;
		if (i < j) {
			const tmpRe = re[i];
			re[i] = re[j];
			re[j] = tmpRe;
			const tmpIm = im[i];
			im[i] = im[j];
			im[j] = tmpIm;
		}
	}
	for (let len = 2; len <= n; len <<= 1) {
		const halfLen = len >> 1;
		const angle = (-2 * Math.PI) / len;
		const wStepRe = Math.cos(angle);
		const wStepIm = Math.sin(angle);
		for (let i = 0; i < n; i += len) {
			let wRe = 1;
			let wIm = 0;
			for (let j = 0; j < halfLen; j++) {
				const uRe = re[i + j];
				const uIm = im[i + j];
				const vRe =
					re[i + j + halfLen] * wRe - im[i + j + halfLen] * wIm;
				const vIm =
					re[i + j + halfLen] * wIm + im[i + j + halfLen] * wRe;
				re[i + j] = uRe + vRe;
				im[i + j] = uIm + vIm;
				re[i + j + halfLen] = uRe - vRe;
				im[i + j + halfLen] = uIm - vIm;
				const nextWRe = wRe * wStepRe - wIm * wStepIm;
				wIm = wRe * wStepIm + wIm * wStepRe;
				wRe = nextWRe;
			}
		}
	}
}

function analyzeSpectrum(
	samples: Float32Array,
	sampleRate: number,
	startSec: number,
	bandHz = 20
): { peakHz: number; outBandRatio: number } {
	const fftSize = 16384;
	const start = Math.min(
		Math.max(0, Math.floor(startSec * sampleRate)),
		Math.max(0, samples.length - fftSize)
	);
	const re = new Float64Array(fftSize);
	const im = new Float64Array(fftSize);
	const copyLen = Math.min(fftSize, samples.length - start);
	for (let i = 0; i < copyLen; i++) {
		const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / fftSize));
		re[i] = samples[start + i] * w;
	}
	radix2Fft(re, im);

	const half = fftSize / 2;
	const mags = new Float64Array(half + 1);
	let peakBin = 1;
	let peakMag = 0;
	let totalEnergy = 0;
	for (let k = 1; k < half; k++) {
		const m = Math.hypot(re[k], im[k]);
		mags[k] = m;
		totalEnergy += m * m;
		if (m > peakMag) {
			peakMag = m;
			peakBin = k;
		}
	}
	let delta = 0;
	if (peakBin > 1 && peakBin < half - 1) {
		const alpha = mags[peakBin - 1];
		const beta = mags[peakBin];
		const gamma = mags[peakBin + 1];
		const denom = alpha - 2 * beta + gamma;
		if (Math.abs(denom) > 1e-12) {
			delta = (0.5 * (alpha - gamma)) / denom;
		}
	}
	const peakHz = ((peakBin + delta) * sampleRate) / fftSize;

	const bandBins = Math.ceil((bandHz * fftSize) / sampleRate);
	const lo = Math.max(1, peakBin - bandBins);
	const hi = Math.min(half - 1, peakBin + bandBins);
	let inBandEnergy = 0;
	for (let k = lo; k <= hi; k++) {
		inBandEnergy += mags[k] * mags[k];
	}
	const outBandRatio =
		totalEnergy > 0
			? Math.max(0, (totalEnergy - inBandEnergy) / totalEnergy)
			: 1;
	return { peakHz, outBandRatio };
}

function envelopeSlopeSkewness(
	samples: Float32Array,
	sampleRate: number,
	startSec: number,
	endSec: number
): number {
	const frameLen = Math.max(1, Math.round(sampleRate * 0.002));
	const start = Math.max(0, Math.floor(startSec * sampleRate));
	const end = Math.min(samples.length, Math.floor(endSec * sampleRate));
	const env: number[] = [];
	for (let i = start; i + frameLen <= end; i += frameLen) {
		let sumSq = 0;
		for (let j = 0; j < frameLen; j++) {
			const x = samples[i + j];
			sumSq += x * x;
		}
		env.push(Math.sqrt(sumSq / frameLen));
	}
	if (env.length < 3) {
		return 0;
	}
	const diffs: number[] = [];
	let mean = 0;
	for (let i = 1; i < env.length; i++) {
		const d = env[i] - env[i - 1];
		diffs.push(d);
		mean += d;
	}
	mean /= diffs.length;
	let m2 = 0;
	let m3 = 0;
	for (let i = 0; i < diffs.length; i++) {
		const c = diffs[i] - mean;
		m2 += c * c;
		m3 += c * c * c;
	}
	m2 /= diffs.length;
	m3 /= diffs.length;
	return m2 > 1e-12 ? m3 / Math.pow(m2, 1.5) : 0;
}

describe("PitchShift", () => {
	BasicTests(PitchShift);
	EffectTests(PitchShift);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const pitchShift = new PitchShift(4).toDestination();
				const osc = new Oscillator()
					.toDestination()
					.connect(pitchShift);
				osc.start(0);
			},
			"pitchShift.wav",
			0.3
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const pitchShift = new PitchShift({
				windowSize: 0.2,
				pitch: 2,
			});
			expect(pitchShift.windowSize).to.be.closeTo(0.2, 0.01);
			expect(pitchShift.pitch).to.be.closeTo(2, 0.01);
			pitchShift.dispose();
		});

		it("can set positive and negative pitches", () => {
			const pitchShift = new PitchShift();
			pitchShift.pitch = 2;
			expect(pitchShift.pitch).to.be.equal(2);
			pitchShift.pitch = -2;
			expect(pitchShift.pitch).to.be.equal(-2);
			pitchShift.pitch = -4.5;
			expect(pitchShift.pitch).to.be.equal(-4.5);
			pitchShift.dispose();
		});

		it("can get/set the options", () => {
			const pitchShift = new PitchShift();
			pitchShift.set({
				windowSize: 0.4,
			});
			expect(pitchShift.get().windowSize).to.be.closeTo(0.4, 0.01);
			pitchShift.dispose();
		});

		it("can set set the feedback and delay times", () => {
			const pitchShift = new PitchShift({
				delayTime: "4n",
				feedback: 0.3,
			});
			expect(pitchShift.delayTime.value).to.be.closeTo(
				pitchShift.toSeconds("4n"),
				0.01
			);
			expect(pitchShift.feedback.value).to.be.closeTo(0.3, 0.01);
			pitchShift.delayTime.value = 0.2;
			expect(pitchShift.delayTime.value).to.be.closeTo(0.2, 0.01);
			pitchShift.dispose();
		});
	});

	context("Pitch shifting", () => {
		it("shifts down by one octave (-12 semitones) in forward time", async () => {
			const sampleRate = 44100;
			const duration = 0.8;
			const octBuffer = await Offline(
				() => {
					const pitchShift = new PitchShift({
						pitch: -12,
						windowSize: 0.1,
					}).toDestination();
					const osc = new Oscillator(440, "sine").connect(pitchShift);
					osc.start(0).stop(duration);
				},
				duration,
				1,
				sampleRate
			);
			const octSpec = analyzeSpectrum(
				octBuffer.toArray()[0],
				sampleRate,
				0.25,
				20
			);
			expect(octSpec.peakHz).to.be.closeTo(220, 10);

			const dirBuffer = await Offline(
				(ctx) => {
					const pitchShift = new PitchShift({
						pitch: -12,
						windowSize: 0.1,
					}).toDestination();
					const len = Math.floor(ctx.sampleRate * duration);
					const raw = ctx.createBuffer(1, len, ctx.sampleRate);
					const ch = raw.getChannelData(0);
					const periodSec = 0.05;
					for (let i = 0; i < len; i++) {
						const t = i / ctx.sampleRate;
						const u = (t % periodSec) / periodSec;
						let env = 0;
						if (u < 0.04) {
							env = u / 0.04;
						} else if (u < 0.6) {
							env = 1 - (u - 0.04) / 0.56;
						}
						ch[i] = env * Math.sin(2 * Math.PI * 1000 * t) * 0.6;
					}
					const player = new Player(raw).connect(pitchShift);
					player.start(0);
				},
				duration,
				1,
				sampleRate
			);
			const envSkew = envelopeSlopeSkewness(
				dirBuffer.toArray()[0],
				sampleRate,
				0.2,
				0.75
			);
			expect(envSkew).to.be.greaterThan(0.2);
		});

		it("shifts small negative intervals accurately without excessive modulation", async () => {
			const sampleRate = 44100;
			const duration = 0.8;
			const buffer = await Offline(
				() => {
					const pitchShift = new PitchShift({
						pitch: -0.01,
						windowSize: 0.1,
					}).toDestination();
					const osc = new Oscillator(440, "sine").connect(pitchShift);
					osc.start(0).stop(duration);
				},
				duration,
				1,
				sampleRate
			);
			const spec = analyzeSpectrum(
				buffer.toArray()[0],
				sampleRate,
				0.25,
				20
			);
			const expectedHz = 440 * Math.pow(2, -0.01 / 12);
			expect(spec.peakHz).to.be.closeTo(expectedHz, 2.5);
			expect(spec.outBandRatio).to.be.lessThan(0.05);
		});

		it("shifts up by one octave (+12 semitones)", async () => {
			const sampleRate = 44100;
			const duration = 0.8;
			const buffer = await Offline(
				() => {
					const pitchShift = new PitchShift({
						pitch: 12,
						windowSize: 0.1,
					}).toDestination();
					const osc = new Oscillator(440, "sine").connect(pitchShift);
					osc.start(0).stop(duration);
				},
				duration,
				1,
				sampleRate
			);
			const spec = analyzeSpectrum(
				buffer.toArray()[0],
				sampleRate,
				0.25,
				20
			);
			expect(spec.peakHz).to.be.closeTo(880, 20);
		});

		it("passes audio cleanly at 0 semitones without modulation", async () => {
			const sampleRate = 44100;
			const duration = 0.8;
			const buffer = await Offline(
				() => {
					const pitchShift = new PitchShift({
						pitch: 0,
						windowSize: 0.1,
					}).toDestination();
					const osc = new Oscillator(440, "sine").connect(pitchShift);
					osc.start(0).stop(duration);
				},
				duration,
				1,
				sampleRate
			);
			const spec = analyzeSpectrum(
				buffer.toArray()[0],
				sampleRate,
				0.25,
				20
			);
			expect(spec.peakHz).to.be.closeTo(440, 2);
			expect(spec.outBandRatio).to.be.lessThan(0.01);
		});
	});
});
