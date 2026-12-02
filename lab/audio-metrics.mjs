export const FFT_SIZE = 4096;
export const HOP_SIZE = 2048;
export const SLICE_COUNT = 32;
export const SPECTRUM_BINS = 64;
export const MONO_WAVEFORM_POINTS = 512;
export const CHANNEL_WAVEFORM_POINTS = 256;
export const PCM_QUANT_SCALE = 1e5;

export const FREQUENCY_BANDS = [
	{ name: "subBass", lowHz: 20, highHz: 60 },
	{ name: "bass", lowHz: 60, highHz: 160 },
	{ name: "lowMid", lowHz: 160, highHz: 400 },
	{ name: "mid", lowHz: 400, highHz: 1000 },
	{ name: "upperMid", lowHz: 1000, highHz: 2500 },
	{ name: "presence", lowHz: 2500, highHz: 6000 },
	{ name: "brilliance", lowHz: 6000, highHz: 12000 },
	{ name: "air", lowHz: 12000, highHz: 22050 },
];

export const DEFAULT_TOLERANCES = {
	rmsAbs: 1e-5,
	peakAbs: 1e-5,
	dcOffsetAbs: 1e-5,
	sliceRmsAbs: 1e-4,
	slicePeakAbs: 1e-4,
	waveformRmsAbs: 1e-4,
	waveformMaxAbs: 2e-4,
	bandEnergyAbs: 1e-4,
	spectrum64Abs: 1e-4,
	spectralCentroidRel: 1e-3,
	spectralCentroidMinHz: 1.0,
	spectralBandwidthRel: 1e-3,
	spectralBandwidthMinHz: 1.0,
	stereoDiffRmsAbs: 1e-5,
	peakIndexSamples: 2,
	zeroCrossingsRel: 2e-3,
	zeroCrossingsMinCount: 2,
};

export const STOCHASTIC_DRAWS = 16;

export const DEFAULT_STOCHASTIC_TOLERANCES = {
	draws: STOCHASTIC_DRAWS,
	minRms: 0.004,
	minPeak: 0.05,
	rmsRel: 0.25,
	peakRel: 0.3,
	spectralCentroidRel: 0.2,
	spectralBandwidthRel: 0.25,
	preAttackSilenceMaxRms: 1e-6,
	decayMaxTailToPeakRatio: 0.25,
};

const HANN_WINDOW = (() => {
	const w = new Float64Array(FFT_SIZE);
	// Periodic Hann window for exact DFT coherent gain of 0.5
	for (let i = 0; i < FFT_SIZE; i++) {
		w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / FFT_SIZE));
	}
	return w;
})();

/**
 * In-place iterative radix-2 Cooley-Tukey FFT.
 */
