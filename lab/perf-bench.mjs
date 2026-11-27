import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { withBrowserPage } from "./browser.mjs";

const DEFAULT_ROUNDS = 7;
const DEFAULT_REALTIME_ROUNDS = 5;

const BENCH_IDS = [
	"transport_schedule_dispatch_5000",
	"part_events_5000",
	"polysynth_32_voices",
	"polysynth_64_voices",
	"ticksource_hot_path_120bpm",
	"ticksource_query_50k",
	"timeline_dense_automation_2000",
	"interval_timeline_ops_1000",
	"realtime_clock_polyphony_jitter",
];

function parseArgs(argv) {
	const args = {
		rounds: DEFAULT_ROUNDS,
		roundsExplicit: false,
		benchFilter: null,
		jsonPath: null,
	};
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i];
		if (token === "--rounds") {
			const next = argv[++i];
			const parsed = Number.parseInt(next, 10);
			if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
				throw new Error(
					`Invalid --rounds value "${next}". Expected integer 1..50.`
				);
			}
			args.rounds = parsed;
			args.roundsExplicit = true;
		} else if (token === "--bench") {
			const next = argv[++i];
			if (!next) {
				throw new Error("Missing benchmark id after --bench");
			}
			args.benchFilter = next;
		} else if (token === "--json") {
			const next = argv[++i];
			if (!next) {
				throw new Error("Missing path after --json");
			}
			args.jsonPath = resolve(process.cwd(), next);
		} else if (token === "--help" || token === "-h") {
			console.log(
				[
					"Usage: node lab/perf-bench.mjs [options]",
					"",
					"Options:",
					`  --rounds <n>   Number of measured rounds per benchmark (default: ${DEFAULT_ROUNDS})`,
					"  --bench <id>   Run only a single benchmark by id",
					"  --json <path>  Write structured JSON benchmark report to <path>",
					"  -h, --help     Show help",
				].join("\n")
			);
			process.exit(0);
		} else {
			throw new Error(`Unknown CLI argument: ${token}`);
		}
	}
	return args;
}

function summarizeStats(values) {
	const sorted = [...values].sort((a, b) => a - b);
	const n = sorted.length;
	const mid = Math.floor(n / 2);
	const median = n % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
	const p95Idx = Math.min(n - 1, Math.max(0, Math.ceil(0.95 * n) - 1));
	return {
		medianMs: median,
		p95Ms: sorted[p95Idx],
		minMs: sorted[0],
		maxMs: sorted[n - 1],
	};
}

function padRight(str, width) {
	return String(str).padEnd(width, " ");
}

function padLeft(str, width) {
	return String(str).padStart(width, " ");
}

function formatMs(val) {
	if (!Number.isFinite(val)) {
		return "N/A";
	}
	return val.toFixed(2);
}

/**
 * Execute selected performance benchmarks inside headless Chrome (1 warmup + N rounds).
 */
