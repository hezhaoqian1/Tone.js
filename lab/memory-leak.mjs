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
					"Usage: node lab/memory-leak.mjs [options]",
					"",
					"Options:",
					"  --strict           Exit non-zero if any leak scenario fails",
					"  --baseline-report  Report mode (exit 0 even when known leaks fail)",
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

function formatSigned(num) {
	if (num > 0) {
		return `+${num}`;
	}
	return String(num);
}

function formatHeapDelta(kb) {
	const sign = kb > 0 ? "+" : "";
	return `${sign}${kb.toFixed(1)}`;
}

const SCENARIO_IDS = [
	"signal_lifecycle_soak",
	"synth_monosynth_fmsynth_soak",
	"polysynth_future_dispose",
	"synced_signal_ctor_leak",
	"filter_rolloff_switching",
	"worklet_blob_url_leak",
	"interval_timeline_zero_dur_clear",
	"context_constants_and_ticker_blob",
	"context_interval_self_clear",
	"offline_context_dispose_transport",
	"sampler_active_sources_dispose",
	"long_transport_part_loop_soak",
	"channel_buses_cross_context",
	"solo_dispose_mute_and_map_leak",
	"meter_ctor_analyser_leak",
	"draw_and_signal_disconnect",
];

/**
 * Install in-page resource trackers (Blob URLs and native AudioNode edges)
 * without touching Tone.js source code.
 */
async function installPageTrackers(page) {
	await page.evaluate(() => {
		const activeBlobUrls = new Set();
		const nativeEdges = new Map();
		let blobCreated = 0;
		let blobRevoked = 0;

		const origCreateObjectURL = URL.createObjectURL.bind(URL);
		const origRevokeObjectURL = URL.revokeObjectURL.bind(URL);

		URL.createObjectURL = function trackedCreateObjectURL(obj) {
			const url = origCreateObjectURL(obj);
			activeBlobUrls.add(url);
			blobCreated++;
			return url;
		};

		URL.revokeObjectURL = function trackedRevokeObjectURL(url) {
			if (activeBlobUrls.delete(url)) {
				blobRevoked++;
			}
			return origRevokeObjectURL(url);
		};

		const origConnect = AudioNode.prototype.connect;
		const origDisconnect = AudioNode.prototype.disconnect;

		AudioNode.prototype.connect = function trackedConnect(dest, ...rest) {
			const ret = origConnect.call(this, dest, ...rest);
			const isParam =
				typeof AudioParam !== "undefined" && dest instanceof AudioParam;
			const output = rest[0] === undefined ? 0 : rest[0];
			const input = isParam ? -1 : rest[1] === undefined ? 0 : rest[1];
			let edges = nativeEdges.get(this);
			if (!edges) {
				edges = [];
				nativeEdges.set(this, edges);
			}
			const exists = edges.some(
				(e) => e.dest === dest && e.output === output && e.input === input
			);
			if (!exists) {
				edges.push({ dest, output, input });
			}
			return ret;
		};

		AudioNode.prototype.disconnect = function trackedDisconnect(...args) {
			const ret = origDisconnect.apply(this, args);
			const edges = nativeEdges.get(this);
			if (!edges) {
				return ret;
			}
			if (args.length === 0) {
				nativeEdges.delete(this);
				return ret;
			}
			let remaining;
			if (typeof args[0] === "number") {
				const output = args[0];
				remaining = edges.filter((e) => e.output !== output);
			} else if (args[0] && typeof args[0] === "object") {
				const dest = args[0];
				if (args.length === 1) {
					remaining = edges.filter((e) => e.dest !== dest);
				} else if (args.length === 2) {
					const output = args[1];
					remaining = edges.filter(
						(e) => !(e.dest === dest && e.output === output)
					);
				} else {
					const output = args[1];
					const input = args[2];
					remaining = edges.filter(
						(e) =>
							!(
								e.dest === dest &&
								e.output === output &&
								e.input === input
							)
					);
				}
			} else {
				remaining = edges;
			}
			if (remaining.length === 0) {
				nativeEdges.delete(this);
			} else {
				nativeEdges.set(this, remaining);
			}
			return ret;
		};

		window.__labTrackers = {
			reset() {
				activeBlobUrls.clear();
				nativeEdges.clear();
				blobCreated = 0;
				blobRevoked = 0;
			},
			snapshot() {
				let edgeCount = 0;
				for (const edges of nativeEdges.values()) {
					edgeCount += edges.length;
				}
				return {
					activeBlobUrls: activeBlobUrls.size,
					blobCreated,
					blobRevoked,
					nativeEdges: edgeCount,
				};
			},
		};
	});
}

