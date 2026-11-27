import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import {
	averageStochasticMetrics,
	compareCaseMetrics,
	compareDeterminism,
	computeBufferMetrics,
	DEFAULT_STOCHASTIC_TOLERANCES,
	DEFAULT_TOLERANCES,
	roundMetricsForBaseline,
	STOCHASTIC_DRAWS,
} from "./audio-metrics.mjs";
import { REPO_ROOT, withBrowserPage } from "./browser.mjs";
import { OFFLINE_CASES, SAMPLE_RATE } from "./offline-cases.mjs";

const DEFAULT_BASELINE_PATH = resolve(
	REPO_ROOT,
	"lab",
	"baselines",
	"offline-baseline.json"
);

function parseArgs(argv) {
	const args = {
		record: false,
		selfTest: false,
		caseFilter: null,
		baselinePath: DEFAULT_BASELINE_PATH,
	};
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i];
		if (token === "--record") {
			args.record = true;
		} else if (token === "--self-test") {
			args.selfTest = true;
		} else if (token === "--case") {
			const next = argv[++i];
			if (!next) {
				throw new Error("Missing value after --case");
			}
			args.caseFilter = next;
		} else if (token === "--baseline") {
			const next = argv[++i];
			if (!next) {
				throw new Error("Missing value after --baseline");
			}
			args.baselinePath = resolve(process.cwd(), next);
		} else if (token === "--help" || token === "-h") {
			console.log(
				[
					"Usage: node lab/offline-regression.mjs [options]",
					"",
					"Options:",
					"  --record           Render all cases twice to verify determinism and write baseline",
					"  --case <id>        Run only a single case in verify mode",
					"  --baseline <path>  Override baseline JSON path",
					"  --self-test        Verify comparator sensitivity (1-sample shift, 0.1 dB, phase, pitch)",
					"  -h, --help         Show help",
				].join("\n")
			);
			process.exit(0);
		} else {
			throw new Error(`Unknown CLI argument: ${token}`);
		}
	}
	if (args.record && args.caseFilter) {
		throw new Error("--case cannot be combined with --record");
	}
	return args;
}

function padRight(str, width) {
	return String(str).padEnd(width, " ");
}

function padLeft(str, width) {
	return String(str).padStart(width, " ");
}

function formatExp(num) {
	if (!Number.isFinite(num)) {
		return "Inf";
	}
	if (num === 0) {
		return "0.00e+0";
	}
	return num.toExponential(2);
}

function formatCompactJson(value, indentLevel = 0) {
	if (Array.isArray(value)) {
		const isPrimitiveArray = value.every(
			(item) =>
				item === null ||
				typeof item === "number" ||
				typeof item === "string" ||
				typeof item === "boolean"
		);
		if (isPrimitiveArray) {
			return `[${value.map((item) => JSON.stringify(item)).join(", ")}]`;
		}
		if (value.length === 0) {
			return "[]";
		}
		const indent = "\t".repeat(indentLevel);
		const childIndent = "\t".repeat(indentLevel + 1);
		const items = value.map(
			(item) => `${childIndent}${formatCompactJson(item, indentLevel + 1)}`
		);
		return `[\n${items.join(",\n")}\n${indent}]`;
	}
	if (value !== null && typeof value === "object") {
		const keys = Object.keys(value);
		if (keys.length === 0) {
			return "{}";
		}
		const indent = "\t".repeat(indentLevel);
		const childIndent = "\t".repeat(indentLevel + 1);
		const entries = keys.map(
			(key) =>
				`${childIndent}${JSON.stringify(key)}: ${formatCompactJson(value[key], indentLevel + 1)}`
		);
		return `{\n${entries.join(",\n")}\n${indent}}`;
	}
	return JSON.stringify(value);
}

/**
 * Render selected cases in headless Chrome using Tone.Offline.
 */
