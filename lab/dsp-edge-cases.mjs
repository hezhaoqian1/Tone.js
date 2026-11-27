import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { withBrowserPage } from "./browser.mjs";

const SCENARIO_IDS = [
	"neg_control_sine_gain",
	"pitchshift_negative_octave",
	"worklet_mono_to_stereo_crash",
	"onepole_high_freq_stability",
	"envelope_zero_release_no_resurrect",
	"grainplayer_playbackrate_offset",
	"lfo_live_phase_no_dc_offset",
	"reverb_ready_and_convolver_normalize",
	"player_loop_progress_and_duration",
	"param_apply_units_and_consecutive_target",
];

function parseArgs(argv) {
	const args = {
		strict: false,
		jsonPath: null,
		scenarioFilter: null,
	};
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i];
		if (token === "--strict") {
			args.strict = true;
		} else if (token === "--baseline-report") {
			args.strict = false;
		} else if (token === "--json") {
			const next = argv[++i];
			if (!next) {
				throw new Error("Missing path after --json");
			}
			args.jsonPath = resolve(process.cwd(), next);
		} else if (token === "--scenario") {
			const next = argv[++i];
			if (!next) {
				throw new Error("Missing scenario id after --scenario");
			}
			args.scenarioFilter = next;
		} else if (token === "--help" || token === "-h") {
			console.log(
				[
					"Usage: node lab/dsp-edge-cases.mjs [options]",
					"",
					"Options:",
					"  --strict           Exit non-zero if any DSP edge-case scenario fails",
					"  --baseline-report  Report mode (exit 0 even when known bugs fail)",
					"  --scenario <id>    Run only a single scenario by id",
					"  --json <path>      Write structured JSON results to <path>",
					"  -h, --help         Show help",
				].join("\n")
			);
			process.exit(0);
		} else {
			throw new Error(`Unknown CLI argument: ${token}`);
		}
	}
	return args;
}

function padRight(str, width) {
	return String(str).padEnd(width, " ");
}

function padLeft(str, width) {
	return String(str).padStart(width, " ");
}

/**
 * Execute all offline DSP edge-case probes inside headless Chrome.
 */
