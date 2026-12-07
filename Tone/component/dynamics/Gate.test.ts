import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { Offline } from "../../../test/helper/Offline.js";
import { createAudioContext } from "../../core/context/AudioContext.js";
import { Context } from "../../core/context/Context.js";
import { Gain } from "../../core/context/Gain.js";
import { connect } from "../../core/context/ToneAudioNode.js";
import { GreaterThan } from "../../signal/GreaterThan.js";
import { Signal } from "../../signal/Signal.js";
import { WaveShaper } from "../../signal/WaveShaper.js";
import { Oscillator } from "../../source/oscillator/Oscillator.js";
import { Gate } from "./Gate.js";

interface GateInternals {
	_follower: {
		_abs: {
			_abs: WaveShaper;
		};
	};
	_gt: {
		connect: GreaterThan["connect"];
		_gtz: {
			_thresh: WaveShaper;
		};
	};
	_gate: Gain;
}

function waitForRunning(ctx: Context): Promise<void> {
	if (ctx.state === "running") {
		return Promise.resolve();
	}
	return new Promise<void>((resolve) => {
		const onStateChange = (state: AudioContextState) => {
			if (state === "running") {
				ctx.off("statechange", onStateChange);
				resolve();
			}
		};
		ctx.on("statechange", onStateChange);
	});
}

async function measureAudioWindow(
	ctx: Context,
	analyser: AnalyserNode,
	durationSeconds: number,
	maxWaitMs = 2000
): Promise<{ peak: number; finalPeak: number; elapsed: number }> {
	const buffer = new Float32Array(analyser.fftSize);
	const startAudioTime = ctx.currentTime;
	const deadline = performance.now() + maxWaitMs;
	let peak = 0;
	let finalPeak = 0;
	do {
		await new Promise<void>((resolve) => setTimeout(resolve, 10));
		analyser.getFloatTimeDomainData(buffer);
		let blockPeak = 0;
		for (let i = 0; i < buffer.length; i++) {
			const abs = Math.abs(buffer[i]);
			if (abs > blockPeak) {
				blockPeak = abs;
			}
		}
		if (blockPeak > peak) {
			peak = blockPeak;
		}
		finalPeak = blockPeak;
	} while (
		ctx.currentTime - startAudioTime < durationSeconds &&
		performance.now() < deadline
	);
	return {
		peak,
		finalPeak,
		elapsed: ctx.currentTime - startAudioTime,
	};
}