async function renderCasesInChrome(
	caseIds,
	repeatCount,
	stochasticRepeats = STOCHASTIC_DRAWS
) {
	return await withBrowserPage({}, async ({ page }) => {
		return await page.evaluate(
			async ({ ids, repeats, stochRepeats }) => {
				const Tone = window.Tone;
				const { OFFLINE_CASES: cases, SAMPLE_RATE: sampleRate } = await import(
					"/lab/offline-cases.mjs"
				);
				const { computeBufferMetrics: computeMetrics } = await import(
					"/lab/audio-metrics.mjs"
				);

				const caseMap = new Map(cases.map((c) => [c.id, c]));
				const results = [];

				for (const id of ids) {
					const testCase = caseMap.get(id);
					if (!testCase) {
						throw new Error(`Unknown offline case: ${id}`);
					}
					const runs = [];
					const targetRepeats = testCase.deterministic
						? repeats
						: Math.max(repeats, stochRepeats);
					for (let r = 0; r < targetRepeats; r++) {
						const startMs = performance.now();
						const toneBuffer = await Tone.Offline(
							(context) => testCase.render(Tone, context),
							testCase.duration,
							testCase.channels,
							sampleRate
						);
						const renderMs = performance.now() - startMs;

						const rawBuffer = toneBuffer.get();
						if (!rawBuffer) {
							throw new Error(`Case ${id} returned empty AudioBuffer`);
						}
						const channelArrays = [];
						for (let ch = 0; ch < rawBuffer.numberOfChannels; ch++) {
							channelArrays.push(rawBuffer.getChannelData(ch));
						}
						const metrics = await computeMetrics(
							channelArrays,
							rawBuffer.sampleRate
						);
						toneBuffer.dispose();
						runs.push({ renderMs, metrics });
					}
					results.push({ id, runs });
				}

				return {
					toneVersion: Tone.version || "unknown",
					isSecureContext: window.isSecureContext,
					userAgent: navigator.userAgent,
					sampleRate,
					results,
				};
			},
			{
				ids: caseIds,
				repeats: repeatCount,
				stochRepeats: stochasticRepeats,
			}
		);
	});
}