export function radix2Fft(re, im) {
	const n = re.length;
	if ((n & (n - 1)) !== 0 || n === 0) {
		throw new Error(`FFT length must be a positive power of 2, got ${n}`);
	}

	let j = 0;
	for (let i = 1; i < n; i++) {
		let bit = n >> 1;
		while ((j & bit) !== 0) {
			j ^= bit;
			bit >>= 1;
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

	for (let size = 2; size <= n; size <<= 1) {
		const half = size >> 1;
		const angleStep = (-2 * Math.PI) / size;
		const wStepRe = Math.cos(angleStep);
		const wStepIm = Math.sin(angleStep);

		for (let start = 0; start < n; start += size) {
			let wRe = 1;
			let wIm = 0;
			for (let k = 0; k < half; k++) {
				const evenIdx = start + k;
				const oddIdx = evenIdx + half;
				const tRe = wRe * re[oddIdx] - wIm * im[oddIdx];
				const tIm = wRe * im[oddIdx] + wIm * re[oddIdx];
				re[oddIdx] = re[evenIdx] - tRe;
				im[oddIdx] = im[evenIdx] - tIm;
				re[evenIdx] += tRe;
				im[evenIdx] += tIm;
				const nextWRe = wRe * wStepRe - wIm * wStepIm;
				wIm = wRe * wStepIm + wIm * wStepRe;
				wRe = nextWRe;
			}
		}
	}
}

/**
 * Compute Welch-averaged single-sided magnitude spectrum with a Hann window.
 */
export function computeSpectralMetrics(samples, sampleRate) {
	const length = samples.length;
	const halfBins = FFT_SIZE / 2;
	const avgMag = new Float64Array(halfBins + 1);
	const re = new Float64Array(FFT_SIZE);
	const im = new Float64Array(FFT_SIZE);

	const offsets = [];
	if (length <= FFT_SIZE) {
		offsets.push(0);
	} else {
		for (let offset = 0; offset + FFT_SIZE <= length; offset += HOP_SIZE) {
			offsets.push(offset);
		}
		const lastOffset = length - FFT_SIZE;
		if (offsets[offsets.length - 1] !== lastOffset) {
			offsets.push(lastOffset);
		}
	}

	// Hann window coherent gain is 0.5; single-sided scale is 2 / (N * 0.5) = 4 / N
	const scaleInterior = 4 / FFT_SIZE;
	const scaleEdge = 2 / FFT_SIZE;

	for (let f = 0; f < offsets.length; f++) {
		const offset = offsets[f];
		re.fill(0);
		im.fill(0);
		const copyLen = Math.min(FFT_SIZE, length - offset);
		for (let i = 0; i < copyLen; i++) {
			re[i] = samples[offset + i] * HANN_WINDOW[i];
		}
		radix2Fft(re, im);

		avgMag[0] += Math.hypot(re[0], im[0]) * scaleEdge;
		for (let k = 1; k < halfBins; k++) {
			avgMag[k] += Math.hypot(re[k], im[k]) * scaleInterior;
		}
		avgMag[halfBins] += Math.hypot(re[halfBins], im[halfBins]) * scaleEdge;
	}

	const invFrames = 1 / offsets.length;
	for (let k = 0; k <= halfBins; k++) {
		avgMag[k] *= invFrames;
	}

	const binHz = sampleRate / FFT_SIZE;
	let magSum = 0;
	let weightedFreqSum = 0;
	for (let k = 1; k <= halfBins; k++) {
		const m = avgMag[k];
		magSum += m;
		weightedFreqSum += k * binHz * m;
	}

	const spectralCentroid = magSum > 1e-12 ? weightedFreqSum / magSum : 0;
	let varianceSum = 0;
	if (magSum > 1e-12) {
		for (let k = 1; k <= halfBins; k++) {
			const diff = k * binHz - spectralCentroid;
			varianceSum += diff * diff * avgMag[k];
		}
	}
	const spectralBandwidth = magSum > 1e-12 ? Math.sqrt(varianceSum / magSum) : 0;

	const bandEnergies = FREQUENCY_BANDS.map((band, bandIndex) => {
		let sumSq = 0;
		const isLast = bandIndex === FREQUENCY_BANDS.length - 1;
		for (let k = 1; k <= halfBins; k++) {
			const freq = k * binHz;
			if (
				freq >= band.lowHz &&
				(isLast ? freq <= band.highHz : freq < band.highHz)
			) {
				sumSq += avgMag[k] * avgMag[k];
			}
		}
		return Math.sqrt(sumSq);
	});

	const binsPerGroup = halfBins / SPECTRUM_BINS;
	const spectrum64 = new Array(SPECTRUM_BINS);
	for (let g = 0; g < SPECTRUM_BINS; g++) {
		const startBin = Math.floor(g * binsPerGroup);
		const endBin = Math.floor((g + 1) * binsPerGroup);
		let sum = 0;
		for (let k = startBin; k < endBin; k++) {
			sum += avgMag[k];
		}
		spectrum64[g] = sum / Math.max(1, endBin - startBin);
	}

	return {
		spectralCentroid,
		spectralBandwidth,
		bandEnergies,
		spectrum64,
	};
}

/**
 * Compute SHA-256 hex digest of quantized little-endian Int32 PCM samples.
 */
export async function computeQuantizedPcmSha256(samples) {
	const buffer = new ArrayBuffer(samples.length * 4);
	const view = new DataView(buffer);
	for (let i = 0; i < samples.length; i++) {
		const clamped = Math.max(-10, Math.min(10, samples[i]));
		const quantized = Math.round(clamped * PCM_QUANT_SCALE);
		view.setInt32(i * 4, quantized, true);
	}
	const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
	const bytes = new Uint8Array(digest);
	let hex = "";
	for (let i = 0; i < bytes.length; i++) {
		hex += bytes[i].toString(16).padStart(2, "0");
	}
	return hex;
}

/**
 * Extract evenly strided raw float samples from a channel.
 */
export function extractStridedWaveform(samples, pointCount) {
	const length = samples.length;
	if (length === 0) {
		return [];
	}
	const count = Math.min(pointCount, length);
	const out = new Array(count);
	if (count === 1) {
		out[0] = samples[0];
		return out;
	}
	for (let i = 0; i < count; i++) {
		const idx = Math.floor((i * (length - 1)) / (count - 1));
		out[i] = samples[idx];
	}
	return out;
}

/**
 * Compute time-domain metrics for a single channel Float32Array/Float64Array.
 */
export async function computeChannelMetrics(samples, waveformPoints) {
	const length = samples.length;
	let sum = 0;
	let sumSq = 0;
	let peak = 0;
	let peakIndex = 0;
	let zeroCrossings = 0;
	let lastSign = 0;

	for (let i = 0; i < length; i++) {
		const x = samples[i];
		sum += x;
		sumSq += x * x;
		const ax = Math.abs(x);
		if (ax > peak) {
			peak = ax;
			peakIndex = i;
		}
		if (x > 0) {
			if (lastSign < 0) {
				zeroCrossings++;
			}
			lastSign = 1;
		} else if (x < 0) {
			if (lastSign > 0) {
				zeroCrossings++;
			}
			lastSign = -1;
		}
	}

	const sliceRms = new Array(SLICE_COUNT);
	const slicePeak = new Array(SLICE_COUNT);
	for (let s = 0; s < SLICE_COUNT; s++) {
		const start = Math.floor((s * length) / SLICE_COUNT);
		const end = Math.floor(((s + 1) * length) / SLICE_COUNT);
		let sSumSq = 0;
		let sPeak = 0;
		for (let i = start; i < end; i++) {
			const x = samples[i];
			sSumSq += x * x;
			const ax = Math.abs(x);
			if (ax > sPeak) {
				sPeak = ax;
			}
		}
		const count = Math.max(1, end - start);
		sliceRms[s] = Math.sqrt(sSumSq / count);
		slicePeak[s] = sPeak;
	}

	const waveform = extractStridedWaveform(samples, waveformPoints);
	const pcmSha256 = await computeQuantizedPcmSha256(samples);

	return {
		rms: length > 0 ? Math.sqrt(sumSq / length) : 0,
		peak,
		peakIndex,
		dcOffset: length > 0 ? sum / length : 0,
		zeroCrossings,
		sliceRms,
		slicePeak,
		waveform,
		pcmSha256,
	};
}

/**
 * Compute full per-channel and combined metrics for an array of channel Float32Arrays.
 */
export async function computeBufferMetrics(channelArrays, sampleRate) {
	const channels = channelArrays.length;
	if (channels === 0) {
		throw new Error("Audio buffer has zero channels");
	}
	const length = channelArrays[0].length;
	for (let ch = 1; ch < channels; ch++) {
		if (channelArrays[ch].length !== length) {
			throw new Error("Mismatched channel lengths in audio buffer");
		}
	}

	let hasNonFinite = false;
	for (let ch = 0; ch < channels; ch++) {
		const arr = channelArrays[ch];
		for (let i = 0; i < length; i++) {
			if (!Number.isFinite(arr[i])) {
				hasNonFinite = true;
				break;
			}
		}
		if (hasNonFinite) {
			break;
		}
	}
	if (hasNonFinite) {
		throw new Error("Rendered audio buffer contains NaN or Infinity samples");
	}

	// Only populate per-channel metrics for multi-channel buffers; mono channel 0
	// is identical to `combined`, avoiding redundant baseline serialization.
	const channelMetrics = [];
	if (channels > 1) {
		for (let ch = 0; ch < channels; ch++) {
			channelMetrics.push(
				await computeChannelMetrics(channelArrays[ch], CHANNEL_WAVEFORM_POINTS)
			);
		}
	}

	let monoSamples;
	if (channels === 1) {
		monoSamples = channelArrays[0];
	} else {
		monoSamples = new Float32Array(length);
		const invChannels = 1 / channels;
		for (let i = 0; i < length; i++) {
			let acc = 0;
			for (let ch = 0; ch < channels; ch++) {
				acc += channelArrays[ch][i];
			}
			monoSamples[i] = acc * invChannels;
		}
	}

	let stereoDifferenceRms = 0;
	if (channels === 2) {
		const left = channelArrays[0];
		const right = channelArrays[1];
		let diffSq = 0;
		for (let i = 0; i < length; i++) {
			const d = 0.5 * (left[i] - right[i]);
			diffSq += d * d;
		}
		stereoDifferenceRms = length > 0 ? Math.sqrt(diffSq / length) : 0;
	}

	const monoTime = await computeChannelMetrics(
		monoSamples,
		MONO_WAVEFORM_POINTS
	);
	const spectral = computeSpectralMetrics(monoSamples, sampleRate);

	return {
		sampleRate,
		channels,
		length,
		duration: length / sampleRate,
		stereoDifferenceRms,
		combined: {
			rms: monoTime.rms,
			peak: monoTime.peak,
			peakIndex: monoTime.peakIndex,
			dcOffset: monoTime.dcOffset,
			zeroCrossings: monoTime.zeroCrossings,
			sliceRms: monoTime.sliceRms,
			slicePeak: monoTime.slicePeak,
			waveform: monoTime.waveform,
			pcmSha256: monoTime.pcmSha256,
			spectralCentroid: spectral.spectralCentroid,
			spectralBandwidth: spectral.spectralBandwidth,
			bandEnergies: spectral.bandEnergies,
			spectrum64: spectral.spectrum64,
		},
		channelMetrics,
	};
}

function averageArrays(arrays) {
	const count = arrays.length;
	const len = arrays[0].length;
	const out = new Array(len);
	for (let i = 0; i < len; i++) {
		let sum = 0;
		for (let d = 0; d < count; d++) {
			sum += arrays[d][i];
		}
		out[i] = sum / count;
	}
	return out;
}

/**
 * Compute an internally consistent statistical average across multiple stochastic draws.
 * Omits single-run sample-exact fields (`waveform`, `pcmSha256`, `peakIndex`) so all
 * retained envelope, spectral, and per-channel summaries remain mutually consistent.
 */
export function averageStochasticMetrics(metricsList) {
	if (metricsList.length === 0) {
		throw new Error("averageStochasticMetrics requires at least one draw");
	}
	const first = metricsList[0];
	const count = metricsList.length;
	const meanScalar = (getter) =>
		metricsList.reduce((acc, item) => acc + getter(item), 0) / count;

	const channelMetrics = first.channelMetrics.map((_, chIdx) => ({
		rms: meanScalar((m) => m.channelMetrics[chIdx].rms),
		peak: meanScalar((m) => m.channelMetrics[chIdx].peak),
		dcOffset: meanScalar((m) => m.channelMetrics[chIdx].dcOffset),
		zeroCrossings: Math.round(
			meanScalar((m) => m.channelMetrics[chIdx].zeroCrossings)
		),
		sliceRms: averageArrays(
			metricsList.map((m) => m.channelMetrics[chIdx].sliceRms)
		),
		slicePeak: averageArrays(
			metricsList.map((m) => m.channelMetrics[chIdx].slicePeak)
		),
	}));

	return {
		sampleRate: first.sampleRate,
		channels: first.channels,
		length: first.length,
		duration: first.duration,
		stereoDifferenceRms: meanScalar((m) => m.stereoDifferenceRms),
		stochasticDraws: count,
		combined: {
			rms: meanScalar((m) => m.combined.rms),
			peak: meanScalar((m) => m.combined.peak),
			dcOffset: meanScalar((m) => m.combined.dcOffset),
			zeroCrossings: Math.round(
				meanScalar((m) => m.combined.zeroCrossings)
			),
			sliceRms: averageArrays(metricsList.map((m) => m.combined.sliceRms)),
			slicePeak: averageArrays(metricsList.map((m) => m.combined.slicePeak)),
			spectralCentroid: meanScalar((m) => m.combined.spectralCentroid),
			spectralBandwidth: meanScalar((m) => m.combined.spectralBandwidth),
			bandEnergies: averageArrays(
				metricsList.map((m) => m.combined.bandEnergies)
			),
			spectrum64: averageArrays(metricsList.map((m) => m.combined.spectrum64)),
		},
		channelMetrics,
	};
}

function roundNumber(value, decimals) {
	const factor = Math.pow(10, decimals);
	const rounded = Math.round(value * factor) / factor;
	return Object.is(rounded, -0) ? 0 : rounded;
}

function roundArray(arr, decimals) {
	return arr.map((v) => roundNumber(v, decimals));
}

function roundChannelMetrics(ch, includeSha = true) {
	const out = {
		rms: roundNumber(ch.rms, 8),
		peak: roundNumber(ch.peak, 8),
		dcOffset: roundNumber(ch.dcOffset, 8),
		zeroCrossings: ch.zeroCrossings,
		sliceRms: roundArray(ch.sliceRms, 7),
		slicePeak: roundArray(ch.slicePeak, 7),
	};
	if (ch.peakIndex !== undefined) {
		out.peakIndex = ch.peakIndex;
	}
	if (ch.waveform !== undefined) {
		out.waveform = roundArray(ch.waveform, 7);
	}
	if (includeSha && ch.pcmSha256 !== undefined) {
		out.pcmSha256 = ch.pcmSha256;
	}
	return out;
}

/**
 * Round floats cleanly for compact, readable JSON baseline storage.
 */
export function roundMetricsForBaseline(metrics, options = {}) {
	const includeSha = options.includeSha !== false;
	const combined = {
		rms: roundNumber(metrics.combined.rms, 8),
		peak: roundNumber(metrics.combined.peak, 8),
		dcOffset: roundNumber(metrics.combined.dcOffset, 8),
		zeroCrossings: metrics.combined.zeroCrossings,
		sliceRms: roundArray(metrics.combined.sliceRms, 7),
		slicePeak: roundArray(metrics.combined.slicePeak, 7),
		spectralCentroid: roundNumber(metrics.combined.spectralCentroid, 4),
		spectralBandwidth: roundNumber(metrics.combined.spectralBandwidth, 4),
		bandEnergies: roundArray(metrics.combined.bandEnergies, 7),
		spectrum64: roundArray(metrics.combined.spectrum64, 7),
	};
	if (metrics.combined.peakIndex !== undefined) {
		combined.peakIndex = metrics.combined.peakIndex;
	}
	if (metrics.combined.waveform !== undefined) {
		combined.waveform = roundArray(metrics.combined.waveform, 7);
	}
	if (includeSha && metrics.combined.pcmSha256 !== undefined) {
		combined.pcmSha256 = metrics.combined.pcmSha256;
	}

	const out = {
		sampleRate: metrics.sampleRate,
		channels: metrics.channels,
		length: metrics.length,
		duration: roundNumber(metrics.duration, 8),
		stereoDifferenceRms: roundNumber(metrics.stereoDifferenceRms, 8),
	};
	if (metrics.stochasticDraws !== undefined) {
		out.stochasticDraws = metrics.stochasticDraws;
	}
	out.combined = combined;
	out.channelMetrics = metrics.channelMetrics.map((ch) =>
		roundChannelMetrics(ch, includeSha)
	);
	return out;
}

function maxArrayAbsDiff(a, b) {
	if (a.length !== b.length) {
		return Infinity;
	}
	let maxDiff = 0;
	for (let i = 0; i < a.length; i++) {
		const d = Math.abs(a[i] - b[i]);
		if (d > maxDiff) {
			maxDiff = d;
		}
	}
	return maxDiff;
}

function arrayRmsAndMaxDiff(a, b) {
	if (a.length !== b.length) {
		return { rmsError: Infinity, maxAbsDiff: Infinity };
	}
	if (a.length === 0) {
		return { rmsError: 0, maxAbsDiff: 0 };
	}
	let sumSq = 0;
	let maxAbsDiff = 0;
	for (let i = 0; i < a.length; i++) {
		const d = Math.abs(a[i] - b[i]);
		sumSq += d * d;
		if (d > maxAbsDiff) {
			maxAbsDiff = d;
		}
	}
	return {
		rmsError: Math.sqrt(sumSq / a.length),
		maxAbsDiff,
	};
}

/**
 * Compare two runs for determinism check during --record.
 */
export function compareDeterminism(run1, run2) {
	if (
		run1.sampleRate !== run2.sampleRate ||
		run1.channels !== run2.channels ||
		run1.length !== run2.length
	) {
		return {
			passed: false,
			exactShaMatch: false,
			maxRmsDiff: Infinity,
			maxPeakDiff: Infinity,
			maxSliceRmsDiff: Infinity,
			maxWaveformRmsDiff: Infinity,
			maxWaveformAbsDiff: Infinity,
			maxSpectrumDiff: Infinity,
		};
	}

	let maxRmsDiff = Math.abs(run1.combined.rms - run2.combined.rms);
	let maxPeakDiff = Math.abs(run1.combined.peak - run2.combined.peak);
	let maxSliceRmsDiff = maxArrayAbsDiff(
		run1.combined.sliceRms,
		run2.combined.sliceRms
	);
	const combinedWave = arrayRmsAndMaxDiff(
		run1.combined.waveform,
		run2.combined.waveform
	);
	let maxWaveformRmsDiff = combinedWave.rmsError;
	let maxWaveformAbsDiff = combinedWave.maxAbsDiff;
	let exactShaMatch = run1.combined.pcmSha256 === run2.combined.pcmSha256;

	const detChannelCount = Math.min(
		run1.channelMetrics.length,
		run2.channelMetrics.length
	);
	for (let ch = 0; ch < detChannelCount; ch++) {
		const c1 = run1.channelMetrics[ch];
		const c2 = run2.channelMetrics[ch];
		maxRmsDiff = Math.max(maxRmsDiff, Math.abs(c1.rms - c2.rms));
		maxPeakDiff = Math.max(maxPeakDiff, Math.abs(c1.peak - c2.peak));
		maxSliceRmsDiff = Math.max(
			maxSliceRmsDiff,
			maxArrayAbsDiff(c1.sliceRms, c2.sliceRms)
		);
		const wDiff = arrayRmsAndMaxDiff(c1.waveform, c2.waveform);
		maxWaveformRmsDiff = Math.max(maxWaveformRmsDiff, wDiff.rmsError);
		maxWaveformAbsDiff = Math.max(maxWaveformAbsDiff, wDiff.maxAbsDiff);
		exactShaMatch = exactShaMatch && c1.pcmSha256 === c2.pcmSha256;
	}

	const maxSpectrumDiff = Math.max(
		maxArrayAbsDiff(run1.combined.bandEnergies, run2.combined.bandEnergies),
		maxArrayAbsDiff(run1.combined.spectrum64, run2.combined.spectrum64)
	);

	// Allow IEEE-754 Float32 ULP-level variation (~1e-7 to ~5e-6) caused by
	// non-associative parallel fan-in summation order in Blink's AudioNodeInput
	// (3+ parallel nodes such as PolySynth, MetalSynth, EQ3, Freeverb), while
	// still rejecting any genuine non-determinism by 3+ orders of magnitude.
	const passed =
		maxRmsDiff <= 1e-6 &&
		maxPeakDiff <= 1e-5 &&
		maxSliceRmsDiff <= 5e-6 &&
		maxWaveformAbsDiff <= 2e-5 &&
		maxSpectrumDiff <= 5e-6;

	return {
		passed,
		exactShaMatch,
		maxRmsDiff,
		maxPeakDiff,
		maxSliceRmsDiff,
		maxWaveformRmsDiff,
		maxWaveformAbsDiff,
		maxSpectrumDiff,
	};
}

/**
 * Compare rendered metrics against a stored baseline entry.
 */
export function compareCaseMetrics(actual, expected, options = {}) {
	const deterministic = options.deterministic !== false;
	const failures = [];

	if (actual.sampleRate !== expected.sampleRate) {
		failures.push(
			`sampleRate mismatch: actual=${actual.sampleRate} expected=${expected.sampleRate}`
		);
	}
	if (actual.channels !== expected.channels) {
		failures.push(
			`channels mismatch: actual=${actual.channels} expected=${expected.channels}`
		);
	}
	if (actual.length !== expected.length) {
		failures.push(
			`length mismatch: actual=${actual.length} expected=${expected.length}`
		);
	}

	if (!deterministic) {
		const tol = Object.assign(
			{},
			DEFAULT_STOCHASTIC_TOLERANCES,
			options.stochasticTolerances || {}
		);
		const rmsDiff = Math.abs(actual.combined.rms - expected.combined.rms);
		const rmsRel =
			expected.combined.rms > 1e-9 ? rmsDiff / expected.combined.rms : rmsDiff;
		const peakDiff = Math.abs(actual.combined.peak - expected.combined.peak);
		const peakRel =
			expected.combined.peak > 1e-9
				? peakDiff / expected.combined.peak
				: peakDiff;
		const centroidDiff = Math.abs(
			actual.combined.spectralCentroid - expected.combined.spectralCentroid
		);
		const centroidRel =
			expected.combined.spectralCentroid > 1e-6
				? centroidDiff / expected.combined.spectralCentroid
				: centroidDiff;
		const bandwidthDiff = Math.abs(
			actual.combined.spectralBandwidth - expected.combined.spectralBandwidth
		);
		const bandwidthRel =
			expected.combined.spectralBandwidth > 1e-6
				? bandwidthDiff / expected.combined.spectralBandwidth
				: bandwidthDiff;

		if (actual.combined.rms < tol.minRms) {
			failures.push(
				`stochastic signal too quiet: rms=${actual.combined.rms.toFixed(6)} < ${tol.minRms}`
			);
		}
		if (actual.combined.peak < tol.minPeak) {
			failures.push(
				`stochastic peak too low: peak=${actual.combined.peak.toFixed(6)} < ${tol.minPeak}`
			);
		}
		if (rmsRel > tol.rmsRel) {
			failures.push(
				`stochastic rms rel diff ${(rmsRel * 100).toFixed(2)}% > ${(tol.rmsRel * 100).toFixed(1)}%`
			);
		}
		if (peakRel > tol.peakRel) {
			failures.push(
				`stochastic peak rel diff ${(peakRel * 100).toFixed(2)}% > ${(tol.peakRel * 100).toFixed(1)}%`
			);
		}
		if (centroidRel > tol.spectralCentroidRel) {
			failures.push(
				`stochastic centroid rel diff ${(centroidRel * 100).toFixed(2)}% > ${(tol.spectralCentroidRel * 100).toFixed(1)}%`
			);
		}
		if (bandwidthRel > tol.spectralBandwidthRel) {
			failures.push(
				`stochastic bandwidth rel diff ${(bandwidthRel * 100).toFixed(2)}% > ${(tol.spectralBandwidthRel * 100).toFixed(1)}%`
			);
		}
		// Pre-attack silence: any leading slice expected to be silent must stay silent
		if (
			expected.combined.sliceRms.length === SLICE_COUNT &&
			actual.combined.sliceRms.length === SLICE_COUNT
		) {
			for (let s = 0; s < SLICE_COUNT; s++) {
				if (expected.combined.sliceRms[s] > 1e-7) {
					break;
				}
				if (actual.combined.sliceRms[s] > tol.preAttackSilenceMaxRms) {
					failures.push(
						`stochastic pre-attack slice[${s}] not silent: rms=${actual.combined.sliceRms[s].toExponential(2)} > ${tol.preAttackSilenceMaxRms}`
					);
				}
			}

			// Genuine post-attack decay: locate attack peak slice, confirm strong
			// attenuation into mid-decay and release tail.
			let peakSliceIdx = 0;
			let peakSliceVal = -1;
			const searchEnd = Math.floor(SLICE_COUNT / 2);
			for (let s = 0; s < searchEnd; s++) {
				if (actual.combined.sliceRms[s] > peakSliceVal) {
					peakSliceVal = actual.combined.sliceRms[s];
					peakSliceIdx = s;
				}
			}
			const midStart = Math.min(SLICE_COUNT - 5, peakSliceIdx + 1);
			const midEnd = Math.min(SLICE_COUNT - 4, peakSliceIdx + 7);
			const midSlices = actual.combined.sliceRms.slice(midStart, midEnd);
			const midMeanSlice =
				midSlices.length > 0
					? midSlices.reduce((acc, v) => acc + v, 0) / midSlices.length
					: peakSliceVal;
			const tailMeanSlice =
				actual.combined.sliceRms
					.slice(SLICE_COUNT - 4)
					.reduce((acc, v) => acc + v, 0) / 4;

			if (peakSliceVal < tol.minRms) {
				failures.push(
					`stochastic attack peak slice too quiet: slice[${peakSliceIdx}]=${peakSliceVal.toFixed(5)} < ${tol.minRms}`
				);
			} else if (
				tailMeanSlice > peakSliceVal * tol.decayMaxTailToPeakRatio ||
				tailMeanSlice >= midMeanSlice
			) {
				failures.push(
					`stochastic envelope did not decay cleanly: peakSlice[${peakSliceIdx}]=${peakSliceVal.toFixed(5)}, midMean=${midMeanSlice.toFixed(5)}, tailMean=${tailMeanSlice.toFixed(5)}`
				);
			}
		}

		const hasWaveforms =
			Array.isArray(actual.combined.waveform) &&
			Array.isArray(expected.combined.waveform);
		const waveStats = hasWaveforms
			? arrayRmsAndMaxDiff(actual.combined.waveform, expected.combined.waveform)
			: { rmsError: 0, maxAbsDiff: 0 };

		return {
			passed: failures.length === 0,
			failures,
			stats: {
				rmsDiff,
				peakDiff,
				dcOffsetDiff: Math.abs(
					actual.combined.dcOffset - expected.combined.dcOffset
				),
				maxSliceRmsDiff: maxArrayAbsDiff(
					actual.combined.sliceRms,
					expected.combined.sliceRms
				),
				maxSlicePeakDiff: maxArrayAbsDiff(
					actual.combined.slicePeak,
					expected.combined.slicePeak
				),
				waveformRmsError: waveStats.rmsError,
				waveformMaxAbsDiff: waveStats.maxAbsDiff,
				maxBandEnergyDiff: maxArrayAbsDiff(
					actual.combined.bandEnergies,
					expected.combined.bandEnergies
				),
				maxSpectrum64Diff: maxArrayAbsDiff(
					actual.combined.spectrum64,
					expected.combined.spectrum64
				),
				spectralCentroidDiff: centroidDiff,
				spectralBandwidthDiff: bandwidthDiff,
				stereoDiffRmsError: Math.abs(
					actual.stereoDifferenceRms - expected.stereoDifferenceRms
				),
				pcmSha256Match:
					typeof actual.combined.pcmSha256 === "string" &&
					actual.combined.pcmSha256 === expected.combined.pcmSha256,
			},
		};
	}

	if (actual.channelMetrics.length !== expected.channelMetrics.length) {
		failures.push(
			`channelMetrics length mismatch: actual=${actual.channelMetrics.length} expected=${expected.channelMetrics.length}`
		);
	}

	const tol = Object.assign({}, DEFAULT_TOLERANCES, options.tolerances || {});
	const shaCompare =
		options.shaCompare !== undefined
			? Boolean(options.shaCompare)
			: typeof expected.combined.pcmSha256 === "string";

	let rmsDiff = Math.abs(actual.combined.rms - expected.combined.rms);
	let peakDiff = Math.abs(actual.combined.peak - expected.combined.peak);
	let dcOffsetDiff = Math.abs(
		actual.combined.dcOffset - expected.combined.dcOffset
	);
	let maxSliceRmsDiff = maxArrayAbsDiff(
		actual.combined.sliceRms,
		expected.combined.sliceRms
	);
	let maxSlicePeakDiff = maxArrayAbsDiff(
		actual.combined.slicePeak,
		expected.combined.slicePeak
	);
	const combinedWave = arrayRmsAndMaxDiff(
		actual.combined.waveform,
		expected.combined.waveform
	);
	let waveformRmsError = combinedWave.rmsError;
	let waveformMaxAbsDiff = combinedWave.maxAbsDiff;
	const shaMismatches = [];
	if (
		shaCompare &&
		(typeof expected.combined.pcmSha256 !== "string" ||
			actual.combined.pcmSha256 !== expected.combined.pcmSha256)
	) {
		shaMismatches.push({
			stream: "combined",
			actual: actual.combined.pcmSha256,
			expected: expected.combined.pcmSha256,
		});
	}

	const channelCount = Math.min(
		actual.channelMetrics.length,
		expected.channelMetrics.length
	);
	for (let ch = 0; ch < channelCount; ch++) {
		const a = actual.channelMetrics[ch];
		const e = expected.channelMetrics[ch];
		rmsDiff = Math.max(rmsDiff, Math.abs(a.rms - e.rms));
		peakDiff = Math.max(peakDiff, Math.abs(a.peak - e.peak));
		dcOffsetDiff = Math.max(dcOffsetDiff, Math.abs(a.dcOffset - e.dcOffset));
		maxSliceRmsDiff = Math.max(
			maxSliceRmsDiff,
			maxArrayAbsDiff(a.sliceRms, e.sliceRms)
		);
		maxSlicePeakDiff = Math.max(
			maxSlicePeakDiff,
			maxArrayAbsDiff(a.slicePeak, e.slicePeak)
		);
		const chWave = arrayRmsAndMaxDiff(a.waveform, e.waveform);
		waveformRmsError = Math.max(waveformRmsError, chWave.rmsError);
		waveformMaxAbsDiff = Math.max(waveformMaxAbsDiff, chWave.maxAbsDiff);
		if (
			shaCompare &&
			(typeof e.pcmSha256 !== "string" || a.pcmSha256 !== e.pcmSha256)
		) {
			shaMismatches.push({
				stream: `ch${ch}`,
				actual: a.pcmSha256,
				expected: e.pcmSha256,
			});
		}
	}
	if (
		shaCompare &&
		actual.channelMetrics.length !== expected.channelMetrics.length
	) {
		const maxChannels = Math.max(
			actual.channelMetrics.length,
			expected.channelMetrics.length
		);
		for (let ch = channelCount; ch < maxChannels; ch++) {
			shaMismatches.push({
				stream: `ch${ch}`,
				actual:
					ch < actual.channelMetrics.length
						? actual.channelMetrics[ch].pcmSha256
						: "<missing>",
				expected:
					ch < expected.channelMetrics.length
						? expected.channelMetrics[ch].pcmSha256
						: "<missing>",
			});
		}
	}
	const pcmSha256Match = shaCompare ? shaMismatches.length === 0 : null;

	const maxBandEnergyDiff = maxArrayAbsDiff(
		actual.combined.bandEnergies,
		expected.combined.bandEnergies
	);
	const maxSpectrum64Diff = maxArrayAbsDiff(
		actual.combined.spectrum64,
		expected.combined.spectrum64
	);
	const spectralCentroidDiff = Math.abs(
		actual.combined.spectralCentroid - expected.combined.spectralCentroid
	);
	const spectralBandwidthDiff = Math.abs(
		actual.combined.spectralBandwidth - expected.combined.spectralBandwidth
	);
	const stereoDiffRmsError = Math.abs(
		actual.stereoDifferenceRms - expected.stereoDifferenceRms
	);
	const zeroCrossingsDiff = Math.abs(
		actual.combined.zeroCrossings - expected.combined.zeroCrossings
	);
	const peakIndexDiff = Math.abs(
		actual.combined.peakIndex - expected.combined.peakIndex
	);

	if (rmsDiff > tol.rmsAbs) {
		failures.push(`rmsDiff=${rmsDiff.toExponential(3)} > ${tol.rmsAbs}`);
	}
	if (peakDiff > tol.peakAbs) {
		failures.push(`peakDiff=${peakDiff.toExponential(3)} > ${tol.peakAbs}`);
	}
	if (dcOffsetDiff > tol.dcOffsetAbs) {
		failures.push(
			`dcOffsetDiff=${dcOffsetDiff.toExponential(3)} > ${tol.dcOffsetAbs}`
		);
	}
	if (maxSliceRmsDiff > tol.sliceRmsAbs) {
		failures.push(
			`maxSliceRmsDiff=${maxSliceRmsDiff.toExponential(3)} > ${tol.sliceRmsAbs}`
		);
	}
	if (maxSlicePeakDiff > tol.slicePeakAbs) {
		failures.push(
			`maxSlicePeakDiff=${maxSlicePeakDiff.toExponential(3)} > ${tol.slicePeakAbs}`
		);
	}
	if (waveformRmsError > tol.waveformRmsAbs) {
		failures.push(
			`waveformRmsError=${waveformRmsError.toExponential(3)} > ${tol.waveformRmsAbs}`
		);
	}
	if (waveformMaxAbsDiff > tol.waveformMaxAbs) {
		failures.push(
			`waveformMaxAbsDiff=${waveformMaxAbsDiff.toExponential(3)} > ${tol.waveformMaxAbs}`
		);
	}
	if (maxBandEnergyDiff > tol.bandEnergyAbs) {
		failures.push(
			`maxBandEnergyDiff=${maxBandEnergyDiff.toExponential(3)} > ${tol.bandEnergyAbs}`
		);
	}
	if (maxSpectrum64Diff > tol.spectrum64Abs) {
		failures.push(
			`maxSpectrum64Diff=${maxSpectrum64Diff.toExponential(3)} > ${tol.spectrum64Abs}`
		);
	}
	const centroidLimit = Math.max(
		tol.spectralCentroidMinHz,
		expected.combined.spectralCentroid * tol.spectralCentroidRel
	);
	if (spectralCentroidDiff > centroidLimit) {
		failures.push(
			`spectralCentroidDiff=${spectralCentroidDiff.toFixed(3)}Hz > ${centroidLimit.toFixed(3)}Hz`
		);
	}
	const bandwidthLimit = Math.max(
		tol.spectralBandwidthMinHz,
		expected.combined.spectralBandwidth * tol.spectralBandwidthRel
	);
	if (spectralBandwidthDiff > bandwidthLimit) {
		failures.push(
			`spectralBandwidthDiff=${spectralBandwidthDiff.toFixed(3)}Hz > ${bandwidthLimit.toFixed(3)}Hz`
		);
	}
	if (actual.channels === 2 && stereoDiffRmsError > tol.stereoDiffRmsAbs) {
		failures.push(
			`stereoDiffRmsError=${stereoDiffRmsError.toExponential(3)} > ${tol.stereoDiffRmsAbs}`
		);
	}
	const zcLimit = Math.max(
		tol.zeroCrossingsMinCount,
		Math.round(expected.combined.zeroCrossings * tol.zeroCrossingsRel)
	);
	if (zeroCrossingsDiff > zcLimit) {
		failures.push(`zeroCrossingsDiff=${zeroCrossingsDiff} > ${zcLimit}`);
	}
	if (peakIndexDiff > tol.peakIndexSamples && waveformRmsError > 1e-6) {
		failures.push(`peakIndexDiff=${peakIndexDiff} > ${tol.peakIndexSamples}`);
	}
	if (shaCompare && !pcmSha256Match) {
		for (const mismatch of shaMismatches) {
			failures.push(
				`pcmSha256 mismatch (${mismatch.stream}): actual=${mismatch.actual} expected=${mismatch.expected}`
			);
		}
	}

	return {
		passed: failures.length === 0,
		failures,
		stats: {
			rmsDiff,
			peakDiff,
			dcOffsetDiff,
			maxSliceRmsDiff,
			maxSlicePeakDiff,
			waveformRmsError,
			waveformMaxAbsDiff,
			maxBandEnergyDiff,
			maxSpectrum64Diff,
			spectralCentroidDiff,
			spectralBandwidthDiff,
			stereoDiffRmsError,
			zeroCrossingsDiff,
			peakIndexDiff,
			pcmSha256Match,
		},
	};
}