async function measureHeap(cdpClient) {
	await cdpClient.send("HeapProfiler.collectGarbage");
	await cdpClient.send("HeapProfiler.collectGarbage");
	const { metrics } = await cdpClient.send("Performance.getMetrics");
	const map = new Map(metrics.map((m) => [m.name, m.value]));
	return {
		jsHeapKB: (map.get("JSHeapUsedSize") || 0) / 1024,
		domNodes: map.get("Nodes") || 0,
	};
}

/**
 * Execute a single leak scenario inside headless Chrome.
 */
async function runSingleScenario(page, cdpClient, scenarioId) {
	await page.evaluate(() => {
		window.__labTrackers.reset();
	});
	const heapBefore = await measureHeap(cdpClient);

	const startMs = performance.now();
	const result = await page.evaluate(async (id) => {
		const Tone = window.Tone;
		const trackers = window.__labTrackers;

		function getTimeoutCount(ctx) {
			if (ctx._timeoutMap instanceof Map) {
				return ctx._timeoutMap.size;
			}
			return ctx._timeouts ? ctx._timeouts.length : 0;
		}

		function getScheduledEventCount(transport) {
			if (!transport._scheduledEvents) {
				return 0;
			}
			if (transport._scheduledEvents instanceof Map) {
				return transport._scheduledEvents.size;
			}
			return Object.keys(transport._scheduledEvents).length;
		}

		function makeTestAudioBuffer(ctx, durationSec = 0.5) {
			const len = Math.floor(ctx.sampleRate * durationSec);
			const raw = ctx.rawContext.createBuffer(1, len, ctx.sampleRate);
			const ch = raw.getChannelData(0);
			for (let i = 0; i < len; i++) {
				ch[i] = Math.sin((2 * Math.PI * 261.63 * i) / ctx.sampleRate) * 0.5;
			}
			return new Tone.ToneAudioBuffer(raw);
		}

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

		const scenarios = {
			// 1. Signal lifecycle soak (probes H-10: ToneConstantSource.dispose timeout + Param swappable GainNode)
			async signal_lifecycle_soak() {
				const cycles = 200;
				return await withOffline(1.0, 44100, (ctx) => {
					// Warm up destination node before baseline snapshot
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					for (let i = 0; i < cycles; i++) {
						const sig = new Tone.Signal(440).toDestination();
						sig.setValueAtTime(880, 0.1);
						sig.dispose();
					}
					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const passed =
						timeoutDelta === 0 &&
						snap.activeBlobUrls === 0 &&
						snap.nativeEdges === 0;
					return {
						probe: "H-10",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak: 0,
						passed,
						detail: `timeouts=${timeoutDelta}, nativeEdges=${snap.nativeEdges}`,
					};
				});
			},

			// 2. Composite instrument lifecycle soak (Synth, MonoSynth, FMSynth)
			async synth_monosynth_fmsynth_soak() {
				const cycles = 100;
				return await withOffline(1.0, 44100, (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					for (let i = 0; i < cycles; i++) {
						const s = new Tone.Synth().toDestination();
						s.triggerAttackRelease("C4", 0.05, 0);
						s.dispose();

						const m = new Tone.MonoSynth().toDestination();
						m.triggerAttackRelease("A3", 0.05, 0);
						m.dispose();

						const f = new Tone.FMSynth().toDestination();
						f.triggerAttackRelease("E4", 0.05, 0);
						f.dispose();
					}
					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const passed =
						timeoutDelta === 0 &&
						snap.activeBlobUrls === 0 &&
						snap.nativeEdges === 0;
					return {
						probe: "lifecycle",
						cycles: cycles * 3,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak: 0,
						passed,
						detail: `300 synths: timeouts=${timeoutDelta}, nativeEdges=${snap.nativeEdges}`,
					};
				});
			},

			// 3. PolySynth future scheduled attack/release + dispose (probes H-09)
			async polysynth_future_dispose() {
				const cycles = 50;
				return await withOffline(2.0, 44100, (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					let leakedVoices = 0;
					for (let i = 0; i < cycles; i++) {
						const poly = new Tone.PolySynth(Tone.Synth).toDestination();
						poly.triggerAttackRelease(["C4", "E4", "G4"], 0.2, 0.5);
						poly.releaseAll(0.6);
						poly.dispose();
						leakedVoices += poly.activeVoices;
					}
					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const passed =
						timeoutDelta === 0 &&
						snap.activeBlobUrls === 0 &&
						snap.nativeEdges === 0 &&
						leakedVoices === 0;
					return {
						probe: "H-09",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak: leakedVoices,
						passed,
						detail: `future-scheduled dispose: timeouts=${timeoutDelta}, nativeEdges=${snap.nativeEdges}, activeVoices=${leakedVoices}`,
					};
				});
			},

			// 4. SyncedSignal constructor ToneConstantSource leak (probes H-05)
			async synced_signal_ctor_leak() {
				const cycles = 100;
				return await withOffline(1.0, 44100, (ctx) => {
					void ctx.destination;
					void ctx.transport;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					const ev0 = getScheduledEventCount(ctx.transport);
					for (let i = 0; i < cycles; i++) {
						const sig = new Tone.SyncedSignal(0).toDestination();
						sig.linearRampToValueAtTime(1, 0.5);
						sig.dispose();
					}
					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const schedDelta = getScheduledEventCount(ctx.transport) - ev0;
					const passed =
						timeoutDelta === 0 &&
						snap.nativeEdges === 0 &&
						schedDelta === 0;
					return {
						probe: "H-05",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak: schedDelta,
						passed,
						detail: `ctor+dispose x100: timeouts=${timeoutDelta}, nativeEdges=${snap.nativeEdges}, schedEvents=${schedDelta}`,
					};
				});
			},

			// 5. Filter repeated rolloff switching (probes H-19)
			async filter_rolloff_switching() {
				const cycles = 100;
				return await withOffline(1.0, 44100, (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					const filter = new Tone.Filter(1000, "lowpass", -12).toDestination();
					const rolloffs = [-12, -24, -48, -96];
					const discardedFilters = [];
					for (let i = 0; i < cycles; i++) {
						if (Array.isArray(filter._filters)) {
							discardedFilters.push(...filter._filters);
						}
						filter.rolloff = rolloffs[i % rolloffs.length];
					}
					const undisposedDiscarded = discardedFilters.filter(
						(f) => !f.disposed
					).length;
					const midSnap = trackers.snapshot();
					filter.dispose();
					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const passed =
						timeoutDelta === 0 &&
						snap.nativeEdges === 0 &&
						undisposedDiscarded === 0 &&
						midSnap.nativeEdges <= 30;
					return {
						probe: "H-19",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak: undisposedDiscarded,
						passed,
						detail: `undisposedOldBiquads=${undisposedDiscarded}/${discardedFilters.length}, midEdges=${midSnap.nativeEdges}, postEdges=${snap.nativeEdges}`,
					};
				});
			},

			// 6. ToneAudioWorklet Blob URL leak in BitCrusher & Freeverb (probes H-14)
			async worklet_blob_url_leak() {
				const cycles = 20;
				trackers.reset();
				let totalTimeoutDelta = 0;
				let totalEdgeDelta = 0;
				for (let i = 0; i < cycles; i++) {
					await withOffline(0.05, 44100, async (ctx) => {
						void ctx.destination;
						const t0 = getTimeoutCount(ctx);
						const edgesBefore = trackers.snapshot().nativeEdges;
						const crusher = new Tone.BitCrusher().toDestination();
						const freeverb = new Tone.Freeverb().toDestination();
						const buf = await ctx.render(false);
						buf.dispose();
						crusher.dispose();
						freeverb.dispose();
						totalTimeoutDelta += getTimeoutCount(ctx) - t0;
						totalEdgeDelta += trackers.snapshot().nativeEdges - edgesBefore;
					});
				}
				const snap = trackers.snapshot();
				const passed = snap.activeBlobUrls === 0;
				return {
					probe: "H-14",
					cycles,
					timeoutDelta: totalTimeoutDelta,
					blobUrlDelta: snap.activeBlobUrls,
					nativeConnDelta: totalEdgeDelta,
					stateLeak: 0,
					passed,
					detail: `BitCrusher+Freeverb x${cycles}: blobCreated=${snap.blobCreated}, blobRevoked=${snap.blobRevoked}, unrevoked=${snap.activeBlobUrls}`,
				};
			},

			// 7. IntervalTimeline zero-duration scheduleRepeat + clear leak (probes H-12)
			async interval_timeline_zero_dur_clear() {
				const cycles = 100;
				return await withOffline(1.0, 8000, (ctx) => {
					void ctx.transport;
					trackers.reset();
					const rep0 = ctx.transport._repeatedEvents.length;
					const sched0 = getScheduledEventCount(ctx.transport);
					for (let i = 0; i < cycles; i++) {
						const eventId = ctx.transport.scheduleRepeat(() => {}, "4n", 0, 0);
						ctx.transport.clear(eventId);
					}
					const repDelta = ctx.transport._repeatedEvents.length - rep0;
					const schedDelta = getScheduledEventCount(ctx.transport) - sched0;
					const stateLeak = repDelta + schedDelta;
					const passed = repDelta === 0 && schedDelta === 0;
					return {
						probe: "H-12",
						cycles,
						timeoutDelta: 0,
						blobUrlDelta: 0,
						nativeConnDelta: 0,
						stateLeak,
						passed,
						detail: `zero-dur clear x${cycles}: repeatedEvents=${repDelta}, scheduledEvents=${schedDelta}`,
					};
				});
			},

			// 8. Context._constants Map leak & Ticker worker Blob URL leak (probes H-11a)
			async context_constants_and_ticker_blob() {
				const cycles = 10;
				trackers.reset();
				let leakedConstants = 0;
				for (let i = 0; i < cycles; i++) {
					const ctx = new Tone.Context({ clockSource: "worker" });
					ctx.getConstant(1);
					ctx.getConstant(2);
					await ctx.close();
					ctx.dispose();
					if (ctx._constants instanceof Map) {
						leakedConstants += ctx._constants.size;
					}
				}
				const snap = trackers.snapshot();
				const passed =
					snap.activeBlobUrls === 0 && leakedConstants === 0;
				return {
					probe: "H-11a",
					cycles,
					timeoutDelta: 0,
					blobUrlDelta: snap.activeBlobUrls,
					nativeConnDelta: snap.nativeEdges,
					stateLeak: leakedConstants,
					passed,
					detail: `worker Context x${cycles}: unrevokedBlobs=${snap.activeBlobUrls}, _constantsRemaining=${leakedConstants}`,
				};
			},

			// 9. Context.setInterval self-clear resurrection (probes H-11b)
			async context_interval_self_clear() {
				const cycles = 20;
				return await withOffline(2.0, 8000, async (ctx) => {
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					let totalFires = 0;
					for (let i = 0; i < cycles; i++) {
						let intervalId = -1;
						intervalId = ctx.setInterval(() => {
							totalFires++;
							ctx.clearInterval(intervalId);
						}, 0.2);
					}
					const buf = await ctx.render(false);
					buf.dispose();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const extraFires = totalFires - cycles;
					const passed = extraFires === 0 && timeoutDelta === 0;
					return {
						probe: "H-11b",
						cycles,
						timeoutDelta,
						blobUrlDelta: 0,
						nativeConnDelta: 0,
						stateLeak: extraFires,
						passed,
						detail: `self-clearing setInterval x${cycles}: fires=${totalFires}(exp ${cycles}), leftoverTimeouts=${timeoutDelta}`,
					};
				});
			},

			// 10. OfflineContext.dispose() leaves transport/destination undisposed (probes H-11c)
			async offline_context_dispose_transport() {
				const cycles = 20;
				trackers.reset();
				let undisposedCount = 0;
				for (let i = 0; i < cycles; i++) {
					const offline = new Tone.OfflineContext(1, 0.1, 8000);
					const tr = offline.transport;
					const dst = offline.destination;
					offline.dispose();
					if (!tr.disposed) {
						undisposedCount++;
					}
					if (!dst.disposed) {
						undisposedCount++;
					}
				}
				const snap = trackers.snapshot();
				const passed = undisposedCount === 0;
				return {
					probe: "H-11c",
					cycles,
					timeoutDelta: 0,
					blobUrlDelta: snap.activeBlobUrls,
					nativeConnDelta: snap.nativeEdges,
					stateLeak: undisposedCount,
					passed,
					detail: `OfflineContext.dispose() x${cycles}: undisposed transport+dest=${undisposedCount}/${cycles * 2}, nativeEdges=${snap.nativeEdges}`,
				};
			},

			// 11. Sampler triggerAttackRelease + dispose leaks _activeSources (probes H-21)
			async sampler_active_sources_dispose() {
				const cycles = 50;
				return await withOffline(2.0, 8000, (ctx) => {
					void ctx.destination;
					const sampleBuf = makeTestAudioBuffer(ctx, 0.5);
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					let remainingActive = 0;
					for (let i = 0; i < cycles; i++) {
						const sampler = new Tone.Sampler({
							urls: { C4: sampleBuf },
						}).toDestination();
						sampler.triggerAttackRelease(["C4", "E4", "G4", "B4"], 0.1, 0);
						sampler.dispose();
						if (sampler._activeSources instanceof Map) {
							for (const list of sampler._activeSources.values()) {
								remainingActive += list.length;
							}
						}
					}
					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					sampleBuf.dispose();
					const passed =
						timeoutDelta === 0 &&
						snap.nativeEdges === 0 &&
						remainingActive === 0;
					return {
						probe: "H-21",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak: remainingActive,
						passed,
						detail: `Sampler 4-note chord x${cycles}: leakedTimeouts=${timeoutDelta}, leakedEdges=${snap.nativeEdges}`,
					};
				});
			},

			// 12. Long-running Transport + Part + Loop soak (500 loop iterations)
			async long_transport_part_loop_soak() {
				const iterations = 500;
				return await withOffline(125.0, 8000, async (ctx) => {
					void ctx.transport;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					let callbackCount = 0;
					ctx.transport.bpm.value = 120;

					const loop = new Tone.Loop(() => {
						callbackCount++;
					}, "8n").start(0);

					const part = new Tone.Part(
						() => {
							callbackCount++;
						},
						[
							[0, "A"],
							["16n", "B"],
							["8n", "C"],
							["8n.", "D"],
						]
					);
					part.loop = true;
					part.loopStart = 0;
					part.loopEnd = "4n";
					part.start(0);

					const repeatId = ctx.transport.scheduleRepeat(
						() => {
							callbackCount++;
						},
						"8n",
						0
					);

					ctx.transport.start(0);
					const buf = await ctx.render(false);
					buf.dispose();

					loop.dispose();
					part.dispose();
					ctx.transport.clear(repeatId);
					ctx.transport.cancel(0);

					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const leftoverSched = getScheduledEventCount(ctx.transport);
					const leftoverRep = ctx.transport._repeatedEvents.length;
					const leftoverTl = ctx.transport._timeline.length;
					const stateLeak = leftoverSched + leftoverRep + leftoverTl;
					const passed =
						callbackCount >= iterations * 4 &&
						timeoutDelta === 0 &&
						stateLeak === 0 &&
						snap.activeBlobUrls === 0;
					return {
						probe: "soak",
						cycles: iterations,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak,
						passed,
						detail: `500 loops (${callbackCount} cbs): sched=${leftoverSched}, rep=${leftoverRep}, tl=${leftoverTl}, timeouts=${timeoutDelta}`,
					};
				});
			},

			// 13. Channel.buses cross-context crash & static Map retention (probes H-27)
			async channel_buses_cross_context() {
				const cycles = 10;
				const busName = "__lab_cross_ctx_fx";
				trackers.reset();
				let crossCtxErrors = 0;
				let audioPassedCount = 0;
				let pinnedBuses = 0;
				let totalTimeoutDelta = 0;
				let totalEdgeDelta = 0;
				let firstError = "";

				for (let i = 0; i < cycles; i++) {
					const prev = Tone.getContext();
					const ctx = new Tone.OfflineContext(1, 0.02, 8000);
					Tone.setContext(ctx);
					let src = null;
					let chSend = null;
					let chRecv = null;
					let sendKnob = null;
					try {
						void ctx.destination;
						const t0 = getTimeoutCount(ctx);
						const edgesBefore = trackers.snapshot().nativeEdges;

						const rawBuf = ctx.rawContext.createBuffer(1, 160, 8000);
						rawBuf.getChannelData(0).fill(0.5);
						src = ctx.createBufferSource();
						src.buffer = rawBuf;

						chSend = new Tone.Channel();
						chRecv = new Tone.Channel().toDestination();
						Tone.connect(src, chSend);

						let routed = false;
						try {
							sendKnob = chSend.send(busName);
							chRecv.receive(busName);
							routed = true;
						} catch (err) {
							crossCtxErrors++;
							if (!firstError) {
								firstError = err instanceof Error ? err.message : String(err);
							}
						}

						if (routed) {
							src.start(0);
							const rendered = await ctx.render(false);
							try {
								const ch = rendered.getChannelData(0);
								let peak = 0;
								for (let n = 0; n < ch.length; n++) {
									const a = Math.abs(ch[n]);
									if (a > peak) {
										peak = a;
									}
								}
								if (peak > 0.1) {
									audioPassedCount++;
								}
							} finally {
								rendered.dispose();
							}
						}

						src.disconnect();
						src = null;
						if (sendKnob) {
							sendKnob.dispose();
						}
						chSend.dispose();
						chRecv.dispose();
						totalTimeoutDelta += getTimeoutCount(ctx) - t0;
						totalEdgeDelta += trackers.snapshot().nativeEdges - edgesBefore;
					} finally {
						if (src) {
							try {
								src.disconnect();
							} catch {
								// Ignore already-disconnected source
							}
						}
						if (sendKnob && !sendKnob.disposed) {
							sendKnob.dispose();
						}
						if (chSend && !chSend.disposed) {
							chSend.dispose();
						}
						if (chRecv && !chRecv.disposed) {
							chRecv.dispose();
						}
						await ctx.close();
						ctx.dispose();
						Tone.setContext(prev);
					}
					if (
						Tone.Channel.buses instanceof Map &&
						(Tone.Channel.buses.has(busName) || Tone.Channel.buses.has(ctx))
					) {
						pinnedBuses++;
					}
				}

				const stateLeak =
					crossCtxErrors + (cycles - audioPassedCount) + pinnedBuses;
				const passed =
					crossCtxErrors === 0 &&
					audioPassedCount === cycles &&
					pinnedBuses === 0;
				return {
					probe: "H-27",
					cycles,
					timeoutDelta: totalTimeoutDelta,
					blobUrlDelta: trackers.snapshot().activeBlobUrls,
					nativeConnDelta: totalEdgeDelta,
					stateLeak,
					passed,
					detail: `send/recv x${cycles} ctxs: crossCtxErr=${crossCtxErrors}, audioOK=${audioPassedCount}/${cycles}, pinnedBuses=${pinnedBuses}${firstError ? ` (${firstError.slice(0, 48)})` : ""}`,
				};
			},

			// 14. Solo.dispose() stuck mute & static Map<Context, Set<Solo>> pinning (probes H-28)
			async solo_dispose_mute_and_map_leak() {
				const cycles = 20;
				trackers.reset();
				let setupErrors = 0;
				let stuckMuted = 0;
				let audioMuted = 0;
				let pinnedAllSolos = 0;
				let pinnedSoloed = 0;
				let totalTimeoutDelta = 0;
				let totalEdgeDelta = 0;

				for (let i = 0; i < cycles; i++) {
					const prev = Tone.getContext();
					const ctx = new Tone.OfflineContext(1, 0.02, 8000);
					Tone.setContext(ctx);
					let soloA = null;
					let soloB = null;
					try {
						void ctx.destination;
						const t0 = getTimeoutCount(ctx);
						const edgesBefore = trackers.snapshot().nativeEdges;

						soloA = new Tone.Solo().toDestination();
						soloB = new Tone.Solo().toDestination();
						soloA.solo = true;
						if (!soloB.muted) {
							setupErrors++;
						}
						soloA.dispose();
						if (soloB.muted) {
							stuckMuted++;
						}
						soloB.dispose();

						totalTimeoutDelta += getTimeoutCount(ctx) - t0;
						totalEdgeDelta += trackers.snapshot().nativeEdges - edgesBefore;
					} finally {
						if (soloA && !soloA.disposed) {
							soloA.dispose();
						}
						if (soloB && !soloB.disposed) {
							soloB.dispose();
						}
						await ctx.close();
						ctx.dispose();
						Tone.setContext(prev);
					}
					if (
						Tone.Solo._allSolos instanceof Map &&
						Tone.Solo._allSolos.has(ctx)
					) {
						pinnedAllSolos++;
					}
					if (
						Tone.Solo._soloed instanceof Map &&
						Tone.Solo._soloed.has(ctx)
					) {
						pinnedSoloed++;
					}
				}

				// Separate offline render verifying real audio passes through soloB after soloA.dispose()
				// (kept outside totalEdgeDelta since standardized-audio-context leaves closed-offline graph edges)
				await withOffline(0.02, 8000, async (ctx) => {
					const soloA = new Tone.Solo().toDestination();
					const soloB = new Tone.Solo().toDestination();
					let src = null;
					try {
						soloA.solo = true;
						soloA.dispose();

						const rawBuf = ctx.rawContext.createBuffer(1, 160, 8000);
						rawBuf.getChannelData(0).fill(0.5);
						src = ctx.createBufferSource();
						src.buffer = rawBuf;
						Tone.connect(src, soloB);
						src.start(0);
						const rendered = await ctx.render(false);
						try {
							const ch = rendered.getChannelData(0);
							let peak = 0;
							for (let n = 0; n < ch.length; n++) {
								const a = Math.abs(ch[n]);
								if (a > peak) {
									peak = a;
								}
							}
							if (peak <= 0.1) {
								audioMuted++;
							}
						} finally {
							rendered.dispose();
						}
					} finally {
						if (src) {
							try {
								src.disconnect();
							} catch {
								// Ignore already-disconnected source
							}
						}
						if (!soloA.disposed) {
							soloA.dispose();
						}
						if (!soloB.disposed) {
							soloB.dispose();
						}
					}
				});

				const stateLeak =
					setupErrors + stuckMuted + audioMuted + pinnedAllSolos + pinnedSoloed;
				const passed =
					setupErrors === 0 &&
					stuckMuted === 0 &&
					audioMuted === 0 &&
					pinnedAllSolos === 0 &&
					pinnedSoloed === 0 &&
					totalTimeoutDelta === 0 &&
					totalEdgeDelta === 0;
				return {
					probe: "H-28",
					cycles,
					timeoutDelta: totalTimeoutDelta,
					blobUrlDelta: trackers.snapshot().activeBlobUrls,
					nativeConnDelta: totalEdgeDelta,
					stateLeak,
					passed,
					detail: `Solo.dispose() x${cycles}: stuckMuted=${stuckMuted}/${cycles}, audioMuted=${audioMuted}, pinnedAll=${pinnedAllSolos}, pinnedSoloed=${pinnedSoloed}`,
				};
			},

			// 15. Meter constructor overwrites MeterBase Analyser without disposing it (probes H-29)
			async meter_ctor_analyser_leak() {
				const monoCycles = 25;
				const stereoCycles = 25;
				const cycles = monoCycles + stereoCycles;
				return await withOffline(0.2, 44100, (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);

					const origCreateAnalyser = ctx.createAnalyser.bind(ctx);
					const origCreateSplitter = ctx.createChannelSplitter.bind(ctx);
					let analysersCreated = 0;
					let analysersDisconnected = 0;
					let splittersCreated = 0;
					let splittersDisconnected = 0;

					ctx.createAnalyser = function countedCreateAnalyser() {
						analysersCreated++;
						const node = origCreateAnalyser();
						const origDisc = node.disconnect.bind(node);
						let disconnected = false;
						node.disconnect = function countedAnalyserDisconnect(...args) {
							if (!disconnected) {
								disconnected = true;
								analysersDisconnected++;
							}
							return origDisc(...args);
						};
						return node;
					};

					ctx.createChannelSplitter = function countedCreateSplitter(channels) {
						splittersCreated++;
						const node = origCreateSplitter(channels);
						const origDisc = node.disconnect.bind(node);
						let disconnected = false;
						node.disconnect = function countedSplitterDisconnect(...args) {
							if (!disconnected) {
								disconnected = true;
								splittersDisconnected++;
							}
							return origDisc(...args);
						};
						return node;
					};

					try {
						for (let i = 0; i < monoCycles; i++) {
							const meter = new Tone.Meter().toDestination();
							meter.dispose();
						}
						for (let i = 0; i < stereoCycles; i++) {
							const meter = new Tone.Meter({ channelCount: 2 }).toDestination();
							meter.dispose();
						}
					} finally {
						delete ctx.createAnalyser;
						delete ctx.createChannelSplitter;
					}

					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const undisposedAnalysers =
						analysersCreated - analysersDisconnected;
					const undisposedSplitters =
						splittersCreated - splittersDisconnected;
					const stateLeak = undisposedAnalysers + undisposedSplitters;
					const passed =
						timeoutDelta === 0 &&
						snap.nativeEdges === 0 &&
						undisposedAnalysers === 0 &&
						undisposedSplitters === 0;
					return {
						probe: "H-29",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak,
						passed,
						detail: `Meter x${cycles} (25m+25s): analysers=${analysersDisconnected}/${analysersCreated}, splitters=${splittersDisconnected}/${splittersCreated}, leaked=${stateLeak}`,
					};
				});
			},

			// 16. Draw throw-brick & duplicate RAF loop + Signal double disconnect() (probes H-33, H-34)
			async draw_and_signal_disconnect() {
				const cycles = 1;
				return await withOffline(1.0, 8000, (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);

					// Part A: Draw duplicate RAF loop & throw-brick (H-33)
					const origRaf = window.requestAnimationFrame.bind(window);
					const origCancelRaf = window.cancelAnimationFrame.bind(window);
					let nextRafId = 1;
					const pendingRafs = new Map();
					let maxPendingRafs = 0;

					window.requestAnimationFrame = function trackedRaf(cb) {
						const rafId = nextRafId++;
						pendingRafs.set(rafId, cb);
						if (pendingRafs.size > maxPendingRafs) {
							maxPendingRafs = pendingRafs.size;
						}
						return rafId;
					};
					window.cancelAnimationFrame = function trackedCancelRaf(rafId) {
						pendingRafs.delete(rafId);
					};

					function flushRafs(maxFrames = 6) {
						let frames = 0;
						while (pendingRafs.size > 0 && frames < maxFrames) {
							frames++;
							const batch = [...pendingRafs.entries()];
							pendingRafs.clear();
							for (const [, cb] of batch) {
								try {
									cb(frames * 16.67);
								} catch {
									// Expected when scheduled Draw callback throws
								}
							}
						}
					}

					let extraRafs = 0;
					let secondRan = false;
					let thirdRan = false;
					let leftoverDrawEvents = 0;

					try {
						const draw = ctx.draw;

						// A1: schedule -> cancel -> schedule must not spawn duplicate concurrent RAF loops
						draw.schedule(() => {}, 0.5);
						draw.cancel(0);
						draw.schedule(() => {}, 0.5);
						draw.cancel(0);
						draw.schedule(() => {}, 0.5);
						extraRafs = Math.max(0, maxPendingRafs - 1);

						// Cleanly drain idle state before A2
						draw.cancel(0);
						flushRafs(4);

						// A2: a throwing callback must not brick Draw or prevent subsequent callbacks
						draw.schedule(() => {
							throw new Error("lab_draw_boom");
						}, 0);
						draw.schedule(() => {
							secondRan = true;
						}, 0);
						flushRafs(6);

						draw.schedule(() => {
							thirdRan = true;
						}, 0);
						flushRafs(6);

						leftoverDrawEvents = draw._events ? draw._events.length : 0;
						draw.cancel(0);
						pendingRafs.clear();
					} finally {
						window.requestAnimationFrame = origRaf;
						window.cancelAnimationFrame = origCancelRaf;
					}

					// Part B: Signal double disconnect() without destination must be idempotent (H-34)
					let doubleDisconnectThrew = false;
					let afterTargetDisconnectThrew = false;
					const sig = new Tone.Signal(440);
					const target = new Tone.Signal(220);
					try {
						sig.connect(target);
						sig.disconnect();
						try {
							sig.disconnect();
						} catch {
							doubleDisconnectThrew = true;
						}

						sig.connect(target);
						sig.disconnect(target);
						try {
							sig.disconnect();
						} catch {
							afterTargetDisconnectThrew = true;
						}
					} finally {
						sig.dispose();
						target.dispose();
					}

					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const drawBrickErrors =
						(secondRan ? 0 : 1) + (thirdRan ? 0 : 1) + leftoverDrawEvents;
					const signalErrors =
						(doubleDisconnectThrew ? 1 : 0) +
						(afterTargetDisconnectThrew ? 1 : 0);
					const stateLeak = extraRafs + drawBrickErrors + signalErrors;
					const passed =
						extraRafs === 0 &&
						secondRan &&
						thirdRan &&
						leftoverDrawEvents === 0 &&
						!doubleDisconnectThrew &&
						!afterTargetDisconnectThrew;
					return {
						probe: "H-33/34",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak,
						passed,
						detail: `Draw(extraRafs=${extraRafs}, postThrow=${secondRan}/${thirdRan}, stuck=${leftoverDrawEvents}), Signal(dblDisc=${doubleDisconnectThrew}, postTarget=${afterTargetDisconnectThrew})`,
					};
				});
			},
		};

		const fn = scenarios[id];
		if (!fn) {
			throw new Error(`Unknown memory-leak scenario: ${id}`);
		}
		const out = await fn();
		// Release all tracker Map references BEFORE post-scenario GC measurement
		trackers.reset();
		return out;
	}, scenarioId);

	const wallMs = performance.now() - startMs;
	const heapAfter = await measureHeap(cdpClient);
	const heapDeltaKB = heapAfter.jsHeapKB - heapBefore.jsHeapKB;

	return {
		id: scenarioId,
		wallMs,
		heapBeforeKB: heapBefore.jsHeapKB,
		heapAfterKB: heapAfter.jsHeapKB,
		heapDeltaKB,
		...result,
	};
}

