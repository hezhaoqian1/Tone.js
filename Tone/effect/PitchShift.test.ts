import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { Delay } from "../core/context/Delay.js";
import { Seconds, Time } from "../core/type/Units.js";
import { Signal } from "../signal/Signal.js";
import { Player } from "../source/buffer/Player.js";
import { LFO } from "../source/oscillator/LFO.js";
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

function measurePeakFrequency(
	samples: Float32Array,
	sampleRate: number,
	startSec: number,
	endSec: number
): number {
	const start = Math.max(0, Math.floor(startSec * sampleRate));
	const end = Math.min(samples.length, Math.floor(endSec * sampleRate));
	const windowLen = Math.max(0, end - start);
	const fftSize = 16384;
	const re = new Float64Array(fftSize);
	const im = new Float64Array(fftSize);
	const copyLen = Math.min(fftSize, windowLen);
	for (let i = 0; i < copyLen; i++) {
		const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / copyLen));
		re[i] = samples[start + i] * w;
	}
	radix2Fft(re, im);

	const half = fftSize / 2;
	const mags = new Float64Array(half + 1);
	let peakBin = 1;
	let peakMag = 0;
	for (let k = 1; k < half; k++) {
		const m = Math.hypot(re[k], im[k]);
		mags[k] = m;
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
	return ((peakBin + delta) * sampleRate) / fftSize;
}

function computeRms(
	samples: Float32Array,
	sampleRate: number,
	startSec: number,
	endSec: number
): number {
	const start = Math.max(0, Math.floor(startSec * sampleRate));
	const end = Math.min(samples.length, Math.floor(endSec * sampleRate));
	if (end <= start) {
		return 0;
	}
	let sumSq = 0;
	for (let i = start; i < end; i++) {
		sumSq += samples[i] * samples[i];
	}
	return Math.sqrt(sumSq / (end - start));
}

function maxSampleStep(
	samples: Float32Array,
	sampleRate: number,
	startSec: number,
	endSec: number
): number {
	const start = Math.max(1, Math.floor(startSec * sampleRate));
	const end = Math.min(samples.length, Math.floor(endSec * sampleRate));
	let maxStep = 0;
	for (let i = start; i < end; i++) {
		maxStep = Math.max(maxStep, Math.abs(samples[i] - samples[i - 1]));
	}
	return maxStep;
}

interface StartedLfoSnapshot {
	min: number;
	max: number;
	phase: number;
	units: string;
	startTime?: Time;
}