async function runRecordMode(baselinePath) {
	const caseIds = OFFLINE_CASES.map((c) => c.id);
	const caseMeta = new Map(OFFLINE_CASES.map((c) => [c.id, c]));

	console.log(
		`Recording offline baseline for ${caseIds.length} cases (2 back-to-back runs each @ ${SAMPLE_RATE} Hz)...`
	);

	const session = await renderCasesInChrome(caseIds, 2, STOCHASTIC_DRAWS);
	console.log(
		`Chrome environment: Tone.js v${session.toneVersion}, secureContext=${session.isSecureContext}`
	);

	const header = [
		padRight("Case", 28),
		padRight("Mode", 6),
		padLeft("Ch", 2),
		padLeft("ms", 7),
		padLeft("RMS", 8),
		padLeft("Peak", 8),
		padLeft("Centroid", 9),
		padLeft("Run1-2 RMS", 11),
		padLeft("Run1-2 Wave", 11),
		padLeft("SHA", 4),
		"Status",
	].join(" | ");
	console.log("-".repeat(header.length));
	console.log(header);
	console.log("-".repeat(header.length));

	const baselineCases = {};
	const determinismFailures = [];
	const silenceFailures = [];
	let totalRenderMs = 0;
	let maxDetRmsDiff = 0;
	let maxDetPeakDiff = 0;
	let maxDetSliceDiff = 0;
	let maxDetWaveDiff = 0;
	let maxDetSpecDiff = 0;
	let detShaExactCount = 0;
	let detCaseCount = 0;

	for (const entry of session.results) {
		const meta = caseMeta.get(entry.id);
		const run1 = entry.runs[0];
		const run2 = entry.runs[1];
		totalRenderMs += run1.renderMs;

		const det = compareDeterminism(run1.metrics, run2.metrics);
		const silent =
			run1.metrics.combined.rms < 1e-4 || run1.metrics.combined.peak < 1e-3;
		if (silent) {
			silenceFailures.push(
				`${entry.id}: output nearly silent (rms=${run1.metrics.combined.rms}, peak=${run1.metrics.combined.peak})`
			);
		}

		let status = "OK";
		if (meta.deterministic) {
			detCaseCount++;
			maxDetRmsDiff = Math.max(maxDetRmsDiff, det.maxRmsDiff);
			maxDetPeakDiff = Math.max(maxDetPeakDiff, det.maxPeakDiff);
			maxDetSliceDiff = Math.max(maxDetSliceDiff, det.maxSliceRmsDiff);
			maxDetWaveDiff = Math.max(maxDetWaveDiff, det.maxWaveformAbsDiff);
			maxDetSpecDiff = Math.max(maxDetSpecDiff, det.maxSpectrumDiff);
			if (det.exactShaMatch) {
				detShaExactCount++;
			}
			if (!det.passed) {
				status = "NON-DET";
				determinismFailures.push(
					`${entry.id}: maxRmsDiff=${det.maxRmsDiff}, maxPeakDiff=${det.maxPeakDiff}, maxSliceDiff=${det.maxSliceRmsDiff}, maxWaveAbsDiff=${det.maxWaveformAbsDiff}, maxSpecDiff=${det.maxSpectrumDiff}`
				);
			}
		} else {
			status = det.exactShaMatch ? "STOCH(EQ)" : "STOCH";
		}

		if (silent) {
			status = "SILENT";
		}

		const storedMetrics = meta.deterministic
			? run1.metrics
			: averageStochasticMetrics(entry.runs.map((r) => r.metrics));

		console.log(
			[
				padRight(entry.id, 28),
				padRight(meta.deterministic ? "det" : "stoch", 6),
				padLeft(meta.channels, 2),
				padLeft(run1.renderMs.toFixed(1), 7),
				padLeft(storedMetrics.combined.rms.toFixed(5), 8),
				padLeft(storedMetrics.combined.peak.toFixed(5), 8),
				padLeft(
					`${storedMetrics.combined.spectralCentroid.toFixed(1)}Hz`,
					9
				),
				padLeft(formatExp(det.maxRmsDiff), 11),
				padLeft(formatExp(det.maxWaveformAbsDiff), 11),
				padLeft(det.exactShaMatch ? "YES" : "NO", 4),
				status,
			].join(" | ")
		);

		baselineCases[entry.id] = {
			id: meta.id,
			category: meta.category,
			description: meta.description,
			duration: meta.duration,
			channels: meta.channels,
			deterministic: meta.deterministic,
			metrics: roundMetricsForBaseline(storedMetrics),
		};
	}

	console.log("-".repeat(header.length));
	console.log(
		`Deterministic cases (${detCaseCount}/${caseIds.length}): SHA exact=${detShaExactCount}/${detCaseCount}, maxRmsDiff=${formatExp(maxDetRmsDiff)}, maxPeakDiff=${formatExp(maxDetPeakDiff)}, maxSliceDiff=${formatExp(maxDetSliceDiff)}, maxWaveAbsDiff=${formatExp(maxDetWaveDiff)}, maxSpecDiff=${formatExp(maxDetSpecDiff)}`
	);
	console.log(`Total run-1 render time: ${totalRenderMs.toFixed(1)} ms`);

	if (silenceFailures.length > 0) {
		throw new Error(
			`Refusing to write baseline with silent cases:\n${silenceFailures.join("\n")}`
		);
	}
	if (determinismFailures.length > 0) {
		throw new Error(
			`Determinism check failed for deterministic cases:\n${determinismFailures.join("\n")}`
		);
	}

	const pkg = JSON.parse(
		await readFile(resolve(REPO_ROOT, "package.json"), "utf-8")
	);

	const baselineDoc = {
		schemaVersion: 1,
		packageVersion: pkg.version || "unknown",
		toneVersion: session.toneVersion,
		sampleRate: SAMPLE_RATE,
		recordedAt: new Date().toISOString(),
		tolerances: DEFAULT_TOLERANCES,
		stochasticTolerances: DEFAULT_STOCHASTIC_TOLERANCES,
		caseOrder: caseIds,
		cases: baselineCases,
	};

	await mkdir(dirname(baselinePath), { recursive: true });
	const jsonText = `${formatCompactJson(baselineDoc)}\n`;
	await writeFile(baselinePath, jsonText, "utf-8");
	console.log(
		`Wrote baseline (${(Buffer.byteLength(jsonText, "utf-8") / 1024).toFixed(1)} KB) to ${baselinePath}`
	);
}

