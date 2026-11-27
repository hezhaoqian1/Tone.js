import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { withBrowserPage } from "./browser.mjs";

function parseArgs(argv) {
	const args = {
		strict: false,
		heapAudit: false,
		jsonPath: null,
		scenarioFilter: null,
	};
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i];
		if (token === "--strict") {
			args.strict = true;
		} else if (token === "--baseline-report") {
			args.strict = false;
		} else if (token === "--heap-audit") {
			args.heapAudit = true;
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
					"  --heap-audit       Run CDP V8 Heap Snapshot + strong retainer chain audit",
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
	"neg_control_gain_dispose",
	"neg_control_raw_audiograph",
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
	"draw_raf_and_throw_leak",
	"omni_fat_oscillator_switch_leak",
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

		async function waitMs(ms) {
			await new Promise((done) => setTimeout(done, ms));
		}

		async function waitForAudioTime(ctx, deltaSec, maxWallMs = 3000) {
			const target = ctx.currentTime + deltaSec;
			const deadline = performance.now() + maxWallMs;
			while (ctx.currentTime < target && performance.now() < deadline) {
				await waitMs(25);
			}
			// Allow queued main-thread 'ended' callbacks to flush after audio clock crosses target
			await waitMs(50);
		}

		async function withLiveContext(resume, fn) {
			const prev = Tone.getContext();
			// Use timeout ticker so H-11a's worker Blob leak does not contaminate node lifecycle tests
			const live = new Tone.Context({ clockSource: "timeout" });
			Tone.setContext(live);
			try {
				if (resume) {
					await live.resume();
				} else {
					await live.rawContext.suspend();
				}
				return await fn(live);
			} finally {
				await live.close();
				live.dispose();
				Tone.setContext(prev);
			}
		}

		const scenarios = {
			// Negative Control 1: Tone.Gain create/connect/automate/dispose on BOTH OfflineContext & live running Context
			async neg_control_gain_dispose() {
				const offlineCycles = 200;
				const liveCycles = 200;
				let offlineTimeouts = 0;
				let offlineBlobs = 0;
				let offlineEdges = 0;
				await withOffline(1.0, 44100, (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					for (let i = 0; i < offlineCycles; i++) {
						const g = new Tone.Gain(0.5).toDestination();
						g.gain.setValueAtTime(0.8, 0.1);
						g.dispose();
					}
					const snap = trackers.snapshot();
					offlineTimeouts = getTimeoutCount(ctx) - t0;
					offlineBlobs = snap.activeBlobUrls;
					offlineEdges = snap.nativeEdges;
				});

				let liveTimeouts = 0;
				let liveBlobs = 0;
				let liveEdges = 0;
				const prev = Tone.getContext();
				// Use timeout ticker so H-11a's worker Blob leak does not contaminate the negative control
				const live = new Tone.Context({ clockSource: "timeout" });
				Tone.setContext(live);
				try {
					await live.resume();
					void live.destination;
					trackers.reset();
					const t0 = getTimeoutCount(live);
					for (let i = 0; i < liveCycles; i++) {
						const g = new Tone.Gain(0.5).toDestination();
						g.gain.setValueAtTime(0.8, live.now() + 0.05);
						g.dispose();
					}
					await new Promise((done) => setTimeout(done, 50));
					const snap = trackers.snapshot();
					liveTimeouts = getTimeoutCount(live) - t0;
					liveBlobs = snap.activeBlobUrls;
					liveEdges = snap.nativeEdges;
				} finally {
					await live.close();
					live.dispose();
					Tone.setContext(prev);
				}

				const timeoutDelta = offlineTimeouts + liveTimeouts;
				const blobUrlDelta = offlineBlobs + liveBlobs;
				const nativeConnDelta = offlineEdges + liveEdges;
				const passed =
					timeoutDelta === 0 && blobUrlDelta === 0 && nativeConnDelta === 0;
				return {
					probe: "neg-ctrl",
					cycles: offlineCycles + liveCycles,
					timeoutDelta,
					blobUrlDelta,
					nativeConnDelta,
					stateLeak: 0,
					passed,
					detail: `Gain x${offlineCycles} offline + x${liveCycles} live: timeouts=${timeoutDelta}, blobs=${blobUrlDelta}, edges=${nativeConnDelta}`,
				};
			},

			// Negative Control 2: Raw Web Audio Gain + multi-port ChannelSplitter->ChannelMerger connect/disconnect
			async neg_control_raw_audiograph() {
				const cycles = 200;
				return await withOffline(0.2, 44100, (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					for (let i = 0; i < cycles; i++) {
						const g = ctx.rawContext.createGain();
						g.connect(ctx.rawContext.destination);
						g.disconnect();

						const sp = ctx.rawContext.createChannelSplitter(2);
						const mg = ctx.rawContext.createChannelMerger(2);
						sp.connect(mg, 0, 0);
						sp.connect(mg, 1, 1);
						mg.connect(ctx.rawContext.destination);
						sp.disconnect(mg, 0, 0);
						sp.disconnect(mg, 1, 1);
						mg.disconnect();
					}
					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const passed =
						timeoutDelta === 0 &&
						snap.activeBlobUrls === 0 &&
						snap.nativeEdges === 0;
					return {
						probe: "neg-ctrl",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak: 0,
						passed,
						detail: `raw Gain + 2ch Split/Merge x${cycles}: timeouts=${timeoutDelta}, blobs=${snap.activeBlobUrls}, edges=${snap.nativeEdges}`,
					};
				});
			},

			// 1. Signal lifecycle soak on suspended live Context (probes H-10: post-dispose stop timeout on suspended context)
			async signal_lifecycle_soak() {
				const cycles = 200;
				return await withLiveContext(false, (ctx) => {
					if (ctx.state !== "suspended") {
						throw new Error(
							`Expected suspended live context for H-10 probe, got "${ctx.state}"`
						);
					}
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
						detail: `suspended-ctx H-10 (post-dispose stop timeout): timeouts=${timeoutDelta}, nativeEdges=${snap.nativeEdges}`,
					};
				});
			},

			// 2. Composite instrument lifecycle soak on live running Context (Synth, MonoSynth, FMSynth)
			async synth_monosynth_fmsynth_soak() {
				const cycles = 100;
				return await withLiveContext(true, async (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					for (let i = 0; i < cycles; i++) {
						const now = ctx.now();
						const s = new Tone.Synth().toDestination();
						s.triggerAttackRelease("C4", 0.05, now);
						s.dispose();

						const m = new Tone.MonoSynth().toDestination();
						m.triggerAttackRelease("A3", 0.05, now);
						m.dispose();

						const f = new Tone.FMSynth().toDestination();
						f.triggerAttackRelease("E4", 0.05, now);
						f.dispose();
					}
					await waitForAudioTime(ctx, 0.6, 5000);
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
						detail: `300 synths (live running +0.60s audio): timeouts=${timeoutDelta}, nativeEdges=${snap.nativeEdges}`,
					};
				});
			},

			// 3. PolySynth future scheduled attack/release + dispose on live running Context (probes H-09)
			async polysynth_future_dispose() {
				const cycles = 50;
				return await withLiveContext(true, async (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					let leakedVoices = 0;
					for (let i = 0; i < cycles; i++) {
						const poly = new Tone.PolySynth(Tone.Synth).toDestination();
						const base = ctx.currentTime;
						poly.triggerAttackRelease(["C4", "E4", "G4"], 0.2, base + 60);
						poly.releaseAll(base + 60.5);
						poly.dispose();
						leakedVoices += poly.activeVoices;
					}
					await waitForAudioTime(ctx, 0.35);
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
						detail: `live future-scheduled dispose (+0.35s audio): timeouts=${timeoutDelta}, nativeEdges=${snap.nativeEdges}, activeVoices=${leakedVoices}`,
					};
				});
			},

			// 4. SyncedSignal constructor orphaned ToneConstantSource leak on live running Context (probes H-05)
			async synced_signal_ctor_leak() {
				const cycles = 100;
				return await withLiveContext(true, async (ctx) => {
					void ctx.destination;
					void ctx.transport;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					const ev0 = getScheduledEventCount(ctx.transport);

					const origCreateCS = ctx.createConstantSource.bind(ctx);
					let csCreated = 0;
					let csDisconnected = 0;
					ctx.createConstantSource = function countedCreateConstantSource() {
						csCreated++;
						const node = origCreateCS();
						const origDisc = node.disconnect.bind(node);
						let disconnected = false;
						node.disconnect = function countedCSDisconnect(...args) {
							if (!disconnected) {
								disconnected = true;
								csDisconnected++;
							}
							return origDisc(...args);
						};
						return node;
					};

					try {
						for (let i = 0; i < cycles; i++) {
							const sig = new Tone.SyncedSignal(0).toDestination();
							sig.linearRampToValueAtTime(1, 0.5);
							sig.dispose();
						}
					} finally {
						delete ctx.createConstantSource;
					}

					await waitForAudioTime(ctx, 0.35);
					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const schedDelta = getScheduledEventCount(ctx.transport) - ev0;
					const undisposedSources = csCreated - csDisconnected;
					const stateLeak = undisposedSources + schedDelta;
					const passed =
						timeoutDelta === 0 &&
						snap.nativeEdges === 0 &&
						undisposedSources === 0 &&
						schedDelta === 0;
					return {
						probe: "H-05",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak,
						passed,
						detail: `live ctor+dispose x${cycles} (+0.35s audio): csDisc=${csDisconnected}/${csCreated}, undisposedCS=${undisposedSources}, edges=${snap.nativeEdges}, timeouts=${timeoutDelta}, sched=${schedDelta}`,
					};
				});
			},

			// 5. Filter repeated rolloff switching on live running Context (probes H-19)
			async filter_rolloff_switching() {
				const cycles = 100;
				return await withLiveContext(true, async (ctx) => {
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
					await waitForAudioTime(ctx, 0.35);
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
						detail: `live rolloff x${cycles} (+0.35s audio): undisposedOldBiquads=${undisposedDiscarded}/${discardedFilters.length}, midEdges=${midSnap.nativeEdges}, postEdges=${snap.nativeEdges}`,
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

			// 11. Sampler triggerAttackRelease + dispose leaks live playing _activeSources (probes H-21)
			async sampler_active_sources_dispose() {
				const cycles = 50;
				return await withLiveContext(true, async (ctx) => {
					void ctx.destination;
					const sampleBuf = makeTestAudioBuffer(ctx, 2.0);
					try {
						trackers.reset();
						const t0 = getTimeoutCount(ctx);
						let remainingActive = 0;
						for (let i = 0; i < cycles; i++) {
							const sampler = new Tone.Sampler({
								urls: { C4: sampleBuf },
							}).toDestination();
							sampler.triggerAttackRelease(
								["C4", "E4", "G4", "B4"],
								5.0,
								ctx.currentTime
							);
							sampler.dispose();
							if (sampler._activeSources instanceof Map) {
								for (const list of sampler._activeSources.values()) {
									remainingActive += list.length;
								}
							}
						}
						await waitForAudioTime(ctx, 0.35);
						const snap = trackers.snapshot();
						const timeoutDelta = getTimeoutCount(ctx) - t0;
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
							detail: `live Sampler 5s 4-note chord x${cycles} (+0.35s audio): timeouts=${timeoutDelta}, edges=${snap.nativeEdges}, activeSources=${remainingActive}`,
						};
					} finally {
						sampleBuf.dispose();
					}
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

			// 16. Draw duplicate RAF loop & throw-brick _events accumulation (probes H-33)
			// Note: Signal.disconnect() (H-34) is a functional API bug and is tracked outside the leak suite.
			async draw_raf_and_throw_leak() {
				const cycles = 1;
				return await withOffline(1.0, 8000, (ctx) => {
					void ctx.destination;
					trackers.reset();
					const t0 = getTimeoutCount(ctx);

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

					const snap = trackers.snapshot();
					const timeoutDelta = getTimeoutCount(ctx) - t0;
					const drawBrickErrors =
						(secondRan ? 0 : 1) + (thirdRan ? 0 : 1) + leftoverDrawEvents;
					const stateLeak = extraRafs + drawBrickErrors;
					const passed =
						extraRafs === 0 &&
						secondRan &&
						thirdRan &&
						leftoverDrawEvents === 0 &&
						timeoutDelta === 0 &&
						snap.nativeEdges === 0;
					return {
						probe: "H-33",
						cycles,
						timeoutDelta,
						blobUrlDelta: snap.activeBlobUrls,
						nativeConnDelta: snap.nativeEdges,
						stateLeak,
						passed,
						detail: `Draw(extraRafs=${extraRafs}, postThrow=${secondRan}/${thirdRan}, stuckEvents=${leftoverDrawEvents})`,
					};
				});
			},

			// 17. OmniOscillator type switching & FatOscillator count switching signal-edge leak (probes H-36)
			async omni_fat_oscillator_switch_leak() {
				const omniRounds = 5;
				const omniTypes = [
					"fmsine",
					"amsine",
					"fatsine",
					"pulse",
					"pwm",
					"sine",
				];
				const omniSwitches = omniRounds * omniTypes.length;
				const fatRounds = 6;
				const fatCounts = [1, 4, 6, 3];
				const fatSwitches = fatRounds * fatCounts.length;

				return await withLiveContext(true, async (ctx) => {
					void ctx.destination;

					// Part A: OmniOscillator repeated type switching (returns to baseline "sine")
					trackers.reset();
					const t0 = getTimeoutCount(ctx);
					const omni = new Tone.OmniOscillator(440, "sine").toDestination();
					omni.start();
					const omniBaseEdges = trackers.snapshot().nativeEdges;
					for (let r = 0; r < omniRounds; r++) {
						for (const oscType of omniTypes) {
							omni.type = oscType;
						}
					}
					await waitForAudioTime(ctx, 0.45, 4000);
					const omniMidEdges = trackers.snapshot().nativeEdges - omniBaseEdges;
					omni.dispose();
					await waitForAudioTime(ctx, 0.35, 3000);
					const omniPostSnap = trackers.snapshot();
					const omniPostTimeouts = getTimeoutCount(ctx) - t0;

					// Part B: FatOscillator repeated count switching (returns to baseline count=3)
					trackers.reset();
					const t1 = getTimeoutCount(ctx);
					const fat = new Tone.FatOscillator(
						440,
						"sawtooth",
						20
					).toDestination();
					fat.start();
					const fatBaseEdges = trackers.snapshot().nativeEdges;
					for (let r = 0; r < fatRounds; r++) {
						for (const cnt of fatCounts) {
							fat.count = cnt;
						}
					}
					await waitForAudioTime(ctx, 0.45, 4000);
					const fatMidEdges = trackers.snapshot().nativeEdges - fatBaseEdges;
					fat.dispose();
					await waitForAudioTime(ctx, 0.35, 3000);
					const fatPostSnap = trackers.snapshot();
					const fatPostTimeouts = getTimeoutCount(ctx) - t1;

					const timeoutDelta = omniPostTimeouts + fatPostTimeouts;
					const blobUrlDelta =
						omniPostSnap.activeBlobUrls + fatPostSnap.activeBlobUrls;
					const postEdges = omniPostSnap.nativeEdges + fatPostSnap.nativeEdges;
					const stateLeak =
						Math.max(0, omniMidEdges) + Math.max(0, fatMidEdges);
					const passed =
						omniMidEdges === 0 &&
						fatMidEdges === 0 &&
						postEdges === 0 &&
						timeoutDelta === 0 &&
						blobUrlDelta === 0;
					return {
						probe: "H-36",
						cycles: omniSwitches + fatSwitches,
						timeoutDelta,
						blobUrlDelta,
						nativeConnDelta: postEdges,
						stateLeak,
						passed,
						detail: `live Omni x${omniSwitches} + Fat x${fatSwitches} (+0.45s audio): omniMidEdges=${omniMidEdges}, fatMidEdges=${fatMidEdges}, postEdges=${postEdges}, timeouts=${timeoutDelta}`,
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

	// Negative controls must also maintain bounded ~0 JS heap delta after forced GC
	let finalPassed = result.passed;
	let finalDetail = result.detail;
	if (result.probe === "neg-ctrl" && heapDeltaKB > 512) {
		finalPassed = false;
		finalDetail = `${result.detail}, heapExceeded=${heapDeltaKB.toFixed(1)}KB`;
	}

	return {
		id: scenarioId,
		wallMs,
		heapBeforeKB: heapBefore.jsHeapKB,
		heapAfterKB: heapAfter.jsHeapKB,
		heapDeltaKB,
		...result,
		passed: finalPassed,
		detail: finalDetail,
	};
}

const KNOWN_TONE_NAMES = new Set([
	"Gain",
	"Param",
	"Signal",
	"SyncedSignal",
	"ToneConstantSource",
	"Synth",
	"MonoSynth",
	"FMSynth",
	"PolySynth",
	"Sampler",
	"ToneBufferSource",
	"BiquadFilter",
	"Filter",
	"Solo",
	"Channel",
	"Meter",
	"Analyser",
	"Split",
	"OfflineContext",
	"Context",
	"Transport",
	"Destination",
	"Oscillator",
	"ToneOscillatorNode",
	"OmniOscillator",
	"FMOscillator",
	"AMOscillator",
	"FatOscillator",
	"PulseOscillator",
	"PWMOscillator",
]);

const KNOWN_WEBAUDIO_NAMES = new Set([
	"GainNode",
	"ConstantSourceNode",
	"BiquadFilterNode",
	"AnalyserNode",
	"ChannelSplitterNode",
	"AudioBufferSourceNode",
	"OfflineAudioContext",
	"AudioContext",
	"OscillatorNode",
	"AudioWorkletNode",
]);

async function warmupTonePage(page) {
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
			const g = new Tone.Gain(0.5).toDestination();
			g.dispose();
		} finally {
			warm.dispose();
			Tone.setContext(prev);
		}

		// Warm up live AudioContext JIT & standardized-audio-context paths too
		const liveWarm = new Tone.Context({ clockSource: "timeout" });
		Tone.setContext(liveWarm);
		try {
			await liveWarm.resume();
			const g = new Tone.Gain(0.5).toDestination();
			g.dispose();
		} finally {
			await liveWarm.close();
			liveWarm.dispose();
			Tone.setContext(prev);
		}
		window.__labTrackers.reset();
	});
}

async function captureV8HeapSnapshot(cdpClient) {
	await cdpClient.send("HeapProfiler.collectGarbage");
	await cdpClient.send("HeapProfiler.collectGarbage");
	const chunks = [];
	const onChunk = ({ chunk }) => {
		chunks.push(chunk);
	};
	cdpClient.on("HeapProfiler.addHeapSnapshotChunk", onChunk);
	try {
		await cdpClient.send("HeapProfiler.takeHeapSnapshot", {
			reportProgress: false,
			treatGlobalObjectsAsRoots: true,
		});
	} finally {
		cdpClient.off("HeapProfiler.addHeapSnapshotChunk", onChunk);
	}
	return JSON.parse(chunks.join(""));
}

/**
 * Parse V8 `.heapsnapshot` flat arrays into constructor counts, tracked node IDs,
 * and a lazy strong-edge-only reverse BFS GC retainer path finder.
 */
function parseV8HeapSnapshot(raw) {
	const meta = raw.snapshot.meta;
	const nodeFields = meta.node_fields;
	const nodeTypes = meta.node_types[0];
	const edgeFields = meta.edge_fields;
	const edgeTypes = meta.edge_types[0];

	const nodeStride = nodeFields.length;
	const edgeStride = edgeFields.length;
	const nTypeOff = nodeFields.indexOf("type");
	const nNameOff = nodeFields.indexOf("name");
	const nIdOff = nodeFields.indexOf("id");
	const nEdgeCountOff = nodeFields.indexOf("edge_count");
	const eTypeOff = edgeFields.indexOf("type");
	const eNameOff = edgeFields.indexOf("name_or_index");
	const eToOff = edgeFields.indexOf("to_node");

	const nodes = raw.nodes;
	const edges = raw.edges;
	const strings = raw.strings;
	const nodeCount = raw.snapshot.node_count;

	const edgeOffsets = new Int32Array(nodeCount + 1);
	let cursor = 0;
	for (let i = 0; i < nodeCount; i++) {
		edgeOffsets[i] = cursor;
		cursor += nodes[i * nodeStride + nEdgeCountOff];
	}
	edgeOffsets[nodeCount] = cursor;

	const objectTypeIdx = nodeTypes.indexOf("object");
	const stringTypeIdx = nodeTypes.indexOf("string");
	const syntheticTypeIdx = nodeTypes.indexOf("synthetic");
	const propEdgeIdx = edgeTypes.indexOf("property");
	const elemEdgeIdx = edgeTypes.indexOf("element");
	const hiddenEdgeIdx = edgeTypes.indexOf("hidden");
	const weakEdgeIdx = edgeTypes.indexOf("weak");

	// Resolve unminified Tone.js instance names from own `.name` property edges
	const toneLabelByNode = new Map();
	const counts = new Map();
	const nodeIdxByLabel = new Map();
	const idsByLabel = new Map();

	function recordLabel(label, ni, nodeId) {
		counts.set(label, (counts.get(label) || 0) + 1);
		let list = nodeIdxByLabel.get(label);
		if (!list) {
			list = [];
			nodeIdxByLabel.set(label, list);
		}
		list.push(ni);
		let idSet = idsByLabel.get(label);
		if (!idSet) {
			idSet = new Set();
			idsByLabel.set(label, idSet);
		}
		idSet.add(nodeId);
	}

	for (let ni = 0; ni < nodeCount; ni++) {
		const base = ni * nodeStride;
		const typeIdx = nodes[base + nTypeOff];
		if (typeIdx !== objectTypeIdx) {
			continue;
		}
		const nodeId = nodes[base + nIdOff];
		const nodeName = strings[nodes[base + nNameOff]];

		if (KNOWN_WEBAUDIO_NAMES.has(nodeName)) {
			recordLabel(nodeName, ni, nodeId);
		}

		const eStart = edgeOffsets[ni];
		const eEnd = edgeOffsets[ni + 1];
		for (let e = eStart; e < eEnd; e++) {
			const eb = e * edgeStride;
			if (edges[eb + eTypeOff] !== propEdgeIdx) {
				continue;
			}
			const propName = strings[edges[eb + eNameOff]];
			if (propName !== "name") {
				continue;
			}
			const toIdx = edges[eb + eToOff] / nodeStride;
			const toBase = toIdx * nodeStride;
			if (nodes[toBase + nTypeOff] === stringTypeIdx) {
				const strVal = strings[nodes[toBase + nNameOff]];
				if (KNOWN_TONE_NAMES.has(strVal)) {
					const label = `Tone:${strVal}`;
					toneLabelByNode.set(ni, label);
					recordLabel(label, ni, nodeId);
				}
			}
			break;
		}
	}

	let strongRetainers = null;
	function ensureStrongRetainers() {
		if (strongRetainers) {
			return strongRetainers;
		}
		strongRetainers = new Array(nodeCount);
		for (let ni = 0; ni < nodeCount; ni++) {
			const eStart = edgeOffsets[ni];
			const eEnd = edgeOffsets[ni + 1];
			for (let e = eStart; e < eEnd; e++) {
				const eb = e * edgeStride;
				const eType = edges[eb + eTypeOff];
				if (eType === weakEdgeIdx) {
					continue;
				}
				const toIdx = edges[eb + eToOff] / nodeStride;
				let arr = strongRetainers[toIdx];
				if (!arr) {
					arr = [];
					strongRetainers[toIdx] = arr;
				}
				arr.push({
					from: ni,
					eType,
					nameOrIndex: edges[eb + eNameOff],
				});
			}
		}
		return strongRetainers;
	}

	function describeNode(ni) {
		const toneLbl = toneLabelByNode.get(ni);
		if (toneLbl) {
			return toneLbl;
		}
		const base = ni * nodeStride;
		const t = nodeTypes[nodes[base + nTypeOff]];
		const nm = strings[nodes[base + nNameOff]];
		if (t === "object" || t === "synthetic" || t === "native") {
			return nm || `(${t})`;
		}
		if (t === "closure") {
			return nm ? `fn ${nm}()` : "closure()";
		}
		if (t === "array") {
			return nm || "Array";
		}
		return nm ? `${t}(${nm})` : `(${t})`;
	}

	function describeEdge(eType, nameOrIndex) {
		if (eType === elemEdgeIdx) {
			return `[${nameOrIndex}]`;
		}
		if (eType === hiddenEdgeIdx) {
			return `#${nameOrIndex}`;
		}
		const lbl = strings[nameOrIndex] || "";
		const tName = edgeTypes[eType];
		if (tName === "context") {
			return `ctx:${lbl}`;
		}
		return lbl || tName;
	}

	function findStrongRetainerChain(targetNodeIdx, maxDepth = 16) {
		const retainers = ensureStrongRetainers();
		const visited = new Uint8Array(nodeCount);
		const parentNode = new Int32Array(nodeCount).fill(-1);
		const parentEdgeDesc = new Map();

		const queue = [targetNodeIdx];
		const depth = new Int32Array(nodeCount);
		visited[targetNodeIdx] = 1;

		let foundRoot = -1;
		let head = 0;
		while (head < queue.length && head < 250000) {
			const cur = queue[head++];
			const curDepth = depth[cur];
			if (curDepth >= maxDepth) {
				continue;
			}
			const incoming = retainers[cur];
			if (!incoming) {
				continue;
			}
			for (let i = 0; i < incoming.length; i++) {
				const edge = incoming[i];
				const prev = edge.from;
				if (visited[prev]) {
					continue;
				}
				visited[prev] = 1;
				parentNode[prev] = cur;
				parentEdgeDesc.set(prev, describeEdge(edge.eType, edge.nameOrIndex));
				depth[prev] = curDepth + 1;

				const pBase = prev * nodeStride;
				const pType = nodes[pBase + nTypeOff];
				const pName = strings[nodes[pBase + nNameOff]];
				if (
					prev === 0 ||
					pType === syntheticTypeIdx ||
					(pType === objectTypeIdx && pName.startsWith("Window"))
				) {
					foundRoot = prev;
					break;
				}
				queue.push(prev);
			}
			if (foundRoot !== -1) {
				break;
			}
		}

		if (foundRoot === -1) {
			return "(no strong path within depth limit)";
		}

		// Walk back from foundRoot -> targetNodeIdx, then reverse to show leakedObj <- ... <- GC root
		const steps = [];
		let cur = foundRoot;
		while (cur !== -1 && cur !== targetNodeIdx) {
			steps.push({
				node: describeNode(cur),
				edge: parentEdgeDesc.get(cur) || "",
			});
			cur = parentNode[cur];
		}
		steps.reverse();

		let chain = describeNode(targetNodeIdx);
		for (const step of steps) {
			chain += ` <-[${step.edge}]- ${step.node}`;
		}
		return chain;
	}

	function findNewNodeIdx(label, beforeIdSet) {
		const list = nodeIdxByLabel.get(label);
		if (!list) {
			return -1;
		}
		for (let i = 0; i < list.length; i++) {
			const ni = list[i];
			const nid = nodes[ni * nodeStride + nIdOff];
			if (!beforeIdSet || !beforeIdSet.has(nid)) {
				return ni;
			}
		}
		return -1;
	}

	return {
		counts,
		idsByLabel,
		findNewNodeIdx,
		findStrongRetainerChain,
	};
}

function summarizeSnapshotDiff(beforeSummary, afterSnap, watchLabels) {
	const deltas = {};
	let retainerLabel = null;
	let retainerChain = null;

	for (const label of watchLabels) {
		const beforeCount = beforeSummary.counts.get(label) || 0;
		const afterCount = afterSnap.counts.get(label) || 0;
		const delta = afterCount - beforeCount;
		deltas[label] = delta;
		if (delta > 0 && !retainerChain) {
			const beforeIds = beforeSummary.idsByLabel.get(label);
			const newIdx = afterSnap.findNewNodeIdx(label, beforeIds);
			if (newIdx !== -1) {
				retainerLabel = label;
				retainerChain = afterSnap.findStrongRetainerChain(newIdx);
			}
		}
	}

	return { deltas, retainerLabel, retainerChain };
}

function extractLightweightSummary(snap, watchLabels) {
	const counts = new Map();
	const idsByLabel = new Map();
	for (const label of watchLabels) {
		counts.set(label, snap.counts.get(label) || 0);
		const ids = snap.idsByLabel.get(label);
		idsByLabel.set(label, ids ? new Set(ids) : new Set());
	}
	return { counts, idsByLabel };
}

/**
 * Execute CDP V8 Heap Snapshot audit covering negative controls, Class A
 * unconditional leaks, and Class B 3-mode (offline / suspended / running-live) checks.
 */
async function runHeapAuditInChrome(scenarioFilter) {
	const auditSpecs = [
		// Negative controls (MUST retain +0 objects!)
		{
			id: "neg_control_gain_dispose",
			mode: "offline",
			probe: "neg-ctrl",
			watch: ["Tone:Gain", "GainNode", "Tone:Param"],
			expectZero: true,
		},
		{
			id: "neg_control_gain_dispose",
			mode: "live_running",
			probe: "neg-ctrl",
			watch: ["Tone:Gain", "GainNode", "Tone:Param"],
			expectZero: true,
		},
		// SAC calibration: raw ctx.createConstantSource() start+stop+disconnect across 3 modes
		...["offline_unrendered", "offline_rendered", "live_running_300ms"].map(
			(mode) => ({
				id: "sac_constant_source_calibration",
				mode,
				probe: "sac-cal",
				watch: ["ConstantSourceNode", "GainNode"],
				expectZero: false,
			})
		),
		// Class A: Unconditional leaks
		{
			id: "solo_dispose_mute_and_map_leak",
			mode: "disposed_ctxs",
			probe: "H-28",
			watch: ["Tone:OfflineContext", "OfflineAudioContext", "Tone:Solo"],
			expectZero: false,
		},
		{
			id: "channel_buses_cross_context",
			mode: "disposed_ctxs",
			probe: "H-27",
			watch: [
				"Tone:OfflineContext",
				"OfflineAudioContext",
				"Tone:Gain",
				"Tone:Channel",
			],
			expectZero: false,
		},
		{
			id: "filter_rolloff_switching",
			mode: "mid_live_filter",
			probe: "H-19",
			watch: ["Tone:BiquadFilter", "BiquadFilterNode"],
			expectZero: false,
		},
		{
			id: "filter_rolloff_switching",
			mode: "post_dispose",
			probe: "H-19",
			watch: ["Tone:BiquadFilter", "BiquadFilterNode", "Tone:Filter"],
			expectZero: false,
		},
		{
			id: "omni_fat_oscillator_switch_leak",
			mode: "mid_live_switch",
			probe: "H-36",
			watch: [
				"Tone:Signal",
				"Tone:Oscillator",
				"Tone:FMOscillator",
				"Tone:AMOscillator",
				"Tone:FatOscillator",
			],
			expectZero: false,
		},
		{
			id: "meter_ctor_analyser_leak",
			mode: "live_running",
			probe: "H-29",
			watch: [
				"Tone:Meter",
				"Tone:Analyser",
				"AnalyserNode",
				"ChannelSplitterNode",
			],
			expectZero: false,
		},
		{
			id: "offline_context_dispose_transport",
			mode: "disposed_ctxs",
			probe: "H-11c",
			watch: [
				"Tone:OfflineContext",
				"Tone:Transport",
				"Tone:Destination",
				"OfflineAudioContext",
			],
			expectZero: false,
		},
		// Class B: 3-mode empirical truth matrix (offline_unrendered vs live_suspended vs live_running_300ms)
		{
			id: "signal_lifecycle_soak",
			mode: "offline_rendered",
			probe: "H-10",
			watch: [
				"Tone:Signal",
				"Tone:ToneConstantSource",
				"ConstantSourceNode",
				"GainNode",
			],
			expectZero: false,
		},
		...["offline_unrendered", "live_suspended", "live_running_300ms"].flatMap(
			(mode) => [
				{
					id: "signal_lifecycle_soak",
					mode,
					probe: "H-10",
					watch: [
						"Tone:Signal",
						"Tone:ToneConstantSource",
						"ConstantSourceNode",
						"GainNode",
					],
					expectZero: false,
				},
				{
					id: "synth_monosynth_fmsynth_soak",
					mode,
					probe: "H-10",
					watch: [
						"Tone:Synth",
						"Tone:MonoSynth",
						"Tone:FMSynth",
						"Tone:ToneConstantSource",
						"ConstantSourceNode",
					],
					expectZero: false,
				},
				{
					id: "polysynth_future_dispose",
					mode,
					probe: "H-09",
					watch: ["Tone:PolySynth", "Tone:Synth", "Tone:ToneConstantSource"],
					expectZero: false,
				},
				{
					id: "synced_signal_ctor_leak",
					mode,
					probe: "H-05",
					watch: [
						"Tone:SyncedSignal",
						"Tone:ToneConstantSource",
						"ConstantSourceNode",
					],
					expectZero: false,
				},
				{
					id: "sampler_active_sources_dispose",
					mode,
					probe: "H-21",
					watch: [
						"Tone:Sampler",
						"Tone:ToneBufferSource",
						"AudioBufferSourceNode",
					],
					expectZero: false,
				},
			]
		),
	];

	const selected = scenarioFilter
		? auditSpecs.filter((s) => s.id === scenarioFilter)
		: auditSpecs;
	if (selected.length === 0) {
		throw new Error(
			`No heap-audit scenario matched --scenario "${scenarioFilter}"`
		);
	}

	return await withBrowserPage({}, async ({ page }) => {
		const cdpClient = await page.createCDPSession();
		try {
			await cdpClient.send("HeapProfiler.enable");
			await cdpClient.send("Performance.enable");
			await installPageTrackers(page);
			await warmupTonePage(page);

			const toneVersion = await page.evaluate(
				() => window.Tone.version || "unknown"
			);

			const results = [];
			for (const spec of selected) {
				const tStart = performance.now();

				// Step 1: Prepare persistent host context (if scenario tests nodes inside a live/offline app context)
				await page.evaluate(
					async ({ id, mode }) => {
						const Tone = window.Tone;
						window.__labTrackers.reset();
						window.__labAuditPrev = Tone.getContext();
						window.__labAuditCtx = null;
						window.__labAuditObj = null;
						window.__labAuditObj2 = null;
						window.__labAuditBuf = null;

						if (mode === "disposed_ctxs") {
							return;
						}

						let ctx;
						if (
							mode === "offline" ||
							mode === "offline_unrendered" ||
							mode === "offline_rendered"
						) {
							ctx = new Tone.OfflineContext(
								1,
								mode === "offline_rendered" ? 0.1 : 2.0,
								mode === "offline_rendered" ? 8000 : 44100
							);
						} else if (mode === "live_suspended") {
							ctx = new Tone.Context({ clockSource: "timeout" });
							await ctx.rawContext.suspend();
						} else {
							// live_running, live_running_300ms, mid_live_filter, post_dispose
							ctx = new Tone.Context({ clockSource: "timeout" });
							await ctx.resume();
						}
						Tone.setContext(ctx);
						void ctx.destination;
						if (id === "synced_signal_ctor_leak") {
							void ctx.transport;
						}
						if (id === "sampler_active_sources_dispose") {
							const raw = ctx.rawContext.createBuffer(
								1,
								Math.floor(ctx.sampleRate * 2.0),
								ctx.sampleRate
							);
							raw.getChannelData(0).fill(0.25);
							window.__labAuditBuf = new Tone.ToneAudioBuffer(raw);
						}
						if (
							id === "filter_rolloff_switching" &&
							mode === "mid_live_filter"
						) {
							window.__labAuditObj = new Tone.Filter(
								1000,
								"lowpass",
								-12
							).toDestination();
						}
						if (
							id === "omni_fat_oscillator_switch_leak" &&
							mode === "mid_live_switch"
						) {
							window.__labAuditObj = new Tone.OmniOscillator(
								440,
								"sine"
							).toDestination();
							window.__labAuditObj.start();
							window.__labAuditObj2 = new Tone.FatOscillator(
								440,
								"sawtooth",
								20
							).toDestination();
							window.__labAuditObj2.start();
						}
						window.__labAuditCtx = ctx;
						window.__labTrackers.reset();
					},
					{ id: spec.id, mode: spec.mode }
				);

				// Step 2: Capture BEFORE V8 Heap Snapshot (release raw JSON immediately)
				const heapBefore = await measureHeap(cdpClient);
				const rawBefore = await captureV8HeapSnapshot(cdpClient);
				const parsedBefore = parseV8HeapSnapshot(rawBefore);
				const beforeSummary = extractLightweightSummary(
					parsedBefore,
					spec.watch
				);

				// Step 3: Execute the scenario workload
				const meta = await page.evaluate(
					async ({ id, mode }) => {
						const Tone = window.Tone;
						const ctx = window.__labAuditCtx;
						const getTimeouts = (c) =>
							c && c._timeoutMap instanceof Map ? c._timeoutMap.size : 0;
						const t0 = getTimeouts(ctx);

						if (id === "neg_control_gain_dispose") {
							for (let i = 0; i < 200; i++) {
								const g = new Tone.Gain(0.5).toDestination();
								g.gain.setValueAtTime(0.8, ctx.now() + 0.05);
								g.dispose();
							}
							if (mode === "live_running") {
								await new Promise((r) => setTimeout(r, 50));
							}
						} else if (id === "sac_constant_source_calibration") {
							for (let i = 0; i < 100; i++) {
								const cs = ctx.createConstantSource();
								cs.start(0);
								cs.stop(0);
								cs.disconnect();
							}
							if (mode === "offline_rendered") {
								const buf = await ctx.render(false);
								buf.dispose();
							} else if (mode === "live_running_300ms") {
								await new Promise((r) => setTimeout(r, 300));
							}
						} else if (id === "solo_dispose_mute_and_map_leak") {
							const prev = Tone.getContext();
							for (let i = 0; i < 20; i++) {
								const c = new Tone.OfflineContext(1, 0.02, 8000);
								Tone.setContext(c);
								const a = new Tone.Solo().toDestination();
								const b = new Tone.Solo().toDestination();
								a.solo = true;
								a.dispose();
								b.dispose();
								await c.close();
								c.dispose();
							}
							Tone.setContext(prev);
						} else if (id === "channel_buses_cross_context") {
							const prev = Tone.getContext();
							const bus = "__lab_audit_fx_bus";
							for (let i = 0; i < 5; i++) {
								const c = new Tone.OfflineContext(1, 0.02, 8000);
								Tone.setContext(c);
								const ch = new Tone.Channel().toDestination();
								try {
									const knob = ch.send(bus);
									knob.dispose();
								} catch {
									// Expected cross-context InvalidAccessError on i >= 1
								}
								ch.dispose();
								await c.close();
								c.dispose();
							}
							Tone.setContext(prev);
						} else if (id === "filter_rolloff_switching") {
							const rolloffs = [-12, -24, -48, -96];
							if (mode === "mid_live_filter") {
								const filter = window.__labAuditObj;
								for (let i = 0; i < 100; i++) {
									filter.rolloff = rolloffs[i % rolloffs.length];
								}
							} else {
								const filter = new Tone.Filter(
									1000,
									"lowpass",
									-12
								).toDestination();
								for (let i = 0; i < 100; i++) {
									filter.rolloff = rolloffs[i % rolloffs.length];
								}
								filter.dispose();
								await new Promise((r) => setTimeout(r, 250));
							}
						} else if (id === "meter_ctor_analyser_leak") {
							for (let i = 0; i < 25; i++) {
								const m = new Tone.Meter().toDestination();
								m.dispose();
							}
							for (let i = 0; i < 25; i++) {
								const m = new Tone.Meter({ channelCount: 2 }).toDestination();
								m.dispose();
							}
							await new Promise((r) => setTimeout(r, 100));
						} else if (id === "offline_context_dispose_transport") {
							for (let i = 0; i < 20; i++) {
								const c = new Tone.OfflineContext(1, 0.05, 8000);
								void c.transport;
								void c.destination;
								c.dispose();
							}
						} else if (id === "signal_lifecycle_soak") {
							for (let i = 0; i < 100; i++) {
								const sig = new Tone.Signal(440).toDestination();
								sig.setValueAtTime(880, ctx.now() + 0.05);
								sig.dispose();
							}
							if (mode === "offline_rendered") {
								const buf = await ctx.render(false);
								buf.dispose();
							} else if (mode === "live_suspended") {
								await new Promise((r) => setTimeout(r, 100));
							} else if (mode === "live_running_300ms") {
								await new Promise((r) => setTimeout(r, 300));
							}
						} else if (id === "synth_monosynth_fmsynth_soak") {
							for (let i = 0; i < 30; i++) {
								const s = new Tone.Synth().toDestination();
								s.triggerAttackRelease("C4", 0.05, ctx.now());
								s.dispose();
								const m = new Tone.MonoSynth().toDestination();
								m.triggerAttackRelease("A3", 0.05, ctx.now());
								m.dispose();
								const f = new Tone.FMSynth().toDestination();
								f.triggerAttackRelease("E4", 0.05, ctx.now());
								f.dispose();
							}
							if (mode === "live_suspended") {
								await new Promise((r) => setTimeout(r, 100));
							} else if (mode === "live_running_300ms") {
								await new Promise((r) => setTimeout(r, 300));
							}
						} else if (id === "polysynth_future_dispose") {
							for (let i = 0; i < 30; i++) {
								const poly = new Tone.PolySynth(Tone.Synth).toDestination();
								// Schedule 5s in the future so pending timeout is still active at 300ms
								poly.triggerAttackRelease(
									["C4", "E4", "G4"],
									0.2,
									ctx.now() + 5.0
								);
								poly.releaseAll(ctx.now() + 5.1);
								poly.dispose();
							}
							if (mode === "live_suspended") {
								await new Promise((r) => setTimeout(r, 100));
							} else if (mode === "live_running_300ms") {
								await new Promise((r) => setTimeout(r, 300));
							}
						} else if (id === "synced_signal_ctor_leak") {
							for (let i = 0; i < 50; i++) {
								const sig = new Tone.SyncedSignal(0).toDestination();
								sig.linearRampToValueAtTime(1, 0.5);
								sig.dispose();
							}
							if (mode === "live_suspended") {
								await new Promise((r) => setTimeout(r, 100));
							} else if (mode === "live_running_300ms") {
								await new Promise((r) => setTimeout(r, 300));
							}
						} else if (id === "sampler_active_sources_dispose") {
							const buf = window.__labAuditBuf;
							for (let i = 0; i < 30; i++) {
								const sampler = new Tone.Sampler({
									urls: { C4: buf },
								}).toDestination();
								sampler.triggerAttackRelease(
									["C4", "E4", "G4", "B4"],
									5.0,
									ctx.currentTime
								);
								sampler.dispose();
							}
							if (mode === "live_suspended") {
								await new Promise((r) => setTimeout(r, 100));
							} else if (mode === "live_running_300ms") {
								await new Promise((r) => setTimeout(r, 300));
							}
						} else if (id === "omni_fat_oscillator_switch_leak") {
							const omni = window.__labAuditObj;
							const fat = window.__labAuditObj2;
							const omniTypes = [
								"fmsine",
								"amsine",
								"fatsine",
								"pulse",
								"pwm",
								"sine",
							];
							for (let r = 0; r < 3; r++) {
								for (const oscType of omniTypes) {
									omni.type = oscType;
								}
							}
							const fatCounts = [1, 4, 6, 3];
							for (let r = 0; r < 4; r++) {
								for (const cnt of fatCounts) {
									fat.count = cnt;
								}
							}
							const targetTime = ctx.currentTime + 0.45;
							const deadline = performance.now() + 4000;
							while (
								ctx.currentTime < targetTime &&
								performance.now() < deadline
							) {
								await new Promise((r) => setTimeout(r, 25));
							}
							await new Promise((r) => setTimeout(r, 50));
						}

						const timeouts = getTimeouts(ctx) - t0;
						const edges = window.__labTrackers.snapshot().nativeEdges;
						window.__labTrackers.reset();
						return { timeouts, edges };
					},
					{ id: spec.id, mode: spec.mode }
				);

				// Step 4: Capture AFTER V8 Heap Snapshot & compute exact retained deltas + strong GC retainer chain
				const heapAfter = await measureHeap(cdpClient);
				const rawAfter = await captureV8HeapSnapshot(cdpClient);
				const parsedAfter = parseV8HeapSnapshot(rawAfter);
				const diff = summarizeSnapshotDiff(
					beforeSummary,
					parsedAfter,
					spec.watch
				);

				// Step 5: Tear down host context cleanly before next audit spec
				await page.evaluate(async () => {
					const Tone = window.Tone;
					if (window.__labAuditObj && !window.__labAuditObj.disposed) {
						window.__labAuditObj.dispose();
					}
					if (window.__labAuditObj2 && !window.__labAuditObj2.disposed) {
						window.__labAuditObj2.dispose();
					}
					if (window.__labAuditBuf) {
						window.__labAuditBuf.dispose();
					}
					if (window.__labAuditCtx) {
						await window.__labAuditCtx.close();
						window.__labAuditCtx.dispose();
					}
					if (window.__labAuditPrev) {
						Tone.setContext(window.__labAuditPrev);
					}
					delete window.__labAuditObj;
					delete window.__labAuditObj2;
					delete window.__labAuditBuf;
					delete window.__labAuditCtx;
					delete window.__labAuditPrev;
					window.__labTrackers.reset();
				});

				const wallMs = performance.now() - tStart;
				const heapDeltaKB = heapAfter.jsHeapKB - heapBefore.jsHeapKB;
				const totalRetained = Object.values(diff.deltas).reduce(
					(acc, v) => acc + Math.max(0, v),
					0
				);
				const passed = spec.expectZero ? totalRetained === 0 : null;

				results.push({
					id: spec.id,
					mode: spec.mode,
					probe: spec.probe,
					wallMs,
					heapDeltaKB,
					timeouts: meta.timeouts,
					edges: meta.edges,
					deltas: diff.deltas,
					retainerLabel: diff.retainerLabel,
					retainerChain: diff.retainerChain,
					passed,
				});
			}

			return { toneVersion, audit: results };
		} finally {
			try {
				await cdpClient.detach();
			} catch {
				// Ignore detach errors during teardown
			}
		}
	});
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
			await warmupTonePage(page);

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

	if (args.heapAudit) {
		const report = await runHeapAuditInChrome(args.scenarioFilter);
		const totalWallMs = performance.now() - t0;

		const header = [
			padRight("Scenario", 32),
			padRight("Mode", 18),
			padRight("Probe", 8),
			padLeft("TOut", 5),
			padLeft("Edges", 6),
			padLeft("Heap(KB)", 9),
			"V8 Heap Snapshot Retained Object Deltas (after 2x GC)",
		].join(" | ");

		console.log(
			`Tone.js CDP V8 Heap Snapshot Audit (Tone v${report.toneVersion}, wall=${totalWallMs.toFixed(0)}ms)`
		);
		console.log("-".repeat(header.length + 28));
		console.log(header);
		console.log("-".repeat(header.length + 28));

		let negCtrlFailed = 0;
		for (const r of report.audit) {
			if (r.passed === false) {
				negCtrlFailed++;
			}
			const deltaStr = Object.entries(r.deltas)
				.map(([k, v]) => `${k}:${formatSigned(v)}`)
				.join(", ");
			console.log(
				[
					padRight(r.id, 32),
					padRight(r.mode, 18),
					padRight(r.probe, 8),
					padLeft(formatSigned(r.timeouts), 5),
					padLeft(formatSigned(r.edges), 6),
					padLeft(formatHeapDelta(r.heapDeltaKB), 9),
					deltaStr,
				].join(" | ")
			);
			if (r.retainerChain) {
				console.log(`    Retainer (${r.retainerLabel}): ${r.retainerChain}`);
			}
		}
		console.log("-".repeat(header.length + 28));
		console.log(
			`Audit complete: ${report.audit.length} snapshot pairs (negative control failures: ${negCtrlFailed}, total wall: ${totalWallMs.toFixed(0)} ms)`
		);

		if (args.jsonPath) {
			const payload = {
				recordedAt: new Date().toISOString(),
				toneVersion: report.toneVersion,
				totalWallMs,
				negCtrlFailed,
				audit: report.audit,
			};
			await mkdir(dirname(args.jsonPath), { recursive: true });
			await writeFile(
				args.jsonPath,
				`${JSON.stringify(payload, null, "\t")}\n`,
				"utf-8"
			);
			console.log(`Wrote JSON heap audit report to ${args.jsonPath}`);
		}

		if (negCtrlFailed > 0) {
			process.exitCode = 1;
		}
		return;
	}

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