async function renderLookAheadComparison(
	pitch: number,
	windowSize: number,
	duration = 0.2,
	sampleRate = 44100
): Promise<{
	refSamples: Float32Array;
	lookAheadSamples: Float32Array;
	minSetCalls: number;
	maxSetCalls: number;
	signalValueSetCalls: number;
	startedSnapshots: StartedLfoSnapshot[];
	observedPitch: number;
	observedWindowSize: number;
}> {
	const referenceBuffer = await Offline(
		() => {
			const pitchShift = new PitchShift({
				pitch,
				windowSize,
			}).toDestination();
			const osc = new Oscillator(440, "sine").connect(pitchShift);
			osc.start(0).stop(duration);
		},
		duration,
		1,
		sampleRate
	);

	let minSetCalls = -1;
	let maxSetCalls = -1;
	let signalValueSetCalls = -1;
	let observedPitch = NaN;
	let observedWindowSize = NaN;
	const startedSnapshots: StartedLfoSnapshot[] = [];

	const lookAheadBuffer = await Offline(
		(ctx) => {
			ctx.lookAhead = 0.1;
			ctx.now = () => ctx.currentTime + ctx.lookAhead;
			const originalStart = LFO.prototype.start;
			try {
				const minSpy = sinon.spy(LFO.prototype, "min", ["set"]);
				const maxSpy = sinon.spy(LFO.prototype, "max", ["set"]);
				const signalValueSpy = sinon.spy(Signal.prototype, "value", [
					"set",
				]);
				sinon.stub(LFO.prototype, "start").callsFake(function (
					this: LFO,
					time
				) {
					startedSnapshots.push({
						min: this.min,
						max: this.max,
						phase: this.phase,
						units: this.units,
						startTime: time,
					});
					return originalStart.call(this, time);
				});

				const pitchShift = new PitchShift({
					pitch,
					windowSize,
				}).toDestination();
				minSetCalls = minSpy.set.callCount;
				maxSetCalls = maxSpy.set.callCount;
				signalValueSetCalls = signalValueSpy.set.callCount;
				observedPitch = pitchShift.pitch;
				observedWindowSize = pitchShift.windowSize;

				const osc = new Oscillator(440, "sine").connect(pitchShift);
				osc.start(0).stop(duration);
			} finally {
				sinon.restore();
			}
		},
		duration,
		1,
		sampleRate
	);

	return {
		refSamples: referenceBuffer.toArray()[0],
		lookAheadSamples: lookAheadBuffer.toArray()[0],
		minSetCalls,
		maxSetCalls,
		signalValueSetCalls,
		startedSnapshots,
		observedPitch,
		observedWindowSize,
	};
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

		it("rejects invalid windowSize and pitch in constructor without leaking statechange listeners", async () => {
			for (const badWindowSize of [
				0,
				-0.1,
				NaN,
				Infinity,
				-Infinity,
				180,
			]) {
				expect(
					() => new PitchShift({ windowSize: badWindowSize })
				).to.throw(RangeError);
			}
			for (const badPitch of [NaN, Infinity, -Infinity, 12300, 1600]) {
				expect(() => new PitchShift(badPitch)).to.throw(RangeError);
				expect(() => new PitchShift({ pitch: badPitch })).to.throw(
					RangeError
				);
			}

			await Offline(({ transport }) => {
				transport.bpm.value = 0;
				expect(
					() =>
						new PitchShift({
							windowSize: "8n" as unknown as Seconds,
						})
				).to.throw(RangeError);
			}, 0.01);

			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			try {
				await ac.suspend();
				const getStateChangeCount = () =>
					(
						ctx as unknown as {
							_events?: { statechange?: unknown[] };
						}
					)._events?.statechange?.length ?? 0;
				const createDelaySpy = sinon.spy(ctx, "createDelay");
				const createOscillatorSpy = sinon.spy(ctx, "createOscillator");

				expect(getStateChangeCount()).to.equal(0);
				for (const badWindowSize of [
					0,
					-0.1,
					NaN,
					Infinity,
					-Infinity,
					180,
				]) {
					expect(
						() =>
							new PitchShift({
								context: ctx,
								windowSize: badWindowSize,
							})
					).to.throw(RangeError);
					expect(getStateChangeCount()).to.equal(0);
				}
				for (const badPitch of [
					NaN,
					Infinity,
					-Infinity,
					12300,
					1600,
				]) {
					expect(
						() =>
							new PitchShift({
								context: ctx,
								pitch: badPitch,
							})
					).to.throw(RangeError);
					expect(getStateChangeCount()).to.equal(0);
				}

				ctx.transport.bpm.value = 0;
				const baseline = getStateChangeCount();
				expect(
					() =>
						new PitchShift({
							context: ctx,
							windowSize: "8n" as unknown as Seconds,
						})
				).to.throw(RangeError);
				expect(getStateChangeCount()).to.equal(baseline);
				expect(createDelaySpy.callCount).to.equal(0);
				expect(createOscillatorSpy.callCount).to.equal(0);
			} finally {
				sinon.restore();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("rejects invalid windowSize and pitch setters atomically without corrupting internal state", async () => {
			const pitchShift = new PitchShift({
				pitch: 7,
				windowSize: 0.2,
			});
			try {
				const internal = pitchShift as unknown as {
					_lfoA: LFO;
					_lfoB: LFO;
					_frequency: Signal<"frequency">;
				};
				const expectedFrequency =
					(Math.pow(2, 7 / 12) - 1) * (1.2 / 0.2);

				const expectUnchangedPositive = () => {
					expect(pitchShift.pitch).to.equal(7);
					expect(pitchShift.windowSize).to.be.closeTo(0.2, 1e-6);
					expect(internal._lfoA.min).to.be.closeTo(0.2, 1e-6);
					expect(internal._lfoA.max).to.be.closeTo(0, 1e-6);
					expect(internal._lfoB.min).to.be.closeTo(0.2, 1e-6);
					expect(internal._lfoB.max).to.be.closeTo(0, 1e-6);
					expect(internal._frequency.value).to.be.closeTo(
						expectedFrequency,
						1e-6
					);
				};

				expectUnchangedPositive();

				for (const badWindowSize of [
					0,
					-0.1,
					NaN,
					Infinity,
					-Infinity,
					1.1,
					180,
				]) {
					expect(() => {
						pitchShift.windowSize = badWindowSize;
					}).to.throw(RangeError);
					expectUnchangedPositive();
				}

				for (const badPitch of [
					NaN,
					Infinity,
					-Infinity,
					12300,
					1600,
				]) {
					expect(() => {
						pitchShift.pitch = badPitch;
					}).to.throw(RangeError);
					expectUnchangedPositive();
				}

				// Also verify atomicity when starting from a negative pitch
				pitchShift.pitch = -5;
				const expectedNegFrequency =
					(1 - Math.pow(2, -5 / 12)) * (1.2 / 0.2);
				const expectUnchangedNegative = () => {
					expect(pitchShift.pitch).to.equal(-5);
					expect(pitchShift.windowSize).to.be.closeTo(0.2, 1e-6);
					expect(internal._lfoA.min).to.be.closeTo(0, 1e-6);
					expect(internal._lfoA.max).to.be.closeTo(0.2, 1e-6);
					expect(internal._lfoB.min).to.be.closeTo(0, 1e-6);
					expect(internal._lfoB.max).to.be.closeTo(0.2, 1e-6);
					expect(internal._frequency.value).to.be.closeTo(
						expectedNegFrequency,
						1e-6
					);
				};

				expectUnchangedNegative();

				for (const badWindowSize of [0, -0.1, NaN, Infinity, 1.5]) {
					expect(() => {
						pitchShift.windowSize = badWindowSize;
					}).to.throw(RangeError);
					expectUnchangedNegative();
				}
				for (const badPitch of [
					NaN,
					Infinity,
					-Infinity,
					12300,
					1600,
				]) {
					expect(() => {
						pitchShift.pitch = badPitch;
					}).to.throw(RangeError);
					expectUnchangedNegative();
				}
			} finally {
				pitchShift.dispose();
			}

			// Reject cross-parameter frequency overflow on windowSize setter atomically
			const highPitchShift = new PitchShift({
				pitch: 1500,
				windowSize: 1,
			});
			try {
				const internal = highPitchShift as unknown as {
					_lfoA: LFO;
					_lfoB: LFO;
					_frequency: Signal<"frequency">;
				};
				const expectedFreq = (Math.pow(2, 1500 / 12) - 1) * 1.2;
				expect(() => {
					highPitchShift.windowSize = 0.01;
				}).to.throw(RangeError);
				expect(highPitchShift.pitch).to.equal(1500);
				expect(highPitchShift.windowSize).to.be.closeTo(1, 1e-6);
				expect(internal._lfoA.min).to.be.closeTo(1, 1e-6);
				expect(internal._lfoA.max).to.be.closeTo(0, 1e-6);
				expect(internal._lfoB.min).to.be.closeTo(1, 1e-6);
				expect(internal._lfoB.max).to.be.closeTo(0, 1e-6);
				expect(internal._frequency.value).to.be.closeTo(
					expectedFreq,
					expectedFreq * 1e-6
				);
			} finally {
				highPitchShift.dispose();
			}

			// Reject musical duration windowSize at 0 BPM atomically
			await Offline(({ transport }) => {
				const instance = new PitchShift({
					pitch: -12,
					windowSize: 0.25,
				});
				const internal = instance as unknown as {
					_lfoA: LFO;
					_lfoB: LFO;
					_frequency: Signal<"frequency">;
				};
				const expectedFreq = 0.5 * (1.2 / 0.25);
				transport.bpm.value = 0;

				expect(() => {
					instance.windowSize = "8n" as unknown as Seconds;
				}).to.throw(RangeError);
				expect(instance.pitch).to.equal(-12);
				expect(instance.windowSize).to.be.closeTo(0.25, 1e-6);
				expect(internal._lfoA.min).to.be.closeTo(0, 1e-6);
				expect(internal._lfoA.max).to.be.closeTo(0.25, 1e-6);
				expect(internal._lfoB.min).to.be.closeTo(0, 1e-6);
				expect(internal._lfoB.max).to.be.closeTo(0.25, 1e-6);
				expect(internal._frequency.value).to.be.closeTo(
					expectedFreq,
					1e-6
				);
			}, 0.01);
		});

		it("sizes delay lines for windowSize > 1 and rejects windowSize exceeding maxDelay atomically", () => {
			const pitchShift = new PitchShift({
				windowSize: 1.5,
				pitch: 7,
			});
			try {
				const internal = pitchShift as unknown as {
					_delayA: Delay;
					_delayB: Delay;
					_lfoA: LFO;
					_lfoB: LFO;
					_frequency: Signal<"frequency">;
				};
				const expectedFrequency =
					(Math.pow(2, 7 / 12) - 1) * (1.2 / 1.5);

				expect(pitchShift.windowSize).to.be.closeTo(1.5, 1e-6);
				expect(pitchShift.pitch).to.equal(7);
				expect(internal._delayA.maxDelay).to.be.at.least(1.5);
				expect(internal._delayB.maxDelay).to.be.at.least(1.5);
				expect(internal._delayA.delayTime.maxValue).to.be.at.least(1.5);
				expect(internal._delayB.delayTime.maxValue).to.be.at.least(1.5);
				expect(
					internal._delayA.input.delayTime.maxValue
				).to.be.at.least(1.5);
				expect(
					internal._delayB.input.delayTime.maxValue
				).to.be.at.least(1.5);
				expect(internal._lfoA.min).to.be.closeTo(1.5, 1e-6);
				expect(internal._lfoA.max).to.be.closeTo(0, 1e-6);
				expect(internal._lfoB.min).to.be.closeTo(1.5, 1e-6);
				expect(internal._lfoB.max).to.be.closeTo(0, 1e-6);
				expect(internal._frequency.value).to.be.closeTo(
					expectedFrequency,
					1e-6
				);

				// Updating windowSize within (0, maxDelay] succeeds
				pitchShift.windowSize = 1.2;
				expect(pitchShift.windowSize).to.be.closeTo(1.2, 1e-6);
				pitchShift.windowSize = 1.5;
				expect(pitchShift.windowSize).to.be.closeTo(1.5, 1e-6);

				// Exceeding maxDelay throws RangeError atomically
				expect(() => {
					pitchShift.windowSize = 1.6;
				}).to.throw(RangeError);
				expect(pitchShift.windowSize).to.be.closeTo(1.5, 1e-6);
				expect(pitchShift.pitch).to.equal(7);
				expect(internal._lfoA.min).to.be.closeTo(1.5, 1e-6);
				expect(internal._lfoA.max).to.be.closeTo(0, 1e-6);
				expect(internal._lfoB.min).to.be.closeTo(1.5, 1e-6);
				expect(internal._lfoB.max).to.be.closeTo(0, 1e-6);
				expect(internal._frequency.value).to.be.closeTo(
					expectedFrequency,
					1e-6
				);
			} finally {
				pitchShift.dispose();
			}

			// Default windowSize <= 1 keeps maxDelay === 1 and allows up to 1s
			const defaultShift = new PitchShift({ pitch: 7 });
			try {
				const internal = defaultShift as unknown as {
					_delayA: Delay;
					_delayB: Delay;
				};
				expect(internal._delayA.maxDelay).to.equal(1);
				expect(internal._delayB.maxDelay).to.equal(1);
				defaultShift.windowSize = 1;
				expect(defaultShift.windowSize).to.be.closeTo(1, 1e-6);
				expect(() => {
					defaultShift.windowSize = 1.01;
				}).to.throw(RangeError);
				expect(defaultShift.windowSize).to.be.closeTo(1, 1e-6);
			} finally {
				defaultShift.dispose();
			}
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

		it("initializes positive pitch (+12 semitones) immediately under lookAhead without a delay-snap pop", async () => {
			const sampleRate = 44100;
			const result = await renderLookAheadComparison(
				12,
				0.05,
				0.2,
				sampleRate
			);

			expect(result.minSetCalls).to.equal(0);
			expect(result.maxSetCalls).to.equal(0);
			expect(result.signalValueSetCalls).to.equal(0);
			expect(result.observedPitch).to.equal(12);
			expect(result.observedWindowSize).to.be.closeTo(0.05, 1e-6);

			expect(result.startedSnapshots).to.have.lengthOf(3);
			expect(result.startedSnapshots[0].min).to.be.closeTo(0.05, 1e-6);
			expect(result.startedSnapshots[0].max).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[0].phase).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[0].units).to.equal("time");
			expect(result.startedSnapshots[0].startTime).to.equal(0);
			expect(result.startedSnapshots[1].min).to.be.closeTo(0.05, 1e-6);
			expect(result.startedSnapshots[1].max).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[1].phase).to.be.closeTo(180, 1e-6);
			expect(result.startedSnapshots[1].units).to.equal("time");
			expect(result.startedSnapshots[1].startTime).to.equal(0);
			expect(result.startedSnapshots[2].min).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[2].max).to.be.closeTo(1, 1e-6);
			expect(result.startedSnapshots[2].phase).to.be.closeTo(90, 1e-6);
			expect(result.startedSnapshots[2].units).to.equal("normalRange");
			expect(result.startedSnapshots[2].startTime).to.equal(0);

			let maxDiff = 0;
			for (let i = 0; i < result.lookAheadSamples.length; i++) {
				maxDiff = Math.max(
					maxDiff,
					Math.abs(result.lookAheadSamples[i] - result.refSamples[i])
				);
			}
			expect(maxDiff).to.be.lessThan(1e-4);

			expect(
				computeRms(result.lookAheadSamples, sampleRate, 0.025, 0.048)
			).to.be.greaterThan(0.3);
			expect(
				measurePeakFrequency(
					result.lookAheadSamples,
					sampleRate,
					0.03,
					0.095
				)
			).to.be.closeTo(880, 40);

			const refMaxStep = maxSampleStep(
				result.refSamples,
				sampleRate,
				0.095,
				0.105
			);
			const lookAheadMaxStep = maxSampleStep(
				result.lookAheadSamples,
				sampleRate,
				0.095,
				0.105
			);
			expect(Math.abs(lookAheadMaxStep - refMaxStep)).to.be.lessThan(
				1e-4
			);
			expect(lookAheadMaxStep).to.be.lessThan(0.25);
		});

		it("initializes negative pitch (-12 semitones) immediately under lookAhead without a delay-snap pop", async () => {
			const sampleRate = 44100;
			const result = await renderLookAheadComparison(
				-12,
				0.05,
				0.2,
				sampleRate
			);

			expect(result.minSetCalls).to.equal(0);
			expect(result.maxSetCalls).to.equal(0);
			expect(result.signalValueSetCalls).to.equal(0);
			expect(result.observedPitch).to.equal(-12);
			expect(result.observedWindowSize).to.be.closeTo(0.05, 1e-6);

			expect(result.startedSnapshots).to.have.lengthOf(3);
			expect(result.startedSnapshots[0].min).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[0].max).to.be.closeTo(0.05, 1e-6);
			expect(result.startedSnapshots[0].phase).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[0].units).to.equal("time");
			expect(result.startedSnapshots[0].startTime).to.equal(0);
			expect(result.startedSnapshots[1].min).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[1].max).to.be.closeTo(0.05, 1e-6);
			expect(result.startedSnapshots[1].phase).to.be.closeTo(180, 1e-6);
			expect(result.startedSnapshots[1].units).to.equal("time");
			expect(result.startedSnapshots[1].startTime).to.equal(0);
			expect(result.startedSnapshots[2].min).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[2].max).to.be.closeTo(1, 1e-6);
			expect(result.startedSnapshots[2].phase).to.be.closeTo(90, 1e-6);
			expect(result.startedSnapshots[2].units).to.equal("normalRange");
			expect(result.startedSnapshots[2].startTime).to.equal(0);

			let maxDiff = 0;
			for (let i = 0; i < result.lookAheadSamples.length; i++) {
				maxDiff = Math.max(
					maxDiff,
					Math.abs(result.lookAheadSamples[i] - result.refSamples[i])
				);
			}
			expect(maxDiff).to.be.lessThan(1e-4);

			expect(
				computeRms(result.lookAheadSamples, sampleRate, 0.025, 0.048)
			).to.be.greaterThan(0.3);
			expect(
				measurePeakFrequency(
					result.lookAheadSamples,
					sampleRate,
					0.03,
					0.095
				)
			).to.be.closeTo(220, 25);

			const refMaxStep = maxSampleStep(
				result.refSamples,
				sampleRate,
				0.095,
				0.105
			);
			const lookAheadMaxStep = maxSampleStep(
				result.lookAheadSamples,
				sampleRate,
				0.095,
				0.105
			);
			expect(Math.abs(lookAheadMaxStep - refMaxStep)).to.be.lessThan(
				1e-4
			);
			expect(lookAheadMaxStep).to.be.lessThan(0.1);
		});

		it("initializes zero pitch (0 semitones) with custom windowSize immediately under lookAhead without a delay-snap pop", async () => {
			const sampleRate = 44100;
			const result = await renderLookAheadComparison(
				0,
				0.05,
				0.2,
				sampleRate
			);

			expect(result.minSetCalls).to.equal(0);
			expect(result.maxSetCalls).to.equal(0);
			expect(result.signalValueSetCalls).to.equal(0);
			expect(result.observedPitch).to.equal(0);
			expect(result.observedWindowSize).to.be.closeTo(0.05, 1e-6);

			expect(result.startedSnapshots).to.have.lengthOf(3);
			expect(result.startedSnapshots[0].min).to.be.closeTo(0.05, 1e-6);
			expect(result.startedSnapshots[0].max).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[0].phase).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[0].units).to.equal("time");
			expect(result.startedSnapshots[0].startTime).to.equal(0);
			expect(result.startedSnapshots[1].min).to.be.closeTo(0.05, 1e-6);
			expect(result.startedSnapshots[1].max).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[1].phase).to.be.closeTo(180, 1e-6);
			expect(result.startedSnapshots[1].units).to.equal("time");
			expect(result.startedSnapshots[1].startTime).to.equal(0);
			expect(result.startedSnapshots[2].min).to.be.closeTo(0, 1e-6);
			expect(result.startedSnapshots[2].max).to.be.closeTo(1, 1e-6);
			expect(result.startedSnapshots[2].phase).to.be.closeTo(90, 1e-6);
			expect(result.startedSnapshots[2].units).to.equal("normalRange");
			expect(result.startedSnapshots[2].startTime).to.equal(0);

			let maxDiff = 0;
			for (let i = 0; i < result.lookAheadSamples.length; i++) {
				maxDiff = Math.max(
					maxDiff,
					Math.abs(result.lookAheadSamples[i] - result.refSamples[i])
				);
			}
			expect(maxDiff).to.be.lessThan(1e-4);

			expect(
				computeRms(result.lookAheadSamples, sampleRate, 0.03, 0.048)
			).to.be.greaterThan(0.4);
			expect(
				measurePeakFrequency(
					result.lookAheadSamples,
					sampleRate,
					0.03,
					0.095
				)
			).to.be.closeTo(440, 15);

			const refMaxStep = maxSampleStep(
				result.refSamples,
				sampleRate,
				0.095,
				0.105
			);
			const lookAheadMaxStep = maxSampleStep(
				result.lookAheadSamples,
				sampleRate,
				0.095,
				0.105
			);
			expect(Math.abs(lookAheadMaxStep - refMaxStep)).to.be.lessThan(
				1e-4
			);
			expect(lookAheadMaxStep).to.be.lessThan(0.1);
		});
	});
});