async function runVerifyMode(baselinePath, caseFilter) {
	let baseline;
	try {
		const raw = await readFile(baselinePath, "utf-8");
		baseline = JSON.parse(raw);
	} catch (err) {
		throw new Error(
			`Failed to read baseline at ${baselinePath}. Run "node lab/offline-regression.mjs --record" first. (${err instanceof Error ? err.message : String(err)})`
		);
	}

	const selectedCases = caseFilter
		? OFFLINE_CASES.filter((c) => c.id === caseFilter)
		: OFFLINE_CASES;

	if (selectedCases.length === 0) {
		throw new Error(`No offline case matched --case "${caseFilter}"`);
	}

	const caseIds = selectedCases.map((c) => c.id);
	const caseMeta = new Map(selectedCases.map((c) => [c.id, c]));
	const stochasticDraws =
		(baseline.stochasticTolerances && baseline.stochasticTolerances.draws) ||
		STOCHASTIC_DRAWS;

	console.log(
		`Verifying ${caseIds.length} offline rendering cases against ${baselinePath}...`
	);
	const session = await renderCasesInChrome(caseIds, 1, stochasticDraws);
	console.log(
		`Chrome environment: Tone.js v${session.toneVersion} (baseline v${baseline.toneVersion}), secureContext=${session.isSecureContext}`
	);

	const header = [
		padRight("Case", 28),
		padRight("Mode", 6),
		padLeft("ms", 7),
		padLeft("RMS", 8),
		padLeft("Peak", 8),
		padLeft("Centroid", 9),
		padLeft("RMS Err", 10),
		padLeft("Slice Err", 10),
		padLeft("Spec Err", 10),
		padLeft("Wave Err", 10),
		padLeft("SHA", 4),
		"Status",
	].join(" | ");
	console.log("-".repeat(header.length));
	console.log(header);
	console.log("-".repeat(header.length));

	let passedCount = 0;
	let failedCount = 0;
	let detCount = 0;
	let detShaExact = 0;
	let totalRenderMs = 0;
	let maxDetRmsErr = 0;
	let maxDetPeakErr = 0;
	let maxDetSliceErr = 0;
	let maxDetSpecErr = 0;
	let maxDetWaveErr = 0;
	const failureDetails = [];

	if (!caseFilter) {
		const baselineIds = Array.isArray(baseline.caseOrder)
			? baseline.caseOrder
			: Object.keys(baseline.cases || {});
		for (const expectedId of baselineIds) {
			if (!caseMeta.has(expectedId)) {
				failedCount++;
				failureDetails.push(
					`${expectedId}: present in baseline JSON but missing from OFFLINE_CASES`
				);
			}
		}
	}

	for (const entry of session.results) {
		const meta = caseMeta.get(entry.id);
		const expectedEntry = baseline.cases[entry.id];
		if (!expectedEntry) {
			failedCount++;
			failureDetails.push(`${entry.id}: missing from baseline JSON`);
			continue;
		}
		const renderMs = meta.deterministic
			? entry.runs[0].renderMs
			: entry.runs.reduce((acc, r) => acc + r.renderMs, 0);
		totalRenderMs += renderMs;
		const actualMetrics = meta.deterministic
			? entry.runs[0].metrics
			: averageStochasticMetrics(entry.runs.map((r) => r.metrics));

		const comparison = compareCaseMetrics(
			actualMetrics,
			expectedEntry.metrics,
			{
				deterministic: meta.deterministic,
				tolerances: baseline.tolerances,
				stochasticTolerances: baseline.stochasticTolerances,
			}
		);

		const maxSpecErr = Math.max(
			comparison.stats.maxBandEnergyDiff,
			comparison.stats.maxSpectrum64Diff
		);

		if (meta.deterministic) {
			detCount++;
			if (comparison.stats.pcmSha256Match) {
				detShaExact++;
			}
			maxDetRmsErr = Math.max(maxDetRmsErr, comparison.stats.rmsDiff);
			maxDetPeakErr = Math.max(maxDetPeakErr, comparison.stats.peakDiff);
			maxDetSliceErr = Math.max(
				maxDetSliceErr,
				comparison.stats.maxSliceRmsDiff
			);
			maxDetSpecErr = Math.max(maxDetSpecErr, maxSpecErr);
			maxDetWaveErr = Math.max(
				maxDetWaveErr,
				comparison.stats.waveformRmsError
			);
		}

		if (comparison.passed) {
			passedCount++;
		} else {
			failedCount++;
			failureDetails.push(
				`${entry.id}: ${comparison.failures.join("; ")}`
			);
		}

		const waveCol = meta.deterministic
			? formatExp(comparison.stats.waveformRmsError)
			: "N/A";
		const shaCol = meta.deterministic
			? comparison.stats.pcmSha256Match
				? "YES"
				: "NO"
			: "N/A";

		console.log(
			[
				padRight(entry.id, 28),
				padRight(meta.deterministic ? "det" : "stoch", 6),
				padLeft(renderMs.toFixed(1), 7),
				padLeft(actualMetrics.combined.rms.toFixed(5), 8),
				padLeft(actualMetrics.combined.peak.toFixed(5), 8),
				padLeft(
					`${actualMetrics.combined.spectralCentroid.toFixed(1)}Hz`,
					9
				),
				padLeft(formatExp(comparison.stats.rmsDiff), 10),
				padLeft(formatExp(comparison.stats.maxSliceRmsDiff), 10),
				padLeft(formatExp(maxSpecErr), 10),
				padLeft(waveCol, 10),
				padLeft(shaCol, 4),
				comparison.passed ? "PASS" : "FAIL",
			].join(" | ")
		);
	}

	console.log("-".repeat(header.length));
	console.log(
		`Summary: ${passedCount} passed, ${failedCount} failed (total render time: ${totalRenderMs.toFixed(1)} ms)`
	);
	console.log(
		`Deterministic max errors (${detCount} cases, SHA exact=${detShaExact}/${detCount}): rms=${formatExp(maxDetRmsErr)}, peak=${formatExp(maxDetPeakErr)}, sliceRms=${formatExp(maxDetSliceErr)}, spectrum=${formatExp(maxDetSpecErr)}, waveRms=${formatExp(maxDetWaveErr)}`
	);

	if (failedCount > 0) {
		console.error("\nRegression failures:");
		for (const detail of failureDetails) {
			console.error(`  - ${detail}`);
		}
		process.exitCode = 1;
	}
}

