import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { withBrowserPage } from "./browser.mjs";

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
					"Usage: node lab/scheduling-precision.mjs [options]",
					"",
					"Options:",
					"  --strict           Exit non-zero if any scheduling scenario fails",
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

function formatMs(val) {
	if (val === null || val === undefined || !Number.isFinite(val)) {
		return "N/A";
	}
	if (Math.abs(val) >= 10) {
		return val.toFixed(2);
	}
	if (Math.abs(val) >= 0.01) {
		return val.toFixed(4);
	}
	return val.toFixed(6);
}

/**
 * Execute all scheduling precision scenarios inside headless Chrome.
 */
async function runScenariosInChrome(scenarioFilter) {
	return await withBrowserPage({}, async ({ page }) => {
		return await page.evaluate(async (filterId) => {
			const Tone = window.Tone;

			async function runOffline(
				duration,
				sampleRate,
				setupFn,
				keepBuffer = false
			) {
				const prevContext = Tone.getContext();
				const offline = new Tone.OfflineContext(1, duration, sampleRate);
				Tone.setContext(offline);
				let buffer = null;
				try {
					const setupResult = await setupFn(offline);
					buffer = await offline.render(false);
					return {
						buffer: keepBuffer ? buffer : null,
						setupResult,
					};
				} finally {
					if (buffer && !keepBuffer) {
						buffer.dispose();
					}
					offline.dispose();
					Tone.setContext(prevContext);
				}
			}

			function summarizeEventErrors(actual, expected, toleranceMs = 0.05) {
				const count = Math.min(actual.length, expected.length);
				let maxErrMs = 0;
				let sumErrMs = 0;
				let finalDriftMs = 0;
				for (let i = 0; i < count; i++) {
					const signedMs = (actual[i] - expected[i]) * 1000;
					const absMs = Math.abs(signedMs);
					if (absMs > maxErrMs) {
						maxErrMs = absMs;
					}
					sumErrMs += absMs;
					if (i === count - 1) {
						finalDriftMs = signedMs;
					}
				}
				const countMatch = actual.length === expected.length;
				const passed = countMatch && maxErrMs <= toleranceMs;
				const meanErrMs = count > 0 ? sumErrMs / count : 0;
				return {
					events: actual.length,
					expectedEvents: expected.length,
					maxErrMs,
					meanErrMs,
					driftMs: finalDriftMs,
					passed,
					countMatch,
				};
			}

			function solveExponentialApproachBeatTime(beat, f0, f1, tau) {
				// Integral of f(t) = f1 + (f0 - f1)*exp(-t/tau) from 0 to t:
				// B(t) = f1*t + (f0 - f1)*tau*(1 - exp(-t/tau))
				if (beat === 0) {
					return 0;
				}
				let t = beat / ((f0 + f1) * 0.5);
				for (let iter = 0; iter < 50; iter++) {
					const e = Math.exp(-t / tau);
					const bVal = f1 * t + (f0 - f1) * tau * (1 - e);
					const bPrime = f1 + (f0 - f1) * e;
					const step = (bVal - beat) / bPrime;
					t -= step;
					if (Math.abs(step) < 1e-13) {
						break;
					}
				}
				return t;
			}

			const scenarios = [
				// =========================================================
				// 1. Constant-tempo precision & long-running clock drift
				// =========================================================
				{
					id: "const_repeat_4n_8n_16n",
					category: "constant",
					probe: "baseline",
					async run() {
						const qTimes = [];
						const eTimes = [];
						const sTimes = [];
						await runOffline(9.95, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							ctx.transport.scheduleRepeat((t) => qTimes.push(t), "4n", 0);
							ctx.transport.scheduleRepeat((t) => eTimes.push(t), "8n", 0);
							ctx.transport.scheduleRepeat((t) => sTimes.push(t), "16n", 0);
							ctx.transport.start(0);
						});
						const qExp = Array.from({ length: 20 }, (_, k) => k * 0.5);
						const eExp = Array.from({ length: 40 }, (_, k) => k * 0.25);
						const sExp = Array.from({ length: 80 }, (_, k) => k * 0.125);
						const qRes = summarizeEventErrors(qTimes, qExp, 0.05);
						const eRes = summarizeEventErrors(eTimes, eExp, 0.05);
						const sRes = summarizeEventErrors(sTimes, sExp, 0.05);
						const maxErrMs = Math.max(
							qRes.maxErrMs,
							eRes.maxErrMs,
							sRes.maxErrMs
						);
						const passed = qRes.passed && eRes.passed && sRes.passed;
						return {
							events: qTimes.length + eTimes.length + sTimes.length,
							maxErrMs,
							meanErrMs:
								(qRes.meanErrMs + eRes.meanErrMs + sRes.meanErrMs) / 3,
							driftMs: sRes.driftMs,
							passed,
							detail: `4n=${qTimes.length}/${qExp.length}, 8n=${eTimes.length}/${eExp.length}, 16n=${sTimes.length}/${sExp.length}`,
						};
					},
				},
				{
					id: "const_loop_part_sequence",
					category: "constant",
					probe: "baseline",
					async run() {
						const loopTimes = [];
						const partEvents = [];
						const seqEvents = [];
						await runOffline(7.92, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							new Tone.Loop((t) => loopTimes.push(t), "8n").start(0);
							const part = new Tone.Part(
								(t, v) => partEvents.push({ t, v }),
								[
									[0, "A"],
									["4n", "B"],
									["2n", "C"],
									["2n.", "D"],
								]
							);
							part.loop = true;
							part.loopStart = 0;
							part.loopEnd = "1m";
							part.start(0);

							const seq = new Tone.Sequence(
								(t, v) => seqEvents.push({ t, v }),
								["C", ["D", "E"], "F", ["G", "A", "B"]],
								"4n"
							);
							seq.start(0);
							ctx.transport.start(0);
						});

						const loopExp = Array.from({ length: 32 }, (_, k) => k * 0.25);
						const partExpTimes = [];
						const partExpVals = [];
						const partPattern = [
							[0, "A"],
							[0.5, "B"],
							[1.0, "C"],
							[1.5, "D"],
						];
						for (let bar = 0; bar < 4; bar++) {
							for (const [off, v] of partPattern) {
								partExpTimes.push(bar * 2.0 + off);
								partExpVals.push(v);
							}
						}

						const seqExpTimes = [];
						const seqExpVals = [];
						const seqPattern = [
							[0, "C"],
							[0.5, "D"],
							[0.75, "E"],
							[1.0, "F"],
							[1.5, "G"],
							[1.5 + 1 / 6, "A"],
							[1.5 + 2 / 6, "B"],
						];
						for (let bar = 0; bar < 4; bar++) {
							for (const [off, v] of seqPattern) {
								seqExpTimes.push(bar * 2.0 + off);
								seqExpVals.push(v);
							}
						}

						const loopRes = summarizeEventErrors(loopTimes, loopExp, 0.05);
						const partRes = summarizeEventErrors(
							partEvents.map((e) => e.t),
							partExpTimes,
							0.05
						);
						const seqRes = summarizeEventErrors(
							seqEvents.map((e) => e.t),
							seqExpTimes,
							0.05
						);
						const partValsOk =
							partEvents.map((e) => e.v).join(",") === partExpVals.join(",");
						const seqValsOk =
							seqEvents.map((e) => e.v).join(",") === seqExpVals.join(",");
						const maxErrMs = Math.max(
							loopRes.maxErrMs,
							partRes.maxErrMs,
							seqRes.maxErrMs
						);
						const passed =
							loopRes.passed &&
							partRes.passed &&
							seqRes.passed &&
							partValsOk &&
							seqValsOk;
						return {
							events:
								loopTimes.length + partEvents.length + seqEvents.length,
							maxErrMs,
							meanErrMs:
								(loopRes.meanErrMs + partRes.meanErrMs + seqRes.meanErrMs) / 3,
							driftMs: seqRes.driftMs,
							passed,
							detail: `Loop=${loopTimes.length}/${loopExp.length}, Part=${partEvents.length}/${partExpTimes.length}(ok=${partValsOk}), Seq=${seqEvents.length}/${seqExpTimes.length}(ok=${seqValsOk})`,
						};
					},
				},
				{
					id: "long_drift_600s_127bpm",
					category: "constant",
					probe: "drift",
					async run() {
						const bpm = 127;
						const duration = 600.1;
						const beatDur = 60 / bpm;
						const times = [];
						await runOffline(duration, 8000, (ctx) => {
							ctx.transport.bpm.value = bpm;
							ctx.transport.scheduleRepeat((t) => times.push(t), "4n", 0);
							ctx.transport.start(0);
						});
						const expectedCount = Math.floor((duration - 1e-9) / beatDur) + 1;
						const expected = Array.from(
							{ length: expectedCount },
							(_, k) => k * beatDur
						);
						const res = summarizeEventErrors(times, expected, 0.05);
						return {
							events: res.events,
							maxErrMs: res.maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs: res.driftMs,
							passed: res.passed,
							detail: `10min @ 127 BPM: ${res.events}/${res.expectedEvents} beats, mean=${res.meanErrMs.toFixed(6)}ms`,
						};
					},
				},

				// =========================================================
				// 2. Tempo changes (exact calculus verification)
				// =========================================================
				{
					id: "tempo_step_120_to_180",
					category: "tempo",
					probe: "baseline",
					async run() {
						const times = [];
						await runOffline(3.9, 8000, (ctx) => {
							ctx.transport.bpm.setValueAtTime(120, 0);
							ctx.transport.bpm.setValueAtTime(180, 2);
							ctx.transport.scheduleRepeat((t) => times.push(t), "4n", 0);
							ctx.transport.start(0);
						});
						// [0, 2): 2 beats/s -> beats 0..3 at 0, 0.5, 1.0, 1.5; beat 4 at 2.0
						// [2, 4): 3 beats/s -> beats 5..9 at 2 + (k-4)/3
						const expected = [
							0,
							0.5,
							1.0,
							1.5,
							2.0,
							2 + 1 / 3,
							2 + 2 / 3,
							3.0,
							3 + 1 / 3,
							3 + 2 / 3,
						];
						const res = summarizeEventErrors(times, expected, 0.05);
						return {
							events: res.events,
							maxErrMs: res.maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs: res.driftMs,
							passed: res.passed,
							detail: `120->180 step @2s: ${res.events}/${res.expectedEvents} beats`,
						};
					},
				},
				{
					id: "tempo_linear_ramp_60_to_180",
					category: "tempo",
					probe: "calculus",
					async run() {
						const times = [];
						await runOffline(5.9, 8000, (ctx) => {
							ctx.transport.bpm.setValueAtTime(60, 0);
							ctx.transport.bpm.linearRampToValueAtTime(180, 4);
							ctx.transport.scheduleRepeat((t) => times.push(t), "4n", 0);
							ctx.transport.start(0);
						});
						// v0 = 1 beat/s, v1 = 3 beat/s over 4s => a = 0.5 beat/s^2
						// Total beats in [0, 4] = 0.5*(1+3)*4 = 8 beats; [4, 6) = 6 beats => k = 0..13
						const v0 = 1;
						const a = 0.5;
						const expected = [];
						for (let k = 0; k < 14; k++) {
							if (k <= 8) {
								expected.push((-v0 + Math.sqrt(v0 * v0 + 2 * a * k)) / a);
							} else {
								expected.push(4 + (k - 8) / 3);
							}
						}
						const res = summarizeEventErrors(times, expected, 0.05);
						return {
							events: res.events,
							maxErrMs: res.maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs: res.driftMs,
							passed: res.passed,
							detail: `linear 60->180 over 4s: ${res.events}/${res.expectedEvents} beats`,
						};
					},
				},
				{
					id: "tempo_ramp_then_step_same_ts",
					category: "tempo",
					probe: "H-01",
					async run() {
						const times = [];
						let ticksAt25 = 0;
						let timeOfTick768 = 0;
						await runOffline(3.2, 8000, (ctx) => {
							ctx.transport.bpm.setValueAtTime(60, 0);
							ctx.transport.bpm.linearRampToValueAtTime(120, 2);
							ctx.transport.bpm.setValueAtTime(240, 2);
							ticksAt25 = ctx.transport.bpm.getTicksAtTime(2.5);
							timeOfTick768 = ctx.transport.bpm.getTimeOfTick(768);
							ctx.transport.scheduleRepeat((t) => times.push(t), "4n", 0);
							ctx.transport.start(0);
						});
						// [0, 2]: linear 60->120 BPM (v0=1, a=0.5) => 3 beats at t=2 (576 ticks)
						// [2, 3.2): constant 240 BPM (4 beats/s) => beats 4..7 at 2.25, 2.5, 2.75, 3.0
						const v0 = 1;
						const a = 0.5;
						const expected = [
							0,
							(-v0 + Math.sqrt(v0 * v0 + 2 * a * 1)) / a,
							(-v0 + Math.sqrt(v0 * v0 + 2 * a * 2)) / a,
							2.0,
							2.25,
							2.5,
							2.75,
							3.0,
						];
						const res = summarizeEventErrors(times, expected, 0.05);
						// Exact ticks at t=2.5s = 576 + 0.5*768 = 960; exact time of tick 768 = 2.25s
						const apiTimeErrMs = Math.abs(timeOfTick768 - 2.25) * 1000;
						const ticksErr = ticksAt25 - 960;
						const ticksErrMs = (Math.abs(ticksErr) / 768) * 1000;
						const maxErrMs = Math.max(res.maxErrMs, apiTimeErrMs, ticksErrMs);
						const passed =
							res.passed && apiTimeErrMs <= 0.05 && ticksErrMs <= 0.05;
						return {
							events: res.events,
							maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs: res.driftMs,
							passed,
							detail: `events=${res.events}/${expected.length}, ticks@2.5s=${ticksAt25.toFixed(1)}(exp 960), t(768i)=${timeOfTick768.toFixed(4)}s(exp 2.25s)`,
						};
					},
				},
				{
					id: "tempo_target_ramp_exponential",
					category: "tempo",
					probe: "H-06",
					async run() {
						const duration = 4.1;
						const times = [];
						let bpmAt4 = 0;
						await runOffline(duration, 8000, (ctx) => {
							ctx.transport.bpm.setValueAtTime(120, 0);
							ctx.transport.bpm.setTargetAtTime(240, 0, 0.5);
							bpmAt4 = ctx.transport.bpm.getValueAtTime(4);
							ctx.transport.scheduleRepeat((t) => times.push(t), "4n", 0);
							ctx.transport.start(0);
						});
						// f0 = 2 beats/s, f1 = 4 beats/s, tau = 0.5s
						// Beat 15 lands at 3.99992s, beat 16 at 4.24995s => 4.1s gives >100ms margin on both sides
						const f0 = 2;
						const f1 = 4;
						const tau = 0.5;
						const expected = [];
						for (let k = 0; k <= 16; k++) {
							const t = solveExponentialApproachBeatTime(k, f0, f1, tau);
							if (t < duration - 1e-6) {
								expected.push(t);
							}
						}
						const res = summarizeEventErrors(times, expected, 5.0);
						const exactBpmAt4 = 240 - 120 * Math.exp(-4 / 0.5);
						const bpmErr = Math.abs(bpmAt4 - exactBpmAt4);
						const passed = res.passed && bpmErr <= 1.0;
						return {
							events: res.events,
							maxErrMs: res.maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs: res.driftMs,
							passed,
							detail: `events=${res.events}/${expected.length}, bpm@4s=${bpmAt4.toFixed(2)}(exp ${exactBpmAt4.toFixed(2)})`,
						};
					},
				},
				{
					id: "tempo_out_of_order_inserts",
					category: "tempo",
					probe: "H-01b",
					async run() {
						const times = [];
						let ticksAt3 = 0;
						await runOffline(3.9, 8000, (ctx) => {
							ctx.transport.bpm.setValueAtTime(120, 0);
							ctx.transport.bpm.setValueAtTime(180, 2);
							// Out-of-order insertion at t=1 BEFORE t=2!
							ctx.transport.bpm.setValueAtTime(60, 1);
							ticksAt3 = ctx.transport.bpm.getTicksAtTime(3.0);
							ctx.transport.scheduleRepeat((t) => times.push(t), "4n", 0);
							ctx.transport.start(0);
						});
						// [0, 1): 120 BPM (2/s) => beats 0 (0), 1 (0.5), 2 (1.0)
						// [1, 2): 60 BPM (1/s) => beat 3 (2.0)
						// [2, 4): 180 BPM (3/s) => beats 4..8 at 2 + (k-3)/3
						const expected = [
							0,
							0.5,
							1.0,
							2.0,
							2 + 1 / 3,
							2 + 2 / 3,
							3.0,
							3 + 1 / 3,
							3 + 2 / 3,
						];
						const res = summarizeEventErrors(times, expected, 0.05);
						// Exact ticks at t=3.0s = (2 + 1 + 3) * 192 = 1152
						const ticksErr = ticksAt3 - 1152;
						const ticksErrMs = (Math.abs(ticksErr) / 576) * 1000;
						const maxErrMs = Math.max(res.maxErrMs, ticksErrMs);
						const passed = res.passed && ticksErrMs <= 0.05;
						return {
							events: res.events,
							maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs: res.driftMs,
							passed,
							detail: `events=${res.events}/${expected.length}, ticks@3s=${ticksAt3.toFixed(1)}(exp 1152)`,
						};
					},
				},

				// =========================================================
				// 3. Loop boundaries & non-integer start times
				// =========================================================
				{
					id: "loop_transport_boundaries",
					category: "loop",
					probe: "boundaries",
					async run() {
						const startHits = [];
						const midHits = [];
						const preEndHits = [];
						const endHits = [];
						const loopEmits = [];
						await runOffline(3.9, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							ctx.transport.setLoopPoints("0:1:0", "0:3:0");
							ctx.transport.loop = true;
							ctx.transport.schedule((t) => startHits.push(t), "0:1:0");
							ctx.transport.schedule((t) => midHits.push(t), "0:2:0");
							ctx.transport.schedule((t) => preEndHits.push(t), "575i");
							ctx.transport.schedule((t) => endHits.push(t), "0:3:0");
							ctx.transport.on("loop", (t) => loopEmits.push(t));
							ctx.transport.start(0);
						});
						const startExp = [0.5, 1.5, 2.5, 3.5];
						const midExp = [1.0, 2.0, 3.0];
						const preEndExp = [
							1.5 - 1 / 384,
							2.5 - 1 / 384,
							3.5 - 1 / 384,
						];
						const loopEmitExp = [1.5, 2.5, 3.5];

						const rStart = summarizeEventErrors(startHits, startExp, 0.05);
						const rMid = summarizeEventErrors(midHits, midExp, 0.05);
						const rPre = summarizeEventErrors(preEndHits, preEndExp, 0.05);
						const rLoop = summarizeEventErrors(loopEmits, loopEmitExp, 0.05);
						const noEndFires = endHits.length === 0;
						const maxErrMs = Math.max(
							rStart.maxErrMs,
							rMid.maxErrMs,
							rPre.maxErrMs,
							rLoop.maxErrMs
						);
						const passed =
							rStart.passed &&
							rMid.passed &&
							rPre.passed &&
							rLoop.passed &&
							noEndFires;
						return {
							events:
								startHits.length +
								midHits.length +
								preEndHits.length +
								endHits.length,
							maxErrMs,
							meanErrMs:
								(rStart.meanErrMs + rMid.meanErrMs + rPre.meanErrMs) / 3,
							driftMs: rStart.driftMs,
							passed,
							detail: `start=${startHits.length}/4, mid=${midHits.length}/3, 575i=${preEndHits.length}/3, atEnd=${endHits.length}/0, loops=${loopEmits.length}/3`,
						};
					},
				},
				{
					id: "loop_part_playbackrate_offset",
					category: "loop",
					probe: "H-12",
					async run() {
						const hits = [];
						await runOffline(2.4, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							const part = new Tone.Part(
								(t, note) => hits.push({ t, note }),
								[
									[0, "A"],
									["4n", "B"],
									["2n", "C"],
									["2n.", "D"],
								]
							);
							part.loop = true;
							part.loopStart = 0;
							part.loopEnd = "1m";
							part.playbackRate = 2;
							// Start at transport time "4n" (0.5s) from offset "4n" (note B)
							part.start("4n", "4n");
							ctx.transport.start(0);
						});
						// At playbackRate=2, 1m loop = 1.0s, quarter note step = 0.25s
						// Starting at 0.5s from offset "4n" (B): B@0.5, C@0.75, D@1.0, A@1.25, B@1.5, C@1.75, D@2.0, A@2.25
						const expected = [
							{ t: 0.5, note: "B" },
							{ t: 0.75, note: "C" },
							{ t: 1.0, note: "D" },
							{ t: 1.25, note: "A" },
							{ t: 1.5, note: "B" },
							{ t: 1.75, note: "C" },
							{ t: 2.0, note: "D" },
							{ t: 2.25, note: "A" },
						];
						const res = summarizeEventErrors(
							hits.map((h) => h.t),
							expected.map((e) => e.t),
							0.05
						);
						const notesOk =
							hits.map((h) => h.note).join(",") ===
							expected.map((e) => e.note).join(",");
						const firstHit = hits[0]
							? `${hits[0].note}@${hits[0].t.toFixed(3)}s`
							: "none";
						return {
							events: hits.length,
							maxErrMs: res.maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs: res.driftMs,
							passed: res.passed && notesOk,
							detail: `first=${firstHit} (exp B@0.500s), count=${hits.length}/${expected.length}, notesOk=${notesOk}`,
						};
					},
				},
				{
					id: "repeat_fractional_tick_start",
					category: "loop",
					probe: "H-04",
					async run() {
						const startOffset = 0.001; // 0.384 ticks at 120 BPM, PPQ=192
						const times = [];
						await runOffline(3.9, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							ctx.transport.scheduleRepeat(
								(t) => times.push(t),
								"4n",
								startOffset
							);
							ctx.transport.start(0);
						});
						const expected = Array.from(
							{ length: 8 },
							(_, k) => startOffset + k * 0.5
						);
						const res = summarizeEventErrors(times, expected, 0.05);
						return {
							events: res.events,
							maxErrMs: res.maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs: res.driftMs,
							passed: res.passed,
							detail: `first=${times[0] !== undefined ? (times[0] * 1000).toFixed(4) : "N/A"}ms (exp 1.0000ms), count=${res.events}/${expected.length}`,
						};
					},
				},

				// =========================================================
				// 4. Pause / Resume, Seeks, Time Signatures & Units
				// =========================================================
				{
					id: "pause_resume_events_and_ticks",
					category: "pause_seek",
					probe: "H-25",
					async run() {
						const times = [];
						let ticksAt15 = 0;
						let secsAt15 = 0;
						let ticksAt25 = 0;
						let secsAt25 = 0;
						await runOffline(3.9, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							ctx.transport.scheduleRepeat((t) => times.push(t), "4n", 0);
							ctx.transport.start(0);
							ctx.transport.pause(1.0);
							ctx.transport.start(2.0);
							ticksAt15 = ctx.transport.getTicksAtTime(1.5);
							secsAt15 = ctx.transport.getSecondsAtTime(1.5);
							ticksAt25 = ctx.transport.getTicksAtTime(2.5);
							secsAt25 = ctx.transport.getSecondsAtTime(2.5);
						});
						// [0, 1): beats 0 (0.0), 1 (0.5); pause at 1.0 holds beat 2 until resume at 2.0
						// [2, 4): beats 2 (2.0), 3 (2.5), 4 (3.0), 5 (3.5)
						const expected = [0.0, 0.5, 2.0, 2.5, 3.0, 3.5];
						const res = summarizeEventErrors(times, expected, 0.05);
						const stateErrMs = Math.max(
							(Math.abs(ticksAt15 - 384) / 384) * 1000,
							Math.abs(secsAt15 - 1.0) * 1000,
							(Math.abs(ticksAt25 - 576) / 384) * 1000,
							Math.abs(secsAt25 - 1.5) * 1000
						);
						const maxErrMs = Math.max(res.maxErrMs, stateErrMs);
						const firedStr = times.map((t) => t.toFixed(2)).join(",");
						return {
							events: res.events,
							maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs: res.driftMs,
							passed: res.passed && stateErrMs <= 0.05,
							detail: `events=${res.events}/6 [${firedStr}], @1.5s=${ticksAt15.toFixed(0)}i/${secsAt15.toFixed(3)}s, @2.5s=${ticksAt25.toFixed(0)}i/${secsAt25.toFixed(3)}s`,
						};
					},
				},
				{
					id: "pause_resume_nextSubdivision",
					category: "pause_seek",
					probe: "H-02",
					async run() {
						const probeTargets = [
							{ targetNow: 0.25, pauseShift: 0, label: "pre@0.25s" },
							{ targetNow: 2.25, pauseShift: 1.0, label: "post@2.25s" },
							{ targetNow: 2.6, pauseShift: 1.0, label: "post@2.60s" },
						];
						const results = [];
						await runOffline(3.2, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							ctx.transport.start(0);
							ctx.transport.pause(1.0);
							ctx.transport.start(2.0);
							let idx = 0;
							ctx.on("tick", () => {
								while (
									idx < probeTargets.length &&
									ctx.now() >= probeTargets[idx].targetNow
								) {
									const p = probeTargets[idx];
									const now = ctx.now();
									const transportSecs = now - p.pauseShift;
									const rem = 0.5 - (transportSecs % 0.5);
									const expectedNext = now + rem;
									const actualNext = ctx.transport.nextSubdivision("4n");
									const actualAt = Tone.Time("@4n").toSeconds();
									results.push({
										label: p.label,
										now,
										expectedNext,
										actualNext,
										actualAt,
										errNextMs: (actualNext - expectedNext) * 1000,
										errAtMs: (actualAt - expectedNext) * 1000,
									});
									idx++;
								}
							});
						});
						let maxErrMs = 0;
						let sumErrMs = 0;
						let worstSigned = 0;
						for (const r of results) {
							const e = Math.max(Math.abs(r.errNextMs), Math.abs(r.errAtMs));
							if (e > maxErrMs) {
								maxErrMs = e;
								worstSigned =
									Math.abs(r.errNextMs) >= Math.abs(r.errAtMs)
										? r.errNextMs
										: r.errAtMs;
							}
							sumErrMs += e;
						}
						const passed =
							results.length === probeTargets.length && maxErrMs <= 0.05;
						const post = results.find((r) => r.label === "post@2.25s");
						return {
							events: results.length * 2,
							maxErrMs,
							meanErrMs: results.length > 0 ? sumErrMs / results.length : 0,
							driftMs: worstSigned,
							passed,
							detail: post
								? `post@2.25s: nextSub=${post.actualNext.toFixed(3)}s, @4n=${post.actualAt.toFixed(3)}s (exp ${post.expectedNext.toFixed(3)}s)`
								: "probe missing",
						};
					},
				},
				{
					id: "seek_ticks_listener_order",
					category: "pause_seek",
					probe: "H-12",
					async run() {
						const observations = [];
						await runOffline(1.0, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							let expectedTicks = 0;
							ctx.transport.on("ticks", () => {
								observations.push({
									phase: "listener",
									observed: ctx.transport.ticks,
									expected: expectedTicks,
								});
							});
							// Stopped seek: 0 -> 384
							expectedTicks = 384;
							ctx.transport.ticks = 384;
							observations.push({
								phase: "after_stopped_seek",
								observed: ctx.transport.ticks,
								expected: 384,
							});
							// Paused seek: start(0), pause(0.25), then seek at 0.5 -> 576
							ctx.transport.start(0);
							ctx.transport.pause(0.25);
							let didPauseSeek = false;
							ctx.on("tick", () => {
								if (!didPauseSeek && ctx.now() >= 0.5) {
									didPauseSeek = true;
									expectedTicks = 576;
									ctx.transport.ticks = 576;
									observations.push({
										phase: "after_paused_seek",
										observed: ctx.transport.ticks,
										expected: 576,
									});
								}
							});
						});
						let maxTickErr = 0;
						let sumErrMs = 0;
						let worstSignedMs = 0;
						for (const o of observations) {
							const diff = o.observed - o.expected;
							const absMs = (Math.abs(diff) / 384) * 1000;
							sumErrMs += absMs;
							if (Math.abs(diff) > maxTickErr) {
								maxTickErr = Math.abs(diff);
								worstSignedMs = (diff / 384) * 1000;
							}
						}
						const maxErrMs = (maxTickErr / 384) * 1000;
						const meanErrMs =
							observations.length > 0 ? sumErrMs / observations.length : 0;
						const listenerObs = observations.filter(
							(o) => o.phase === "listener"
						);
						const passed = listenerObs.length === 2 && maxTickErr === 0;
						return {
							events: observations.length,
							maxErrMs,
							meanErrMs,
							driftMs: worstSignedMs,
							passed,
							detail: listenerObs
								.map((o) => `obs=${o.observed}i(exp ${o.expected}i)`)
								.join(", "),
						};
					},
				},
				{
					id: "timesig_fractional_roundtrip",
					category: "pause_seek",
					probe: "H-07",
					async run() {
						const checks = [];
						await runOffline(0.1, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							const sigs = [
								{ sig: [7, 8], label: "7/8" },
								{ sig: [5, 8], label: "5/8" },
							];
							const positions = ["0:0:0", "0:2:0", "1:0:0", "1:1:2", "2:0:0"];
							for (const { sig, label } of sigs) {
								ctx.transport.timeSignature = sig;
								for (const pos of positions) {
									const origTicks = Tone.Ticks(pos).toTicks();
									const bbs = Tone.Ticks(origTicks).toBarsBeatsSixteenths();
									const roundTripTicks = Tone.Ticks(bbs).toTicks();
									const errTicks = roundTripTicks - origTicks;
									const errMs = (errTicks / 384) * 1000;
									checks.push({
										label,
										pos,
										bbs,
										origTicks,
										roundTripTicks,
										errMs,
									});
								}
							}
						});
						let maxErrMs = 0;
						let sumErrMs = 0;
						let worst = checks[0];
						for (const c of checks) {
							const a = Math.abs(c.errMs);
							sumErrMs += a;
							if (a > maxErrMs) {
								maxErrMs = a;
								worst = c;
							}
						}
						return {
							events: checks.length,
							maxErrMs,
							meanErrMs: sumErrMs / checks.length,
							driftMs: worst ? worst.errMs : 0,
							passed: maxErrMs <= 0.05,
							detail: worst
								? `worst [${worst.label}] "${worst.pos}" -> "${worst.bbs}" (${worst.origTicks}i -> ${worst.roundTripTicks}i)`
								: "none",
						};
					},
				},
				{
					id: "unit_conversions_ticks_freq",
					category: "pause_seek",
					probe: "H-08",
					async run() {
						const checks = [];
						await runOffline(0.1, 44100, (ctx) => {
							ctx.transport.bpm.value = 120; // 384 ticks/s, 192 ticks/beat
							const cases = [
								{
									expr: 'Ticks("44100samples")',
									actual: Tone.Ticks("44100samples").toTicks(),
									expected: 384,
								},
								{
									expr: 'Ticks("22050samples")',
									actual: Tone.Ticks("22050samples").toTicks(),
									expected: 192,
								},
								{
									expr: 'Ticks("2hz")',
									actual: Tone.Ticks("2hz").toTicks(),
									expected: 192,
								},
								{
									expr: 'Ticks("4hz")',
									actual: Tone.Ticks("4hz").toTicks(),
									expected: 96,
								},
								{
									expr: 'Frequency("2n").toTicks()',
									actual: Tone.Frequency("2n").toTicks(),
									expected: 384,
								},
								{
									expr: 'Frequency("4n").toTicks()',
									actual: Tone.Frequency("4n").toTicks(),
									expected: 192,
								},
								{
									expr: 'Frequency("8n").toTicks()',
									actual: Tone.Frequency("8n").toTicks(),
									expected: 96,
								},
							];
							for (const c of cases) {
								const errTicks = c.actual - c.expected;
								checks.push({
									expr: c.expr,
									actual: c.actual,
									expected: c.expected,
									errMs: (errTicks / 384) * 1000,
								});
							}
						});
						let maxErrMs = 0;
						let sumErrMs = 0;
						let worst = checks[0];
						for (const c of checks) {
							const a = Math.abs(c.errMs);
							sumErrMs += a;
							if (a > maxErrMs) {
								maxErrMs = a;
								worst = c;
							}
						}
						const failedExprs = checks
							.filter((c) => Math.abs(c.errMs) > 0.05)
							.map((c) => `${c.expr}=${c.actual}(exp ${c.expected})`);
						return {
							events: checks.length,
							maxErrMs,
							meanErrMs: sumErrMs / checks.length,
							driftMs: worst ? worst.errMs : 0,
							passed: maxErrMs <= 0.05,
							detail:
								failedExprs.length > 0
									? failedExprs.slice(0, 3).join("; ")
									: "all 7 unit conversions exact",
						};
					},
				},

				// =========================================================
				// 5. SyncedSignal lookahead accuracy
				// =========================================================
				{
					id: "synced_signal_lookahead_ramp",
					category: "synced_signal",
					probe: "H-05",
					async run() {
						// OfflineContext at 3000 Hz => 128/3000 = 42.67ms per clock batch,
						// faithfully reproducing real-time Context updateInterval=50ms lookahead
						// batches using 100% public OfflineContext API.
						const sampleRate = 3000;
						const duration = 1.2;
						const { buffer } = await runOffline(
							duration,
							sampleRate,
							(ctx) => {
								ctx.transport.bpm.value = 120;
								const sig = new Tone.SyncedSignal(0).toDestination();
								sig.setValueAtTime(0, 0);
								sig.linearRampToValueAtTime(1, 1.0);
								ctx.transport.start(0);
							},
							true
						);
						const samples = buffer.get().getChannelData(0);
						const startSample = Math.floor(0.05 * sampleRate);
						const endSample = Math.floor(0.95 * sampleRate);
						let maxAbsErr = 0;
						let worstSignedErr = 0;
						let sumSqErr = 0;
						let sumAbsErr = 0;
						let count = 0;
						for (let i = startSample; i < endSample; i++) {
							const t = i / sampleRate;
							const ideal = Math.min(1, Math.max(0, t));
							const diff = samples[i] - ideal;
							const absDiff = Math.abs(diff);
							if (absDiff > maxAbsErr) {
								maxAbsErr = absDiff;
								worstSignedErr = diff;
							}
							sumSqErr += diff * diff;
							sumAbsErr += absDiff;
							count++;
						}
						// Slope is 1.0 unit/second, so value error * 1000 == equivalent time lead/lag in ms
						const maxErrMs = maxAbsErr * 1000;
						const meanErrMs = (sumAbsErr / count) * 1000;
						const rmsErrMs = Math.sqrt(sumSqErr / count) * 1000;
						const driftMs = worstSignedErr * 1000;
						// At 120 BPM PPQ=192, 1 tick = 2.604ms; allow 5.0ms for staircase quantization
						const passed = maxErrMs <= 5.0;
						buffer.dispose();
						return {
							events: count,
							maxErrMs,
							meanErrMs,
							driftMs,
							passed,
							detail: `42.7ms batch ramp [0.05..0.95s]: rmsErr=${rmsErrMs.toFixed(2)}ms, maxLead=${driftMs.toFixed(2)}ms`,
						};
					},
				},

				// =========================================================
				// 6. Stop/Subtick/Memo/Event-Contract Hardening Probes
				// =========================================================
				{
					id: "stop_no_phantom_tick0",
					category: "pause_seek",
					probe: "H-25b",
					async run() {
						const fires = [];
						await runOffline(3.0, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							ctx.transport.schedule((t) => fires.push(t), 0);
							ctx.transport.start(0).stop(2.0);
						});
						const expected = [0.0];
						const res = summarizeEventErrors(fires, expected, 0.05);
						let extraErrMs = 0;
						let driftMs = res.driftMs;
						if (fires.length > 1) {
							extraErrMs = Math.abs(fires[fires.length - 1] - 0) * 1000;
							driftMs = fires[fires.length - 1] * 1000;
						} else if (fires.length === 0) {
							extraErrMs = 2000;
							driftMs = -2000;
						}
						const maxErrMs = Math.max(res.maxErrMs, extraErrMs);
						const firedStr = fires.map((t) => `${t.toFixed(3)}s`).join(", ");
						return {
							events: fires.length,
							maxErrMs,
							meanErrMs: fires.length > 1 ? maxErrMs / fires.length : res.meanErrMs,
							driftMs,
							passed: res.passed,
							detail: `fired=${fires.length}/1 [${firedStr}]${fires.length > 1 ? " (phantom tick-0 on stop)" : ""}`,
						};
					},
				},
				{
					id: "repeat_subtick_interval",
					category: "loop",
					probe: "H-04b",
					async run() {
						const stepSec = 0.25 / 384; // exact 0.25 ticks at 120 BPM (PPQ=192)
						const fires = [];
						await runOffline(0.1, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							ctx.transport.scheduleRepeat(
								(t) => fires.push(t),
								stepSec,
								0,
								"2i"
							);
							ctx.transport.start(0);
						});
						const expected = Array.from({ length: 8 }, (_, k) => k * stepSec);
						const res = summarizeEventErrors(fires, expected, 0.05);
						const missedSpanMs =
							fires.length < expected.length
								? (expected[expected.length - 1] -
										(fires.length > 0 ? fires[fires.length - 1] : 0)) *
									1000
								: 0;
						const maxErrMs = Math.max(res.maxErrMs, missedSpanMs);
						const driftMs =
							fires.length < expected.length ? -missedSpanMs : res.driftMs;
						return {
							events: fires.length,
							maxErrMs,
							meanErrMs: res.meanErrMs,
							driftMs,
							passed: res.passed,
							detail: `0.25i x 2i @ 120 BPM: fired=${fires.length}/${expected.length}${fires.length < expected.length ? ` (dropped ${expected.length - fires.length})` : ""}`,
						};
					},
				},
				{
					id: "ticksource_memo_bpm_and_stop",
					category: "pause_seek",
					probe: "TickMemo",
					async run() {
						let beforeBpm = 0;
						let afterBpm = 0;
						await runOffline(0.1, 8000, (ctx) => {
							ctx.transport.bpm.setValueAtTime(120, 0);
							ctx.transport.start(0).pause(2);
							beforeBpm = ctx.transport.getTicksAtTime(3);
							ctx.transport.bpm.setValueAtTime(240, 0);
							afterBpm = ctx.transport.getTicksAtTime(3);
						});

						let at15 = 0;
						let at25 = 0;
						let secsAt25 = 0;
						let at35 = 0;
						await runOffline(0.1, 8000, (ctx) => {
							ctx.transport.bpm.setValueAtTime(120, 0);
							ctx.transport.start(0).pause(1).stop(2).start(3);
							at15 = ctx.transport.getTicksAtTime(1.5);
							at25 = ctx.transport.getTicksAtTime(2.5);
							secsAt25 = ctx.transport.getSecondsAtTime(2.5);
							at35 = ctx.transport.getTicksAtTime(3.5);
						});

						const signedErrsMs = [
							((beforeBpm - 768) / 384) * 1000,
							((afterBpm - 1536) / 768) * 1000,
							((at15 - 384) / 384) * 1000,
							(at25 / 384) * 1000,
							secsAt25 * 1000,
							((at35 - 192) / 384) * 1000,
						];
						let maxErrMs = 0;
						let sumErrMs = 0;
						let worstSigned = 0;
						for (const e of signedErrsMs) {
							const a = Math.abs(e);
							sumErrMs += a;
							if (a > maxErrMs) {
								maxErrMs = a;
								worstSigned = e;
							}
						}
						const passed = maxErrMs <= 0.05;
						return {
							events: signedErrsMs.length,
							maxErrMs,
							meanErrMs: sumErrMs / signedErrsMs.length,
							driftMs: worstSigned,
							passed,
							detail: `bpm240@3s=${afterBpm.toFixed(0)}i(exp 1536i), postStop@2.5s=${at25.toFixed(0)}i(exp 0i), resume@3.5s=${at35.toFixed(0)}i(exp 192i)`,
						};
					},
				},
				{
					id: "sequence_loop_source_sync_contract",
					category: "pause_seek",
					probe: "H-12c/H-37",
					async run() {
						let loopMuteInitial = false;
						let loopFires = 0;
						let seqStateDuringPlay = "stopped";
						const seqAFires = [];
						const seqBFires = [];
						await runOffline(0.9, 8000, (ctx) => {
							ctx.transport.bpm.value = 120;
							const loop = new Tone.Loop({
								callback: () => {
									loopFires++;
								},
								interval: "4n",
								mute: true,
							}).start(0);
							loopMuteInitial = loop.mute;

							const seqA = new Tone.Sequence(
								(t, v) => seqAFires.push({ t, v }),
								["C4", "E4"],
								"4n"
							).start(0);
							const seqB = new Tone.Sequence(
								(t, v) => seqBFires.push({ t, v }),
								["G4", "B4"],
								"4n"
							).start(0);
							seqB.cancel(0);

							let sampled = false;
							ctx.on("tick", () => {
								if (!sampled && ctx.now() >= 0.25) {
									sampled = true;
									seqStateDuringPlay = seqA.state;
								}
							});
							ctx.transport.start(0);
						});

						const sampleRate = 8000;
						const { buffer } = await runOffline(
							1.4,
							sampleRate,
							(ctx) => {
								ctx.transport.bpm.value = 120;
								const osc = new Tone.Oscillator(440, "sine").toDestination();
								osc.sync().start(0).stop(1.0).stop(0.5).start(0.75);
								ctx.transport.start(0);
							},
							true
						);

						function sliceRms(samples, startSec, endSec) {
							const s = Math.max(0, Math.floor(startSec * sampleRate));
							const e = Math.min(samples.length, Math.floor(endSec * sampleRate));
							let sumSq = 0;
							for (let i = s; i < e; i++) {
								sumSq += samples[i] * samples[i];
							}
							return Math.sqrt(sumSq / Math.max(1, e - s));
						}

						let gapRms = 0;
						let preRms = 0;
						let postRms = 0;
						try {
							const ch = buffer.get().getChannelData(0);
							gapRms = sliceRms(ch, 0.55, 0.7);
							preRms = sliceRms(ch, 0.8, 0.95);
							postRms = sliceRms(ch, 1.05, 1.3);
						} finally {
							buffer.dispose();
						}

						const loopOk = loopMuteInitial === true && loopFires === 0;
						const seqStateOk =
							seqStateDuringPlay === "started" && seqAFires.length >= 2;
						const seqCancelOk = seqBFires.length === 0;
						const syncOk = gapRms < 1e-3 && preRms > 0.2 && postRms > 0.2;
						const passed = loopOk && seqStateOk && seqCancelOk && syncOk;
						return {
							events: 4,
							maxErrMs: passed ? 0 : null,
							meanErrMs: passed ? 0 : null,
							driftMs: passed ? 0 : null,
							passed,
							detail: `loopMute=${loopMuteInitial}(fires=${loopFires}), seqState=${seqStateDuringPlay}, seqCancelFires=${seqBFires.length}, syncPostRms=${postRms.toFixed(3)}(pre=${preRms.toFixed(3)}, gap=${gapRms.toFixed(4)})`,
						};
					},
				},
			];

			const selected = filterId
				? scenarios.filter((s) => s.id === filterId)
				: scenarios;

			if (selected.length === 0) {
				throw new Error(`No scenario matched --scenario "${filterId}"`);
			}

			const outputs = [];
			for (const s of selected) {
				const startMs = performance.now();
				const result = await s.run();
				const wallMs = performance.now() - startMs;
				outputs.push({
					id: s.id,
					category: s.category,
					probe: s.probe,
					wallMs,
					...result,
				});
			}

			return {
				toneVersion: Tone.version || "unknown",
				scenarios: outputs,
			};
		}, scenarioFilter);
	});
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const t0 = performance.now();
	const report = await runScenariosInChrome(args.scenarioFilter);
	const totalWallMs = performance.now() - t0;

	const header = [
		padRight("Scenario", 34),
		padRight("Probe", 10),
		padLeft("Events", 6),
		padLeft("MaxErr(ms)", 11),
		padLeft("Drift(ms)", 11),
		padRight("Status", 6),
		"Detail",
	].join(" | ");

	console.log(
		`Tone.js Scheduling Precision Report (Tone v${report.toneVersion}, wall=${totalWallMs.toFixed(0)}ms, mode=${args.strict ? "strict" : "report"})`
	);
	console.log("-".repeat(header.length + 34));
	console.log(header);
	console.log("-".repeat(header.length + 34));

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
				padRight(s.id, 34),
				padRight(s.probe, 10),
				padLeft(s.events, 6),
				padLeft(formatMs(s.maxErrMs), 11),
				padLeft(formatMs(s.driftMs), 11),
				padRight(s.passed ? "PASS" : "FAIL", 6),
				s.detail,
			].join(" | ")
		);
	}

	console.log("-".repeat(header.length + 34));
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