async function runAllInChrome(scenarioFilter) {
	const selected = scenarioFilter
		? SCENARIO_IDS.filter((id) => id === scenarioFilter)
		: SCENARIO_IDS;
	if (selected.length === 0) {
		throw new Error(`No scenario matched --scenario "${scenarioFilter}"`);
	}

	return await withBrowserPage({}, async ({ page }) => {
		const cdpClient = await page.createCDPSession();
		try {
			await cdpClient.send("HeapProfiler.enable");
			await cdpClient.send("Performance.enable");
			await installPageTrackers(page);

			// Warm up Tone & AudioContext JIT paths so first scenario heap delta is clean
			await page.evaluate(async () => {
				const Tone = window.Tone;
				const prev = Tone.getContext();
				const warm = new Tone.OfflineContext(1, 0.05, 8000);
				Tone.setContext(warm);
				try {
					const s = new Tone.Synth().toDestination();
					s.triggerAttackRelease("C4", 0.01, 0);
					const warmBuf = await warm.render(false);
					warmBuf.dispose();
					s.dispose();
				} finally {
					warm.dispose();
					Tone.setContext(prev);
				}
				window.__labTrackers.reset();
			});

			const toneVersion = await page.evaluate(
				() => window.Tone.version || "unknown"
			);

			const results = [];
			for (const id of selected) {
				results.push(await runSingleScenario(page, cdpClient, id));
			}

			return { toneVersion, scenarios: results };
		} finally {
			try {
				await cdpClient.detach();
			} catch {
				// Ignore detach errors during teardown
			}
		}
	});
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const t0 = performance.now();
	const report = await runAllInChrome(args.scenarioFilter);
	const totalWallMs = performance.now() - t0;

	const header = [
		padRight("Scenario", 34),
		padRight("Probe", 9),
		padLeft("Cycles", 6),
		padLeft("Timeouts", 8),
		padLeft("Blobs", 6),
		padLeft("Edges", 6),
		padLeft("State", 6),
		padLeft("Heap(KB)", 9),
		padRight("Status", 6),
		"Detail",
	].join(" | ");

	console.log(
		`Tone.js Memory & Resource Leak Report (Tone v${report.toneVersion}, wall=${totalWallMs.toFixed(0)}ms, mode=${args.strict ? "strict" : "report"})`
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
				padRight(s.probe, 9),
				padLeft(s.cycles, 6),
				padLeft(formatSigned(s.timeoutDelta), 8),
				padLeft(formatSigned(s.blobUrlDelta), 6),
				padLeft(formatSigned(s.nativeConnDelta), 6),
				padLeft(formatSigned(s.stateLeak), 6),
				padLeft(formatHeapDelta(s.heapDeltaKB), 9),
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