/**
 * Pure Node.js mathematical sensitivity self-test for the audio comparator.
 */
async function runSelfTest() {
	console.log("Running comparator sensitivity self-test...");
	const sampleRate = SAMPLE_RATE;
	const length = Math.floor(sampleRate * 0.5);

	function synthTone({
		freqHz = 440,
		gain = 1,
		shiftSamples = 0,
		invertPhase = false,
		glitchSlice = -1,
	} = {}) {
		const buf = new Float32Array(length);
		const sign = invertPhase ? -1 : 1;
		for (let i = 0; i < length; i++) {
			const srcIdx = i - shiftSamples;
			if (srcIdx < 0 || srcIdx >= length) {
				buf[i] = 0;
				continue;
			}
			const t = srcIdx / sampleRate;
			const attack = Math.min(1, t / 0.01);
			const env = attack * Math.exp(-3.5 * t);
			const sig =
				0.6 * Math.sin(2 * Math.PI * freqHz * t) +
				0.25 * Math.sin(2 * Math.PI * freqHz * 2 * t) +
				0.15 * Math.sin(2 * Math.PI * freqHz * 3 * t);
			buf[i] = sign * gain * env * sig;
		}
		if (glitchSlice >= 0) {
			const start = Math.floor((glitchSlice * length) / 32);
			const end = Math.min(length, start + 128);
			for (let i = start; i < end; i++) {
				buf[i] += 0.08 * Math.sin((2 * Math.PI * 1500 * i) / sampleRate);
			}
		}
		return buf;
	}

	const refMetrics = roundMetricsForBaseline(
		await computeBufferMetrics([synthTone()], sampleRate)
	);

	const probes = [
		{
			name: "identical_buffer",
			expectPass: true,
			buf: synthTone(),
		},
		{
			name: "shift_1_sample",
			expectPass: false,
			buf: synthTone({ shiftSamples: 1 }),
		},
		{
			name: "gain_plus_0.1dB",
			expectPass: false,
			buf: synthTone({ gain: Math.pow(10, 0.1 / 20) }),
		},
		{
			name: "phase_inversion",
			expectPass: false,
			buf: synthTone({ invertPhase: true }),
		},
		{
			name: "pitch_shift_1.5pct",
			expectPass: false,
			buf: synthTone({ freqHz: 440 * 1.015 }),
		},
		{
			name: "local_2.9ms_glitch",
			expectPass: false,
			buf: synthTone({ glitchSlice: 16 }),
		},
	];

	let ok = true;
	for (const probe of probes) {
		const actual = await computeBufferMetrics([probe.buf], sampleRate);
		const cmp = compareCaseMetrics(actual, refMetrics, { deterministic: true });
		const matchedExpectation = cmp.passed === probe.expectPass;
		if (!matchedExpectation) {
			ok = false;
		}
		console.log(
			`  ${padRight(probe.name, 20)} expected=${probe.expectPass ? "PASS" : "FAIL"} actual=${cmp.passed ? "PASS" : "FAIL"} rmsErr=${formatExp(cmp.stats.rmsDiff)} sliceErr=${formatExp(cmp.stats.maxSliceRmsDiff)} waveErr=${formatExp(cmp.stats.waveformRmsError)} centErr=${cmp.stats.spectralCentroidDiff.toFixed(2)}Hz -> ${matchedExpectation ? "OK" : "MISMATCH"}`
		);
	}

	if (!ok) {
		throw new Error("Comparator sensitivity self-test failed");
	}
	console.log("All 6 comparator sensitivity probes passed.");
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.selfTest) {
		await runSelfTest();
		return;
	}
	if (args.record) {
		await runRecordMode(args.baselinePath);
	} else {
		await runVerifyMode(args.baselinePath, args.caseFilter);
	}
}

main().catch((err) => {
	console.error(err instanceof Error ? err.stack || err.message : String(err));
	process.exit(1);
});