async function runBenchmarksInChrome(selectedIds, rounds, roundsExplicit) {
	return await withBrowserPage({}, async ({ page }) => {
		const cdpClient = await page.createCDPSession();
		try {
			await cdpClient.send("HeapProfiler.enable");
			const toneVersion = await page.evaluate(
				() => window.Tone.version || "unknown"
			);
			const userAgent = await page.evaluate(() => navigator.userAgent);

			const benchResults = [];

			for (const benchId of selectedIds) {
				const benchRounds = roundsExplicit
					? rounds
					: benchId === "realtime_clock_polyphony_jitter"
						? DEFAULT_REALTIME_ROUNDS
						: rounds;
				const samples = [];
				for (let r = 0; r <= benchRounds; r++) {
					const isWarmup = r === 0;
					await cdpClient.send("HeapProfiler.collectGarbage");
					const sample = await page.evaluate(async (id) => {
						const Tone = window.Tone;

						async function withOffline(duration, sampleRate, fn) {
							const prev = Tone.getContext();
							const offline = new Tone.OfflineContext(1, duration, sampleRate);
							Tone.setContext(offline);
							try {
								return await fn(offline);
							} finally {
								offline.dispose();
								Tone.setContext(prev);
							}
						}

						const benches = {
							async transport_schedule_dispatch_5000() {
								const eventCount = 5000;
								return await withOffline(32.0, 8000, async (ctx) => {
									ctx.transport.bpm.value = 120;
									let fired = 0;
									const tSched0 = performance.now();
									for (let i = 0; i < eventCount; i++) {
										ctx.transport.schedule(() => {
											fired++;
										}, `${i * 2}i`);
									}
									const scheduleMs = performance.now() - tSched0;

									const tDisp0 = performance.now();
									ctx.transport.start(0);
									const buf = await ctx.render(false);
									const dispatchMs = performance.now() - tDisp0;

									const tCancel0 = performance.now();
									ctx.transport.cancel(0);
									const cancelMs = performance.now() - tCancel0;
									buf.dispose();

									if (fired !== eventCount) {
										throw new Error(
											`Expected ${eventCount} fired events, got ${fired}`
										);
									}
									return {
										totalMs: scheduleMs + dispatchMs + cancelMs,
										phases: { scheduleMs, dispatchMs, cancelMs },
									};
								});
							},

							async part_events_5000() {
								const eventCount = 5000;
								const events = new Array(eventCount);
								for (let i = 0; i < eventCount; i++) {
									events[i] = [`${i * 2}i`, i];
								}
								return await withOffline(32.0, 8000, async (ctx) => {
									ctx.transport.bpm.value = 120;
									let fired = 0;
									const tSetup0 = performance.now();
									const part = new Tone.Part(() => {
										fired++;
									}, events);
									part.start(0);
									const setupMs = performance.now() - tSetup0;

									const tDisp0 = performance.now();
									ctx.transport.start(0);
									const buf = await ctx.render(false);
									const dispatchMs = performance.now() - tDisp0;

									const tDispObj0 = performance.now();
									part.dispose();
									const disposeMs = performance.now() - tDispObj0;
									buf.dispose();

									if (fired !== eventCount) {
										throw new Error(
											`Expected ${eventCount} Part events, got ${fired}`
										);
									}
									return {
										totalMs: setupMs + dispatchMs + disposeMs,
										phases: { setupMs, dispatchMs, disposeMs },
									};
								});
							},

							async polysynth_32_voices() {
								const voices = 32;
								const audioDuration = 1.5;
								return await withOffline(audioDuration, 44100, async (ctx) => {
									const poly = new Tone.PolySynth({
										maxPolyphony: voices,
										voice: Tone.Synth,
										options: {
											envelope: {
												attack: 0.01,
												decay: 0.1,
												sustain: 0.4,
												release: 0.2,
											},
										},
									}).toDestination();

									const tSched0 = performance.now();
									for (let i = 0; i < voices; i++) {
										const freq = Tone.Frequency(48 + (i % 36), "midi");
										poly.triggerAttackRelease(freq, 0.4, i * 0.015, 0.25);
									}
									const scheduleMs = performance.now() - tSched0;

									const tRender0 = performance.now();
									const buf = await ctx.render(false);
									const renderMs = performance.now() - tRender0;

									const ch0 = buf.get().getChannelData(0);
									let peak = 0;
									for (let i = 0; i < ch0.length; i += 64) {
										const a = Math.abs(ch0[i]);
										if (a > peak) {
											peak = a;
										}
									}
									poly.dispose();
									buf.dispose();
									if (peak < 0.05) {
										throw new Error(
											`PolySynth 32-voice render unexpectedly quiet (peak=${peak})`
										);
									}
									return {
										totalMs: scheduleMs + renderMs,
										phases: {
											scheduleMs,
											renderMs,
											rtRatio: renderMs / (audioDuration * 1000),
										},
									};
								});
							},

							async polysynth_64_voices() {
								const voices = 64;
								const audioDuration = 1.5;
								return await withOffline(audioDuration, 44100, async (ctx) => {
									const poly = new Tone.PolySynth({
										maxPolyphony: voices,
										voice: Tone.Synth,
										options: {
											envelope: {
												attack: 0.01,
												decay: 0.1,
												sustain: 0.4,
												release: 0.2,
											},
										},
									}).toDestination();

									const tSched0 = performance.now();
									for (let i = 0; i < voices; i++) {
										const freq = Tone.Frequency(36 + (i % 48), "midi");
										poly.triggerAttackRelease(freq, 0.45, i * 0.008, 0.2);
									}
									const scheduleMs = performance.now() - tSched0;

									const tRender0 = performance.now();
									const buf = await ctx.render(false);
									const renderMs = performance.now() - tRender0;

									const ch0 = buf.get().getChannelData(0);
									let peak = 0;
									for (let i = 0; i < ch0.length; i += 64) {
										const a = Math.abs(ch0[i]);
										if (a > peak) {
											peak = a;
										}
									}
									poly.dispose();
									buf.dispose();
									if (peak < 0.05) {
										throw new Error(
											`PolySynth 64-voice render unexpectedly quiet (peak=${peak})`
										);
									}
									return {
										totalMs: scheduleMs + renderMs,
										phases: {
											scheduleMs,
											renderMs,
											rtRatio: renderMs / (audioDuration * 1000),
										},
									};
								});
							},

							async ticksource_hot_path_120bpm() {
								const duration = 10.0;
								return await withOffline(duration, 44100, async (ctx) => {
									ctx.transport.bpm.value = 120;
									let querySum = 0;
									let queryCount = 0;
									let repeatFires = 0;

									ctx.transport.scheduleRepeat(
										(time) => {
											repeatFires++;
											querySum += ctx.transport.getTicksAtTime(time);
										},
										"16n",
										0
									);

									ctx.on("tick", () => {
										const t = ctx.now();
										querySum += ctx.transport.getTicksAtTime(t);
										querySum += ctx.transport.getSecondsAtTime(t);
										queryCount += 2;
									});

									ctx.transport.start(0);
									ctx.transport.pause(3.0);
									ctx.transport.start(3.5);

									const t0 = performance.now();
									const buf = await ctx.render(false);
									const renderMs = performance.now() - t0;
									buf.dispose();

									if (querySum <= 0 || repeatFires === 0) {
										throw new Error("TickSource hot-path did not advance");
									}
									return {
										totalMs: renderMs,
										phases: { renderMs, queryCount, repeatFires },
									};
								});
							},

							async ticksource_query_50k() {
								const segments = 20;
								const queryPairs = 25000;
								return await withOffline(60.0, 8000, (ctx) => {
									ctx.transport.bpm.value = 120;
									for (let s = 0; s < segments; s++) {
										ctx.transport.start(s * 2.0);
										ctx.transport.pause(s * 2.0 + 1.5);
									}
									ctx.transport.start(segments * 2.0);

									let checksum = 0;
									const tTicks0 = performance.now();
									for (let i = 0; i < queryPairs; i++) {
										const t = (i / queryPairs) * 50.0;
										checksum += ctx.transport.getTicksAtTime(t);
									}
									const ticksMs = performance.now() - tTicks0;

									const tSec0 = performance.now();
									for (let i = 0; i < queryPairs; i++) {
										const t = (i / queryPairs) * 50.0;
										checksum += ctx.transport.getSecondsAtTime(t);
									}
									const secondsMs = performance.now() - tSec0;

									if (checksum <= 0) {
										throw new Error("TickSource query checksum unexpectedly zero");
									}
									return {
										totalMs: ticksMs + secondsMs,
										phases: { ticksMs, secondsMs, queries: queryPairs * 2 },
									};
								});
							},

							async timeline_dense_automation_2000() {
								const eventCount = 2000;
								const lookupCount = 10000;
								return await withOffline(10.0, 8000, () => {
									const sig = new Tone.Signal(440);
									const tIns0 = performance.now();
									for (let i = 0; i < eventCount; i++) {
										const t = (i / eventCount) * 10.0;
										const val = 220 + (i % 440);
										if (i % 2 === 0) {
											sig.setValueAtTime(val, t);
										} else {
											sig.linearRampToValueAtTime(val, t);
										}
									}
									const insertMs = performance.now() - tIns0;

									let checksum = 0;
									const tLook0 = performance.now();
									for (let i = 0; i < lookupCount; i++) {
										const t = ((i * 7919) % lookupCount) * (10.0 / lookupCount);
										checksum += sig.getValueAtTime(t);
									}
									const lookupMs = performance.now() - tLook0;

									const tCan0 = performance.now();
									sig.cancelScheduledValues(0);
									const cancelMs = performance.now() - tCan0;
									sig.dispose();

									if (checksum <= 0) {
										throw new Error("Unexpected zero automation checksum");
									}
									return {
										totalMs: insertMs + lookupMs + cancelMs,
										phases: { insertMs, lookupMs, cancelMs },
									};
								});
							},

							async interval_timeline_ops_1000() {
								const intervalCount = 1000;
								const queryCount = 2000;
								return await withOffline(15.0, 8000, (ctx) => {
									ctx.transport.bpm.value = 120;
									const repeatIds = new Array(intervalCount);
									const itl = new Tone.IntervalTimeline();
									const itlEvents = new Array(intervalCount);

									const tIns0 = performance.now();
									for (let i = 0; i < intervalCount; i++) {
										const startSec = i * 0.01;
										repeatIds[i] = ctx.transport.scheduleRepeat(
											() => {},
											"4n",
											startSec,
											2.0
										);
										const ev = { time: startSec, duration: 2.0, idx: i };
										itlEvents[i] = ev;
										itl.add(ev);
									}
									const insertMs = performance.now() - tIns0;

									let hits = 0;
									const tQ0 = performance.now();
									for (let q = 0; q < queryCount; q++) {
										const pt = (q / queryCount) * 12.0;
										itl.forEachAtTime(pt, () => {
											hits++;
										});
									}
									const queryMs = performance.now() - tQ0;

									const tClr0 = performance.now();
									for (let i = 0; i < intervalCount; i++) {
										ctx.transport.clear(repeatIds[i]);
										itl.remove(itlEvents[i]);
									}
									const clearMs = performance.now() - tClr0;
									itl.dispose();

									if (hits <= 0) {
										throw new Error("IntervalTimeline query returned 0 hits");
									}
									return {
										totalMs: insertMs + queryMs + clearMs,
										phases: { insertMs, queryMs, clearMs, hits },
									};
								});
							},

							async realtime_clock_polyphony_jitter() {
								const runDurationSec = 1.5;
								const partEventCount = 1000;
								const prev = Tone.getContext();
								const ctx = new Tone.Context({
									clockSource: "worker",
									lookAhead: 0.05,
									updateInterval: 0.025,
								});
								Tone.setContext(ctx);

								let poly = null;
								let part = null;
								let repeatId = -1;
								let onTick = null;

								try {
									await ctx.resume();
									const readyDeadline = performance.now() + 500;
									while (
										(ctx.rawContext.state !== "running" ||
											ctx.rawContext.currentTime === 0) &&
										performance.now() < readyDeadline
									) {
										await new Promise((rDone) => setTimeout(rDone, 10));
									}

									ctx.transport.bpm.value = 120;

									poly = new Tone.PolySynth({
										maxPolyphony: 32,
										voice: Tone.Synth,
										options: {
											envelope: {
												attack: 0.005,
												decay: 0.08,
												sustain: 0.3,
												release: 0.15,
											},
										},
									}).toDestination();

									const chords = [
										["C3", "E3", "G3", "B3", "D4", "F#4", "A4", "C5"],
										["D3", "F3", "A3", "C4", "E4", "G4", "B4", "D5"],
										["E3", "G3", "B3", "D4", "F#4", "A4", "C5", "E5"],
										["F3", "A3", "C4", "E4", "G4", "B4", "D5", "F5"],
									];

									let chordIdx = 0;
									let chordFires = 0;
									let partFires = 0;
									let lateCallbacks = 0;
									let minHeadroomMs = Infinity;
									let currentBatchMs = 0;
									let batchEvents = 0;
									const batchDurations = [];

									repeatId = ctx.transport.scheduleRepeat(
										(time) => {
											const cbStart = performance.now();
											const headroomMs =
												(time - ctx.rawContext.currentTime) * 1000;
											if (headroomMs < minHeadroomMs) {
												minHeadroomMs = headroomMs;
											}
											if (headroomMs < 0) {
												lateCallbacks++;
											}
											poly.triggerAttackRelease(
												chords[chordIdx % chords.length],
												0.35,
												time,
												0.12
											);
											chordIdx++;
											chordFires++;
											currentBatchMs += performance.now() - cbStart;
											batchEvents++;
										},
										"16n",
										0
									);

									const partEvents = new Array(partEventCount);
									for (let i = 0; i < partEventCount; i++) {
										partEvents[i] = [(i * runDurationSec) / partEventCount, i];
									}
									part = new Tone.Part((time) => {
										const cbStart = performance.now();
										const headroomMs =
											(time - ctx.rawContext.currentTime) * 1000;
										if (headroomMs < minHeadroomMs) {
											minHeadroomMs = headroomMs;
										}
										if (headroomMs < 0) {
											lateCallbacks++;
										}
										partFires++;
										currentBatchMs += performance.now() - cbStart;
										batchEvents++;
									}, partEvents);
									part.start(0);

									onTick = () => {
										if (batchEvents > 0) {
											batchDurations.push(currentBatchMs);
											currentBatchMs = 0;
											batchEvents = 0;
										}
									};
									ctx.on("tick", onTick);

									const startTime = ctx.now() + 0.02;
									const endAudioTime = startTime + runDurationSec;
									const wallStart = performance.now();
									ctx.transport.start(startTime);

									await new Promise((resolveDone) => {
										const poll = setInterval(() => {
											if (
												ctx.rawContext.currentTime >= endAudioTime ||
												performance.now() - wallStart >
													(runDurationSec + 2.0) * 1000
											) {
												clearInterval(poll);
												resolveDone();
											}
										}, 20);
									});

									if (batchEvents > 0) {
										batchDurations.push(currentBatchMs);
										currentBatchMs = 0;
										batchEvents = 0;
									}

									const firedEvents = chordFires + partFires;
									if (chordFires < 6 || partFires < 500 || batchDurations.length === 0) {
										throw new Error(
											`Realtime workload under-executed: chords=${chordFires}, part=${partFires}, batches=${batchDurations.length}`
										);
									}

									const sortedBatches = [...batchDurations].sort(
										(a, b) => a - b
									);
									const n = sortedBatches.length;
									const p95Idx = Math.min(
										n - 1,
										Math.max(0, Math.ceil(0.95 * n) - 1)
									);
									const p95CallbackMs = sortedBatches[p95Idx];
									const maxCallbackMs = sortedBatches[n - 1];
									let totalCpuMs = 0;
									for (let i = 0; i < n; i++) {
										totalCpuMs += sortedBatches[i];
									}

									return {
										totalMs: maxCallbackMs,
										phases: {
											maxCallbackMs,
											p95CallbackMs,
											totalCpuMs,
											minHeadroomMs: Number.isFinite(minHeadroomMs)
												? minHeadroomMs
												: 0,
											lateCallbacks,
											firedEvents,
										},
									};
								} finally {
									if (onTick) {
										ctx.off("tick", onTick);
									}
									if (repeatId !== -1) {
										ctx.transport.clear(repeatId);
									}
									ctx.transport.stop();
									ctx.transport.cancel(0);
									if (part) {
										part.dispose();
									}
									if (poly) {
										poly.releaseAll();
										poly.dispose();
									}
									await ctx.close();
									ctx.dispose();
									Tone.setContext(prev);
								}
							},
						};

						const fn = benches[id];
						if (!fn) {
							throw new Error(`Unknown benchmark id: ${id}`);
						}
						return await fn();
					}, benchId);

					if (!isWarmup) {
						samples.push(sample);
					}
				}

				const stats = summarizeStats(samples.map((s) => s.totalMs));
				const phaseKeys = Object.keys(samples[0].phases);
				const phaseMedians = {};
				for (const key of phaseKeys) {
					phaseMedians[key] = summarizeStats(
						samples.map((s) => s.phases[key])
					).medianMs;
				}
				benchResults.push({
					id: benchId,
					rounds: benchRounds,
					...stats,
					phaseMedians,
					rawTotalsMs: samples.map((s) => Number(s.totalMs.toFixed(3))),
				});
			}

			return { toneVersion, userAgent, benchmarks: benchResults };
		} finally {
			try {
				await cdpClient.detach();
			} catch {
				// Ignore detach errors during teardown
			}
		}
	});
}