async function runScenariosInChrome(scenarioFilter) {
	const selected = scenarioFilter
		? SCENARIO_IDS.filter((id) => id === scenarioFilter)
		: SCENARIO_IDS;
	if (selected.length === 0) {
		throw new Error(`No scenario matched --scenario "${scenarioFilter}"`);
	}

	return await withBrowserPage({}, async ({ page, pageErrors }) => {
		const toneVersion = await page.evaluate(
			() => window.Tone.version || "unknown"
		);

		const scenarioResults = [];
		for (const scenarioId of selected) {
			const errStart = pageErrors.length;
			const single = await page.evaluate(async (id) => {
				const Tone = window.Tone;
				const { radix2Fft } = await import("/lab/audio-metrics.mjs");

				async function renderOffline(channels, duration, sampleRate, setupFn) {
					const prev = Tone.getContext();
					const offline = new Tone.OfflineContext(
						channels,
						duration,
						sampleRate
					);
					Tone.setContext(offline);
					let buffer = null;
					let meta = null;
					try {
						meta = await setupFn(offline);
						buffer = await offline.render(false);
						const raw = buffer.get();
						const channelArrays = [];
						for (let ch = 0; ch < raw.numberOfChannels; ch++) {
							channelArrays.push(new Float32Array(raw.getChannelData(ch)));
						}
						return {
							channelArrays,
							sampleRate: raw.sampleRate,
							meta,
						};
					} finally {
						if (meta && Array.isArray(meta.disposables)) {
							for (const node of meta.disposables) {
								if (node && !node.disposed) {
									node.dispose();
								}
							}
						}
						if (buffer) {
							buffer.dispose();
						}
						offline.dispose();
						Tone.setContext(prev);
					}
				}

				function makeSineBuffer(ctx, durationSec, freqHz = 440, amp = 0.5) {
					const len = Math.floor(ctx.sampleRate * durationSec);
					const raw = ctx.rawContext.createBuffer(1, len, ctx.sampleRate);
					const ch = raw.getChannelData(0);
					for (let i = 0; i < len; i++) {
						ch[i] = Math.sin((2 * Math.PI * freqHz * i) / ctx.sampleRate) * amp;
					}
					return new Tone.ToneAudioBuffer(raw);
				}

				function makeAsymmetricBurstBuffer(ctx, durationSec, periodSec = 0.05) {
					const len = Math.floor(ctx.sampleRate * durationSec);
					const raw = ctx.rawContext.createBuffer(1, len, ctx.sampleRate);
					const ch = raw.getChannelData(0);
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
					return new Tone.ToneAudioBuffer(raw);
				}

				function makeImpulseBuffer(ctx, lengthSamples = 256, amp = 0.5) {
					const raw = ctx.rawContext.createBuffer(
						1,
						lengthSamples,
						ctx.sampleRate
					);
					const ch = raw.getChannelData(0);
					ch[0] = amp;
					return new Tone.ToneAudioBuffer(raw);
				}

				function sliceRmsAndPeak(samples, sampleRate, startSec, endSec) {
					const start = Math.max(0, Math.floor(startSec * sampleRate));
					const end = Math.min(samples.length, Math.floor(endSec * sampleRate));
					let sumSq = 0;
					let peak = 0;
					let nonFinite = 0;
					let min = Infinity;
					let max = -Infinity;
					for (let i = start; i < end; i++) {
						const x = samples[i];
						if (!Number.isFinite(x)) {
							nonFinite++;
							continue;
						}
						sumSq += x * x;
						const ax = Math.abs(x);
						if (ax > peak) {
							peak = ax;
						}
						if (x < min) {
							min = x;
						}
						if (x > max) {
							max = x;
						}
					}
					const count = Math.max(1, end - start - nonFinite);
					return {
						rms: Math.sqrt(sumSq / count),
						peak,
						nonFinite,
						min: Number.isFinite(min) ? min : 0,
						max: Number.isFinite(max) ? max : 0,
					};
				}

				function sliceMean(samples, sampleRate, startSec, endSec) {
					const start = Math.max(0, Math.floor(startSec * sampleRate));
					const end = Math.min(samples.length, Math.floor(endSec * sampleRate));
					let sum = 0;
					let count = 0;
					for (let i = start; i < end; i++) {
						const x = samples[i];
						if (Number.isFinite(x)) {
							sum += x;
							count++;
						}
					}
					return count > 0 ? sum / count : NaN;
				}

				function analyzeSpectrum(samples, sampleRate, startSec, bandHz = 20) {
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
					// Parabolic interpolation around peak bin for sub-Hz resolution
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

				function envelopeSlopeSkewness(samples, sampleRate, startSec, endSec) {
					const frameLen = Math.max(1, Math.round(sampleRate * 0.002));
					const start = Math.max(0, Math.floor(startSec * sampleRate));
					const end = Math.min(samples.length, Math.floor(endSec * sampleRate));
					const env = [];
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
					const diffs = [];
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

				const scenarios = {
					// 0. Negative Control: plain 440 Hz sine through Gain(0.5) verifying RMS, peak, mean, and spectral helpers
					async neg_control_sine_gain() {
						const sampleRate = 44100;
						const duration = 0.5;
						const res = await renderOffline(1, duration, sampleRate, () => {
							const gain = new Tone.Gain(0.5).toDestination();
							const osc = new Tone.Oscillator(440, "sine").connect(gain);
							osc.start(0).stop(duration);
							return { disposables: [osc, gain] };
						});

						const ch0 = res.channelArrays[0];
						// [0.05..0.45] is 0.40s = exact 176 full cycles of 440 Hz
						const stats = sliceRmsAndPeak(ch0, sampleRate, 0.05, 0.45);
						const mean = sliceMean(ch0, sampleRate, 0.05, 0.45);
						const spec = analyzeSpectrum(ch0, sampleRate, 0.05, 20);

						const expectedRms = 0.5 / Math.SQRT2;
						const rmsErr = Math.abs(stats.rms - expectedRms);
						const peakErr = Math.abs(stats.peak - 0.5);
						const freqErr = Math.abs(spec.peakHz - 440);
						const passed =
							stats.nonFinite === 0 &&
							rmsErr < 1e-3 &&
							peakErr < 1e-3 &&
							Math.abs(mean) < 1e-3 &&
							freqErr < 0.5 &&
							spec.outBandRatio < 1e-4;
						return {
							probe: "neg-ctrl",
							metric: `rms=${stats.rms.toFixed(4)} f=${spec.peakHz.toFixed(1)}`,
							passed,
							detail: `440Hz sine*0.5: rms=${stats.rms.toFixed(5)}(exp ${expectedRms.toFixed(5)}), pk=${stats.peak.toFixed(4)}(exp 0.5), mean=${mean.toExponential(1)}, f=${spec.peakHz.toFixed(2)}Hz, outBand=${spec.outBandRatio.toExponential(1)}, nan=${stats.nonFinite}`,
						};
					},

					// 1. PitchShift negative intervals & forward time direction (probes H-13)
					async pitchshift_negative_octave() {
						const sampleRate = 44100;
						const duration = 0.8;
						const octRes = await renderOffline(1, duration, sampleRate, () => {
							const ps = new Tone.PitchShift({
								pitch: -12,
								windowSize: 0.1,
							}).toDestination();
							const osc = new Tone.Oscillator(440, "sine").connect(ps);
							osc.start(0).stop(duration);
						});
						const microRes = await renderOffline(
							1,
							duration,
							sampleRate,
							() => {
								const ps = new Tone.PitchShift({
									pitch: -0.01,
									windowSize: 0.1,
								}).toDestination();
								const osc = new Tone.Oscillator(440, "sine").connect(ps);
								osc.start(0).stop(duration);
							}
						);
						const dirRes = await renderOffline(
							1,
							duration,
							sampleRate,
							(ctx) => {
								const ps = new Tone.PitchShift({
									pitch: -12,
									windowSize: 0.1,
								}).toDestination();
								// Period = windowSize / 2 aligns both crossfade delay taps in phase
								const burstBuf = makeAsymmetricBurstBuffer(ctx, duration, 0.05);
								const player = new Tone.Player(burstBuf).connect(ps);
								player.start(0);
							}
						);

						const octSpec = analyzeSpectrum(
							octRes.channelArrays[0],
							sampleRate,
							0.25,
							20
						);
						const microSpec = analyzeSpectrum(
							microRes.channelArrays[0],
							sampleRate,
							0.25,
							20
						);
						const envSkew = envelopeSlopeSkewness(
							dirRes.channelArrays[0],
							sampleRate,
							0.2,
							0.75
						);
						const expectedMicro = 440 * Math.pow(2, -0.01 / 12);
						const octErrHz = Math.abs(octSpec.peakHz - 220);
						const microErrHz = Math.abs(microSpec.peakHz - expectedMicro);
						const passed =
							octErrHz <= 10 &&
							microSpec.peakHz <= 441.5 &&
							microErrHz <= 2.5 &&
							microSpec.outBandRatio < 0.05 &&
							envSkew > 0.2;
						return {
							probe: "H-13",
							metric: `skew=${envSkew.toFixed(2)} ob=${(microSpec.outBandRatio * 100).toFixed(1)}%`,
							passed,
							detail: `-12st=${octSpec.peakHz.toFixed(1)}Hz(exp 220Hz), -0.01st=${microSpec.peakHz.toFixed(1)}Hz(exp ${expectedMicro.toFixed(1)}Hz, outBand=${(microSpec.outBandRatio * 100).toFixed(1)}%), envSkew=${envSkew.toFixed(2)}(exp >0.2)`,
						};
					},

					// 2. SingleIOProcessor worklet mono-in -> stereo-out crash (probes H-14)
					async worklet_mono_to_stereo_crash() {
						const sampleRate = 44100;
						const duration = 0.3;
						const processorErrors = [];
						const res = await renderOffline(2, duration, sampleRate, () => {
							const comb = new Tone.FeedbackCombFilter({
								delayTime: 0.05,
								resonance: 0.4,
								workletOptions: {
									channelCount: 1,
									channelCountMode: "explicit",
									outputChannelCount: [2],
								},
							}).toDestination();
							comb.onprocessorerror = (msg) => {
								processorErrors.push(String(msg));
							};
							const osc = new Tone.Oscillator(440, "sine").connect(comb);
							osc.start(0).stop(duration);
						});

						const ch0 = sliceRmsAndPeak(
							res.channelArrays[0],
							sampleRate,
							0.02,
							duration
						);
						const ch1 = sliceRmsAndPeak(
							res.channelArrays[1],
							sampleRate,
							0.02,
							duration
						);
						const nonFinite = ch0.nonFinite + ch1.nonFinite;
						const passed =
							processorErrors.length === 0 && nonFinite === 0 && ch0.rms > 0.05;
						return {
							probe: "H-14",
							metric: `err=${processorErrors.length} L=${ch0.rms.toFixed(3)}`,
							passed,
							detail: `procErrors=${processorErrors.length}, nonFinite=${nonFinite}, ch0Rms=${ch0.rms.toFixed(4)}, ch1Rms=${ch1.rms.toFixed(4)}`,
						};
					},

					// 3. OnePoleFilter high-frequency stability (probes H-15)
					async onepole_high_freq_stability() {
						const sampleRate = 44100;
						const duration = 0.2;
						const res = await renderOffline(1, duration, sampleRate, () => {
							const filter = new Tone.OnePoleFilter(
								15000,
								"lowpass"
							).toDestination();
							const osc = new Tone.Oscillator(440, "sine").connect(filter);
							osc.start(0).stop(duration);
						});

						const stats = sliceRmsAndPeak(
							res.channelArrays[0],
							sampleRate,
							0,
							duration
						);
						const passed =
							stats.nonFinite === 0 &&
							Number.isFinite(stats.peak) &&
							stats.peak < 10 &&
							stats.rms > 0.05;
						return {
							probe: "H-15",
							metric: `nan=${stats.nonFinite} pk=${stats.peak > 1e4 ? stats.peak.toExponential(1) : stats.peak.toFixed(3)}`,
							passed,
							detail: `15kHz lowpass @44.1kHz: nonFinite=${stats.nonFinite}/${res.channelArrays[0].length}, peak=${stats.peak.toExponential(2)}, rms=${stats.rms.toFixed(4)}`,
						};
					},

					// 4. Envelope release=0 resurrection bug (probes H-16)
					async envelope_zero_release_no_resurrect() {
						const sampleRate = 44100;
						const duration = 0.4;
						const res = await renderOffline(1, duration, sampleRate, () => {
							const env = new Tone.Envelope({
								attack: 0.1,
								decay: 0.2,
								sustain: 0.5,
								release: 0,
							}).toDestination();
							env.triggerAttackRelease(0.05, 0);
						});

						const pre = sliceRmsAndPeak(
							res.channelArrays[0],
							sampleRate,
							0.01,
							0.045
						);
						const post = sliceRmsAndPeak(
							res.channelArrays[0],
							sampleRate,
							0.06,
							duration
						);
						const passed =
							pre.rms > 0.05 && post.rms < 1e-4 && post.peak < 1e-3;
						return {
							probe: "H-16",
							metric: `postRms=${post.rms.toFixed(4)}`,
							passed,
							detail: `pre[0.01..0.045]rms=${pre.rms.toFixed(4)}, post[0.06..0.40]rms=${post.rms.toFixed(5)} peak=${post.peak.toFixed(4)} (exp <1e-4)`,
						};
					},

					// 5. GrainPlayer playbackRate + offset silence bug (probes H-17)
					async grainplayer_playbackrate_offset() {
						const sampleRate = 44100;
						const duration = 0.3;
						const res = await renderOffline(1, duration, sampleRate, (ctx) => {
							const buf = makeSineBuffer(ctx, 1.0, 440, 0.5);
							const gp = new Tone.GrainPlayer({
								url: buf,
								playbackRate: 2,
								grainSize: 0.2,
								overlap: 0.02,
							}).toDestination();
							gp.start(0, 0.6);
						});

						const active = sliceRmsAndPeak(
							res.channelArrays[0],
							sampleRate,
							0.01,
							0.18
						);
						const passed = active.nonFinite === 0 && active.rms > 0.05;
						return {
							probe: "H-17",
							metric: `rms=${active.rms.toFixed(4)}`,
							passed,
							detail: `playbackRate=2 offset=0.6s on 1s buf: active[0.01..0.18] rms=${active.rms.toFixed(5)}, peak=${active.peak.toFixed(4)} (exp >0.05)`,
						};
					},

					// 6. LFO live phase mutation DC offset jump (probes H-18)
					async lfo_live_phase_no_dc_offset() {
						const sampleRate = 44100;
						const duration = 0.35;
						const res = await renderOffline(1, duration, sampleRate, (ctx) => {
							const lfo = new Tone.LFO(10, 400, 4000).toDestination();
							lfo.start(0);
							let mutated = false;
							ctx.on("tick", () => {
								if (!mutated && ctx.now() >= 0.05) {
									mutated = true;
									lfo.phase = 270;
								}
							});
						});

						const post = sliceRmsAndPeak(
							res.channelArrays[0],
							sampleRate,
							0.06,
							duration
						);
						const swing = post.max - post.min;
						const inBounds = post.min >= 395 && post.max <= 4005;
						const passed = post.nonFinite === 0 && inBounds && swing > 3000;
						return {
							probe: "H-18",
							metric: `[${post.min.toFixed(0)}, ${post.max.toFixed(0)}]`,
							passed,
							detail: `post-phase-change range=[${post.min.toFixed(1)}, ${post.max.toFixed(1)}] (exp [400, 4000])`,
						};
					},

					// 7. Reverb.ready race + Convolver.normalize lost on buffer swap (probes H-20)
					async reverb_ready_and_convolver_normalize() {
						const prev = Tone.getContext();
						const offline = new Tone.OfflineContext(2, 0.2, 44100);
						Tone.setContext(offline);
						let reverbBufferReady = false;
						let convNormInitial = true;
						let convNormAfterSwap = true;
						let rev = null;
						let firstReady = null;
						try {
							// Sub-check A: Reverb.ready race when fast decay follows slow decay
							rev = new Tone.Reverb(2.5);
							firstReady = rev.ready;
							rev.decay = 0.05;
							await rev.ready;
							reverbBufferReady = Boolean(
								rev._convolver && rev._convolver.buffer
							);

							// Sub-check B: Convolver normalize=false preserved across buffer swap
							const ir1 = makeImpulseBuffer(offline, 256, 0.5);
							const ir2 = makeImpulseBuffer(offline, 256, 0.25);
							const conv = new Tone.Convolver({
								url: ir1,
								normalize: false,
							});
							convNormInitial = conv.normalize;
							conv.buffer = ir2;
							convNormAfterSwap = conv.normalize;
							conv.dispose();
							ir1.dispose();
							ir2.dispose();
						} finally {
							if (firstReady) {
								try {
									await firstReady;
								} catch {
									// Ignore background render errors during teardown
								}
							}
							if (rev && !rev.disposed) {
								rev.dispose();
							}
							offline.dispose();
							Tone.setContext(prev);
						}

						const passed =
							reverbBufferReady &&
							convNormInitial === false &&
							convNormAfterSwap === false;
						return {
							probe: "H-20",
							metric: `revBuf=${reverbBufferReady ? "OK" : "NULL"} norm=${convNormAfterSwap}`,
							passed,
							detail: `Reverb.ready bufferSet=${reverbBufferReady}, Convolver.normalize init=${convNormInitial} afterSwap=${convNormAfterSwap}`,
						};
					},

					// 8. Player loop progress double-offset + playbackRate duration cancel (probes H-22)
					async player_loop_progress_and_duration() {
						const sampleRate = 44100;
						// Sub-check A: loopStart=0.6, loopEnd=0.8 starting at offset=0.1
						// Before reaching loopEnd, true position is 0.1 + observedNow (~0.12s),
						// whereas buggy double-modulo returns (-0.48 % 0.2) + 0.6 = 0.52s.
						let observedNow = 0;
						let observedProgress = 0;
						await renderOffline(1, 0.2, sampleRate, (ctx) => {
							const buf = makeSineBuffer(ctx, 1.0, 440, 0.5);
							const player = new Tone.Player({
								url: buf,
								loop: true,
								loopStart: 0.6,
								loopEnd: 0.8,
							}).toDestination();
							player.start(0, 0.1);
							let sampled = false;
							ctx.on("tick", () => {
								if (!sampled && ctx.now() >= 0.02) {
									sampled = true;
									observedNow = ctx.now();
									observedProgress = player.progress;
								}
							});
						});
						const expectedProgress = 0.1 + observedNow;
						const progressErr = Math.abs(observedProgress - expectedProgress);

						// Sub-check B: explicit duration=0.2 followed by playbackRate=0.5 at t=0.05
						// Remaining 0.15s of buffer at 0.5x takes 0.30s => should play past 0.20s and stop at 0.35s
						const durRes = await renderOffline(1, 0.9, sampleRate, (ctx) => {
							const buf = makeSineBuffer(ctx, 1.0, 440, 0.5);
							const player = new Tone.Player(buf).toDestination();
							player.start(0, 0, 0.2);
							let slowed = false;
							ctx.on("tick", () => {
								if (!slowed && ctx.now() >= 0.05) {
									slowed = true;
									player.playbackRate = 0.5;
								}
							});
						});
						const active = sliceRmsAndPeak(
							durRes.channelArrays[0],
							sampleRate,
							0.22,
							0.32
						);
						const tail = sliceRmsAndPeak(
							durRes.channelArrays[0],
							sampleRate,
							0.5,
							0.85
						);

						const passed =
							progressErr < 0.01 && active.rms > 0.05 && tail.rms < 1e-4;
						return {
							probe: "H-22",
							metric: `prog=${observedProgress.toFixed(3)} tail=${tail.rms.toFixed(3)}`,
							passed,
							detail: `loopProgress=${observedProgress.toFixed(3)}(exp ${expectedProgress.toFixed(3)}), mid[0.22..0.32]rms=${active.rms.toFixed(3)}, tail[0.50..0.85]rms=${tail.rms.toFixed(4)}(exp <1e-4)`,
						};
					},

					// 9. Param.apply() dB/unit corruption & consecutive setTargetAtTime getValueAtTime/cancelAndHold
					async param_apply_units_and_consecutive_target() {
						const sampleRate = 8000;
						const expDb12 = Math.pow(10, -12 / 20);
						const expDb6 = Math.pow(10, -6 / 20);
						const expDb20 = Math.pow(10, -20 / 20);

						// Sub-check A1: dB Param.apply(native AudioParam) must convert to linear gain at t=now
						const dbToNativeRes = await renderOffline(
							1,
							0.4,
							sampleRate,
							(ctx) => {
								const vol = new Tone.Volume(-12);
								vol.volume.setValueAtTime(-12, 0);
								vol.volume.setValueAtTime(-6, 0.2);

								const dc = ctx.rawContext.createConstantSource();
								dc.offset.setValueAtTime(1, 0);
								const nativeGain = ctx.rawContext.createGain();
								vol.volume.apply(nativeGain.gain);
								vol.dispose();
								dc.connect(nativeGain);
								nativeGain.connect(ctx.rawContext.destination);
								dc.start(0);
							}
						);
						const a1Early = sliceMean(
							dbToNativeRes.channelArrays[0],
							sampleRate,
							0.05,
							0.15
						);
						const a1Late = sliceMean(
							dbToNativeRes.channelArrays[0],
							sampleRate,
							0.25,
							0.35
						);

						// Sub-check A2: dB Param.apply(dB Tone.Param) must convert future events back to target units
						const dbToDbRes = await renderOffline(1, 0.4, sampleRate, (ctx) => {
							const volSrc = new Tone.Volume(-12);
							volSrc.volume.setValueAtTime(-12, 0);
							volSrc.volume.setValueAtTime(-20, 0.2);

							const dc = ctx.rawContext.createConstantSource();
							dc.offset.setValueAtTime(1, 0);
							const volDst = new Tone.Volume(0).toDestination();
							volSrc.volume.apply(volDst.volume);
							volSrc.dispose();
							Tone.connect(dc, volDst);
							dc.start(0);
						});
						const a2Early = sliceMean(
							dbToDbRes.channelArrays[0],
							sampleRate,
							0.05,
							0.15
						);
						const a2Late = sliceMean(
							dbToDbRes.channelArrays[0],
							sampleRate,
							0.25,
							0.35
						);

						// Sub-check B1: consecutive setTargetAtTime getValueAtTime() vs real Web Audio rendered curve
						let queryT1 = NaN;
						let queryT2 = NaN;
						const targetRes = await renderOffline(1, 0.5, sampleRate, (ctx) => {
							const dc = ctx.rawContext.createConstantSource();
							dc.offset.setValueAtTime(1, 0);
							const gain = new Tone.Gain(0).toDestination();
							gain.gain.setValueAtTime(0, 0);
							gain.gain.setTargetAtTime(1, 0, 0.2);
							gain.gain.setTargetAtTime(0, 0.2, 0.2);
							queryT1 = gain.gain.getValueAtTime(0.1);
							queryT2 = gain.gain.getValueAtTime(0.3);
							Tone.connect(dc, gain);
							dc.start(0);
						});
						const renderedT1 =
							targetRes.channelArrays[0][Math.round(0.1 * sampleRate)];
						const renderedT2 =
							targetRes.channelArrays[0][Math.round(0.3 * sampleRate)];

						// Sub-check B2: cancelAndHoldAtTime(0.3) continuity after consecutive setTargetAtTime
						const holdRes = await renderOffline(1, 0.5, sampleRate, (ctx) => {
							const dc = ctx.rawContext.createConstantSource();
							dc.offset.setValueAtTime(1, 0);
							const gain = new Tone.Gain(0).toDestination();
							gain.gain.setValueAtTime(0, 0);
							gain.gain.setTargetAtTime(1, 0, 0.2);
							gain.gain.setTargetAtTime(0, 0.2, 0.2);
							gain.gain.cancelAndHoldAtTime(0.3);
							Tone.connect(dc, gain);
							dc.start(0);
						});
						const holdMean = sliceMean(
							holdRes.channelArrays[0],
							sampleRate,
							0.32,
							0.45
						);

						const errA1Early = Math.abs(a1Early - expDb12);
						const errA1Late = Math.abs(a1Late - expDb6);
						const errA2Early = Math.abs(a2Early - expDb12);
						const errA2Late = Math.abs(a2Late - expDb20);
						const errT1 = Math.abs(queryT1 - renderedT1);
						const errT2 = Math.abs(queryT2 - renderedT2);
						const errHold = Math.abs(holdMean - renderedT2);
						const maxErr = Math.max(
							errA1Early,
							errA1Late,
							errA2Early,
							errA2Late,
							errT1,
							errT2,
							errHold
						);

						const passed = Number.isFinite(maxErr) && maxErr < 0.015;
						return {
							probe: "Param",
							metric: `maxErr=${maxErr.toFixed(3)}`,
							passed,
							detail: `dB->native=${a1Early.toFixed(3)}(exp ${expDb12.toFixed(3)}), dB->dB@0.3s=${a2Late.toFixed(3)}(exp ${expDb20.toFixed(3)}), target@0.1s=${queryT1.toFixed(3)}/${renderedT1.toFixed(3)}, target@0.3s=${queryT2.toFixed(3)}/${renderedT2.toFixed(3)}, hold=${holdMean.toFixed(3)}`,
						};
					},
				};

				const fn = scenarios[id];
				if (!fn) {
					throw new Error(`Unknown DSP edge-case scenario: ${id}`);
				}
				const t0 = performance.now();
				const out = await fn();
				return {
					id,
					wallMs: performance.now() - t0,
					...out,
				};
			}, scenarioId);

			if (scenarioId === "worklet_mono_to_stereo_crash") {
				const workletErrors = pageErrors.splice(errStart);
				if (workletErrors.length > 0) {
					single.passed = false;
					single.detail = `${single.detail}, browserErrors=${workletErrors.length}`;
				}
			}
			scenarioResults.push(single);
		}

		return {
			toneVersion,
			scenarios: scenarioResults,
		};
	});
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const t0 = performance.now();
	const report = await runScenariosInChrome(args.scenarioFilter);
	const totalWallMs = performance.now() - t0;

	const header = [
		padRight("Scenario", 42),
		padRight("Probe", 8),
		padLeft("Metric", 20),
		padRight("Status", 6),
		"Detail",
	].join(" | ");

	console.log(
		`Tone.js DSP Edge-Case Verification (Tone v${report.toneVersion}, wall=${totalWallMs.toFixed(0)}ms, mode=${args.strict ? "strict" : "report"})`
	);
	console.log("-".repeat(header.length + 48));
	console.log(header);
	console.log("-".repeat(header.length + 48));

	let passedCount = 0;
	let failedCount = 0;
	for (const s of report.scenarios) {
		if (s.passed) {
			passedCount++;
		} else {
			failedCount++;
		}
		console.log(
			[
				padRight(s.id, 42),
				padRight(s.probe, 8),
				padLeft(s.metric, 20),
				padRight(s.passed ? "PASS" : "FAIL", 6),
				s.detail,
			].join(" | ")
		);
	}

	console.log("-".repeat(header.length + 48));
	console.log(
		`Summary: ${passedCount} passed, ${failedCount} failed out of ${report.scenarios.length} scenarios (total wall: ${totalWallMs.toFixed(0)} ms)`
	);

	if (args.jsonPath) {
		const payload = {
			recordedAt: new Date().toISOString(),
			toneVersion: report.toneVersion,
			totalWallMs,
			passedCount,
			failedCount,
			scenarios: report.scenarios,
		};
		await mkdir(dirname(args.jsonPath), { recursive: true });
		await writeFile(
			args.jsonPath,
			`${JSON.stringify(payload, null, "\t")}\n`,
			"utf-8"
		);
		console.log(`Wrote JSON report to ${args.jsonPath}`);
	}

	if (args.strict && failedCount > 0) {
		process.exitCode = 1;
	}
}

main().catch((err) => {
	console.error(err instanceof Error ? err.stack || err.message : String(err));
	process.exit(1);
});