describe("Gate", () => {
	BasicTests(Gate);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const gate = new Gate(-10, 0.1).toDestination();
				const osc = new Oscillator().connect(gate);
				osc.start(0);
				osc.volume.value = -100;
				osc.volume.exponentialRampToValueAtTime(0, 0.5);
			},
			"gate.wav",
			0.18
		);
	});

	context("Signal Gating", () => {
		it("handles getter/setter as Object", () => {
			const gate = new Gate();
			const values = {
				smoothing: 0.2,
				threshold: -20,
			};
			gate.set(values);
			expect(gate.get().smoothing).to.be.closeTo(0.2, 0.001);
			expect(gate.get().threshold).to.be.closeTo(-20, 0.1);
			gate.dispose();
		});

		it("can be constructed with an object", () => {
			const gate = new Gate({
				smoothing: 0.3,
				threshold: -5,
			});
			expect(gate.smoothing).to.be.closeTo(0.3, 0.001);
			expect(gate.threshold).to.be.closeTo(-5, 0.1);
			gate.dispose();
		});

		it("gates the incoming signal when below the threshold", async () => {
			const buffer = await Offline(() => {
				const gate = new Gate(-9);
				const sig = new Signal(-12, "decibels");
				sig.connect(gate);
				gate.toDestination();
			});
			expect(buffer.isSilent()).to.be.true;
		});

		it("passes the incoming signal when above the threshold", async () => {
			const buffer = await Offline(() => {
				const gate = new Gate(-11);
				const sig = new Signal(-10, "decibels");
				sig.connect(gate);
				gate.toDestination();
			});
			expect(buffer.max()).to.be.above(0);
		});
	});

	context("Suspended Context Lifecycle", () => {
		it("prevents speaker blast amplitude during suspended-to-running resume before statechange and opens cleanly once running", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			const originalOnStateChange = ac.onstatechange;
			let gate: Gate | undefined;
			let source: ConstantSourceNode | undefined;
			let analyser: AnalyserNode | undefined;
			let muteGain: GainNode | undefined;
			try {
				await ac.suspend();
				expect(ctx.state).to.equal("suspended");

				gate = new Gate({
					context: ctx,
					threshold: -40,
					smoothing: 0.005,
				});
				source = ctx.createConstantSource();
				source.offset.setValueAtTime(0.5, 0);
				analyser = ctx.createAnalyser();
				analyser.fftSize = 2048;
				muteGain = ctx.createGain();
				muteGain.gain.setValueAtTime(0, 0);

				connect(source, gate);
				gate.connect(analyser);
				analyser.connect(muteGain);
				muteGain.connect(ac.destination);
				source.start(0);

				// Hold back Context's statechange forwarding to measure the real
				// audio-thread render window between resume() and main-thread statechange
				ac.onstatechange = null;
				await ctx.resume();
				expect(ctx.state).to.equal("running");

				const preWindow = await measureAudioWindow(ctx, analyser, 0.06);
				expect(preWindow.elapsed).to.be.at.least(0.06);
				expect(preWindow.peak).to.equal(0);

				// Deliver the deferred statechange so WaveShaper clamping curves
				// install before Gate wires the comparator into _gate.gain
				ctx.emit("statechange", "running");

				const postWindow = await measureAudioWindow(
					ctx,
					analyser,
					0.08
				);
				expect(postWindow.elapsed).to.be.at.least(0.08);
				expect(postWindow.peak).to.be.at.most(0.51);
				expect(postWindow.finalPeak).to.be.closeTo(0.5, 0.01);
			} finally {
				ac.onstatechange = originalOnStateChange;
				try {
					source?.stop();
				} catch {
					// ignore if already stopped or not started
				}
				source?.disconnect();
				analyser?.disconnect();
				muteGain?.disconnect();
				gate?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("defers connecting comparator to gain with gain initialized to 0 until suspended context runs", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let gate: Gate | undefined;
			try {
				await ac.suspend();
				expect(ctx.state).to.equal("suspended");

				const ctorConnectSpy = sinon.spy(
					GreaterThan.prototype,
					"connect"
				);
				gate = new Gate({ context: ctx });
				expect(ctorConnectSpy.callCount).to.equal(0);
				ctorConnectSpy.restore();

				const internals = gate as unknown as GateInternals;
				const absShaper = internals._follower._abs._abs;
				const threshShaper = internals._gt._gtz._thresh;

				expect(internals._gate.gain.value).to.equal(0);
				expect(internals._gate.gain.overridden).to.equal(false);
				expect(absShaper.input.curve).to.equal(null);
				expect(threshShaper.input.curve).to.equal(null);

				const observed: {
					absCurve: Float32Array | null;
					threshCurve: Float32Array | null;
					destination: unknown;
					calls: number;
				} = {
					absCurve: null,
					threshCurve: null,
					destination: undefined,
					calls: 0,
				};
				const originalConnect = internals._gt.connect.bind(
					internals._gt
				);
				sinon
					.stub(internals._gt, "connect")
					.callsFake((destination, outputNum, inputNum) => {
						observed.calls++;
						observed.destination = destination;
						observed.absCurve = absShaper.input.curve;
						observed.threshCurve = threshShaper.input.curve;
						return originalConnect(
							destination,
							outputNum,
							inputNum
						);
					});

				const running = waitForRunning(ctx);
				await ctx.resume();
				await running;

				expect(ctx.state).to.equal("running");
				expect(observed.calls).to.equal(1);
				expect(observed.destination === internals._gate.gain).to.equal(
					true
				);
				expect(observed.absCurve).to.not.equal(null);
				expect(observed.absCurve!.length).to.equal(1024);
				expect(observed.threshCurve).to.not.equal(null);
				expect(observed.threshCurve!.length).to.equal(127);
				expect(Math.min(...Array.from(observed.threshCurve!))).to.equal(
					0
				);
				expect(Math.max(...Array.from(observed.threshCurve!))).to.equal(
					1
				);
				expect(internals._gate.gain.overridden).to.equal(true);
				expect(internals._gate.gain.value).to.equal(0);
			} finally {
				sinon.restore();
				gate?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("removes pending _onContextRunning listener on dispose while suspended and supports double-dispose", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let gate: Gate | undefined;
			const onSpy = sinon.spy(ctx, "on");
			const offSpy = sinon.spy(ctx, "off");
			try {
				await ac.suspend();
				expect(ctx.state).to.equal("suspended");
				onSpy.resetHistory();
				offSpy.resetHistory();

				gate = new Gate({ context: ctx });
				const internals = gate as unknown as GateInternals;
				const connectSpy = sinon.spy(internals._gt, "connect");
				const stateChangeAdds = onSpy.args.filter(
					(args) => args[0] === "statechange"
				);
				expect(stateChangeAdds.length).to.be.above(0);

				gate.dispose();
				expect(() => gate!.dispose()).to.not.throw();

				const removedCallbacks = new Set(
					offSpy.args
						.filter((args) => args[0] === "statechange")
						.map((args) => args[1])
				);
				for (const args of stateChangeAdds) {
					expect(removedCallbacks.has(args[1])).to.equal(true);
				}
				const ctxEvents = ctx as unknown as {
					_events?: { statechange?: unknown[] };
				};
				expect(ctxEvents._events?.statechange?.length ?? 0).to.equal(0);

				ctx.emit("statechange", "running");
				expect(connectSpy.callCount).to.equal(0);

				const running = waitForRunning(ctx);
				await ctx.resume();
				await running;
				expect(connectSpy.callCount).to.equal(0);
				expect(internals._gate.gain.overridden).to.equal(false);
				expect(internals._follower._abs._abs.input.curve).to.equal(
					null
				);
				expect(internals._gt._gtz._thresh.input.curve).to.equal(null);
			} finally {
				sinon.restore();
				gate?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("connects synchronously on running context and opens and closes from t = 0 offline", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let runningGate: Gate | undefined;
			const onSpy = sinon.spy(ctx, "on");
			try {
				await ctx.resume();
				expect(ctx.state).to.equal("running");
				onSpy.resetHistory();

				runningGate = new Gate({ context: ctx });
				const internals = runningGate as unknown as GateInternals;
				expect(internals._gate.gain.overridden).to.equal(true);
				expect(internals._gate.gain.value).to.equal(0);
				expect(internals._follower._abs._abs.input.curve).to.not.equal(
					null
				);
				expect(internals._gt._gtz._thresh.input.curve).to.not.equal(
					null
				);
				expect(
					onSpy.args.filter((args) => args[0] === "statechange")
						.length
				).to.equal(0);
			} finally {
				sinon.restore();
				runningGate?.dispose();
				await ctx.close();
				ctx.dispose();
			}

			let offlineOverridden = false;
			const buffer = await Offline(() => {
				const gate = new Gate(-40, 0.005).toDestination();
				offlineOverridden = (gate as unknown as GateInternals)._gate
					.gain.overridden;
				const sig = new Signal(1).connect(gate);
				sig.setValueAtTime(0.005, 0.01);
			}, 0.05);

			const samples = buffer.toArray()[0];
			expect(offlineOverridden).to.equal(true);
			expect(samples[0]).to.be.closeTo(1, 0.001);
			expect(buffer.max()).to.be.closeTo(1, 0.001);
			expect(samples[samples.length - 1]).to.equal(0);
		});

		it("disposes follower and removes statechange listeners if constructor throws", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			try {
				await ac.suspend();
				expect(ctx.state).to.equal("suspended");
				const ctxEvents = ctx as unknown as {
					_events?: { statechange?: unknown[] };
				};
				expect(ctxEvents._events?.statechange?.length ?? 0).to.equal(0);

				expect(
					() => new Gate({ context: ctx, threshold: Infinity })
				).to.throw();
				expect(ctxEvents._events?.statechange?.length ?? 0).to.equal(0);
			} finally {
				await ctx.close();
				ctx.dispose();
			}
		});
	});
});