function formatDetail(bench) {
	const p = bench.phaseMedians;
	switch (bench.id) {
		case "transport_schedule_dispatch_5000":
			return `sched=${formatMs(p.scheduleMs)}ms, dispatch=${formatMs(p.dispatchMs)}ms, cancel=${formatMs(p.cancelMs)}ms`;
		case "part_events_5000":
			return `setup=${formatMs(p.setupMs)}ms, dispatch=${formatMs(p.dispatchMs)}ms, dispose=${formatMs(p.disposeMs)}ms`;
		case "polysynth_32_voices":
		case "polysynth_64_voices":
			return `sched=${formatMs(p.scheduleMs)}ms, render=${formatMs(p.renderMs)}ms, rtRatio=${p.rtRatio.toFixed(3)}x`;
		case "ticksource_hot_path_120bpm":
			return `render=${formatMs(p.renderMs)}ms, queries=${Math.round(p.queryCount)}, repeats=${Math.round(p.repeatFires)}`;
		case "ticksource_query_50k":
			return `25kTicks=${formatMs(p.ticksMs)}ms, 25kSec=${formatMs(p.secondsMs)}ms, queries=${Math.round(p.queries)}`;
		case "timeline_dense_automation_2000":
			return `insert=${formatMs(p.insertMs)}ms, 10kLookup=${formatMs(p.lookupMs)}ms, cancel=${formatMs(p.cancelMs)}ms`;
		case "interval_timeline_ops_1000":
			return `insert=${formatMs(p.insertMs)}ms, 2kQuery=${formatMs(p.queryMs)}ms, clear=${formatMs(p.clearMs)}ms`;
		case "realtime_clock_polyphony_jitter":
			return `p95Cb=${formatMs(p.p95CallbackMs)}ms, cpu=${formatMs(p.totalCpuMs)}ms, minHeadroom=${formatMs(p.minHeadroomMs)}ms, late=${Math.round(p.lateCallbacks)}, ev=${Math.round(p.firedEvents)}`;
		default:
			return "";
	}
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const selectedIds = args.benchFilter
		? BENCH_IDS.filter((id) => id === args.benchFilter)
		: BENCH_IDS;
	if (selectedIds.length === 0) {
		throw new Error(`No benchmark matched --bench "${args.benchFilter}"`);
	}

	const t0 = performance.now();
	const report = await runBenchmarksInChrome(
		selectedIds,
		args.rounds,
		args.roundsExplicit
	);
	const totalWallMs = performance.now() - t0;

	const header = [
		padRight("Benchmark", 34),
		padLeft("N", 3),
		padLeft("Median(ms)", 10),
		padLeft("P95(ms)", 10),
		padLeft("Min(ms)", 10),
		padLeft("Max(ms)", 10),
		"Phase Breakdown (medians)",
	].join(" | ");

	console.log(
		`Tone.js Performance Benchmarks (Tone v${report.toneVersion}, warmup=1 + rounds=${args.rounds}, wall=${totalWallMs.toFixed(0)}ms)`
	);
	console.log("-".repeat(header.length + 34));
	console.log(header);
	console.log("-".repeat(header.length + 34));

	for (const bench of report.benchmarks) {
		console.log(
			[
				padRight(bench.id, 34),
				padLeft(bench.rounds, 3),
				padLeft(formatMs(bench.medianMs), 10),
				padLeft(formatMs(bench.p95Ms), 10),
				padLeft(formatMs(bench.minMs), 10),
				padLeft(formatMs(bench.maxMs), 10),
				formatDetail(bench),
			].join(" | ")
		);
	}
	console.log("-".repeat(header.length + 34));

	if (args.jsonPath) {
		const payload = {
			recordedAt: new Date().toISOString(),
			toneVersion: report.toneVersion,
			userAgent: report.userAgent,
			rounds: args.rounds,
			totalWallMs,
			benchmarks: report.benchmarks,
		};
		await mkdir(dirname(args.jsonPath), { recursive: true });
		await writeFile(
			args.jsonPath,
			`${JSON.stringify(payload, null, "\t")}\n`,
			"utf-8"
		);
		console.log(`Wrote JSON benchmark report to ${args.jsonPath}`);
	}
}

main().catch((err) => {
	console.error(err instanceof Error ? err.stack || err.message : String(err));
	process.exit(1);
});
