import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { Signal } from "../signal/Signal.js";
import { Oscillator } from "../source/index.js";
import { LFO } from "../source/oscillator/LFO.js";
import { ToneOscillatorType } from "../source/oscillator/OscillatorInterface.js";
import { Tremolo } from "./Tremolo.js";

describe("Tremolo", () => {
	BasicTests(Tremolo);
	EffectTests(Tremolo);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const tremolo = new Tremolo().toDestination().start(0.2);
				const osc = new Oscillator().connect(tremolo).start();
			},
			"tremolo.wav",
			0.05
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const tremolo = new Tremolo({
				depth: 0.2,
				type: "sawtooth",
				spread: 160,
			});
			expect(tremolo.depth.value).to.be.closeTo(0.2, 0.001);
			expect(tremolo.type).to.equal("sawtooth");
			expect(tremolo.spread).to.equal(160);
			tremolo.dispose();
		});

		it("can be started and stopped", () => {
			const tremolo = new Tremolo();
			tremolo.start().stop("+0.2");
			tremolo.dispose();
		});

		it("can get/set the options", () => {
			const tremolo = new Tremolo();
			tremolo.set({
				frequency: 2.4,
				type: "triangle",
			});
			expect(tremolo.get().frequency).to.be.closeTo(2.4, 0.01);
			expect(tremolo.get().type).to.equal("triangle");
			tremolo.dispose();
		});

		it("can set the frequency and depth", () => {
			const tremolo = new Tremolo();
			tremolo.depth.value = 0.4;
			tremolo.frequency.value = 0.4;
			expect(tremolo.depth.value).to.be.closeTo(0.4, 0.01);
			expect(tremolo.frequency.value).to.be.closeTo(0.4, 0.01);
			tremolo.dispose();
		});

		it("unsyncs all synced frequency signals from Transport on dispose", async () => {
			await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const tremolo = new Tremolo();
				tremolo.sync();
				expect(syncedSignals.length).to.equal(3);

				tremolo.dispose();
				expect(tremolo.disposed).to.be.true;
				expect(syncedSignals.length).to.equal(0);

				tremolo.dispose();
				expect(syncedSignals.length).to.equal(0);
			});
		});

		it("treats repeated sync() and unsync() calls as idempotent and disconnects cleanly on dispose", async () => {
			await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const bpmNative = (
					transport.bpm as unknown as {
						output: { output: { output: AudioNode } };
					}
				).output.output.output;
				try {
					const connectSpy = sinon.spy(bpmNative, "connect");
					const disconnectSpy = sinon.spy(bpmNative, "disconnect");

					const tremolo = new Tremolo(2, 0.5);
					tremolo.unsync();
					expect(syncedSignals.length).to.equal(0);
					expect(tremolo.frequency.value).to.be.closeTo(2, 0.01);
					expect(connectSpy.callCount).to.equal(0);

					tremolo.sync();
					tremolo.sync();
					expect(syncedSignals.length).to.equal(3);
					expect(connectSpy.callCount).to.equal(3);

					tremolo.unsync();
					tremolo.unsync();
					expect(syncedSignals.length).to.equal(0);
					expect(tremolo.frequency.value).to.be.closeTo(2, 0.01);
					expect(disconnectSpy.callCount).to.equal(3);

					tremolo.frequency.value = 5;
					tremolo.sync();
					tremolo.sync();
					expect(syncedSignals.length).to.equal(3);
					expect(connectSpy.callCount).to.equal(6);
					const connectedTargets = connectSpy
						.getCalls()
						.map((call) => (call.args as unknown[])[0]);

					tremolo.dispose();
					expect(syncedSignals.length).to.equal(0);
					expect(disconnectSpy.callCount).to.equal(6);
					const disconnectedTargets = disconnectSpy
						.getCalls()
						.map((call) => (call.args as unknown[])[0]);
					expect(disconnectedTargets).to.have.members(
						connectedTargets
					);
				} finally {
					sinon.restore();
				}
			}, 0.05);

			const repeatedBuffer = await Offline(({ transport }) => {
				const tremolo = new Tremolo(2, 0.5);
				tremolo.sync();
				tremolo.sync();
				tremolo.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(repeatedBuffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(repeatedBuffer.getValueAtTime(0.05)).to.be.closeTo(4, 0.1);

			const modifiedBuffer = await Offline(({ transport }) => {
				const tremolo = new Tremolo(2, 0.5);
				tremolo.sync();
				tremolo.frequency.value = 5;
				tremolo.sync();
				tremolo.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(modifiedBuffer.getValueAtTime(0)).to.be.closeTo(7, 0.1);
			expect(modifiedBuffer.getValueAtTime(0.05)).to.be.closeTo(9, 0.1);

			const reSyncedBuffer = await Offline(({ transport }) => {
				const tremolo = new Tremolo(2, 0.5);
				tremolo.sync();
				tremolo.unsync();
				tremolo.frequency.value = 5;
				tremolo.sync();
				tremolo.sync();
				tremolo.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(reSyncedBuffer.getValueAtTime(0)).to.be.closeTo(5, 0.1);
			expect(reSyncedBuffer.getValueAtTime(0.05)).to.be.closeTo(10, 0.1);
		});

		it("holds steady gain across lookAhead without a step click when spread is not 180", async () => {
			const referenceBuffer = await Offline(
				() => {
					const tremolo = new Tremolo({
						spread: 0,
						depth: 0.5,
					}).toDestination();
					new Signal(1).connect(tremolo);
				},
				0.2,
				2
			);

			let minSetCalls = -1;
			let maxSetCalls = -1;
			let typeSetCalls = -1;
			let phaseSetCalls = -1;
			const lookAheadBuffer = await Offline(
				(context) => {
					context.lookAhead = 0.1;
					context.now = () => context.currentTime + context.lookAhead;
					try {
						const minSpy = sinon.spy(LFO.prototype, "min", ["set"]);
						const maxSpy = sinon.spy(LFO.prototype, "max", ["set"]);
						const typeSpy = sinon.spy(LFO.prototype, "type", [
							"set",
						]);
						const phaseSpy = sinon.spy(LFO.prototype, "phase", [
							"set",
						]);

						const tremolo = new Tremolo({
							spread: 0,
							depth: 0.5,
						}).toDestination();
						minSetCalls = minSpy.set.callCount;
						maxSetCalls = maxSpy.set.callCount;
						typeSetCalls = typeSpy.set.callCount;
						phaseSetCalls = phaseSpy.set.callCount;
						expect(tremolo.spread).to.equal(0);
						expect(tremolo.depth.value).to.be.closeTo(0.5, 0.001);
						new Signal(1).connect(tremolo);
					} finally {
						sinon.restore();
					}
				},
				0.2,
				2
			);

			expect(minSetCalls).to.equal(0);
			expect(maxSetCalls).to.equal(0);
			expect(typeSetCalls).to.equal(0);
			expect(phaseSetCalls).to.equal(0);

			const refChannels = referenceBuffer.toArray();
			const testChannels = lookAheadBuffer.toArray();
			for (let ch = 0; ch < 2; ch++) {
				const ref = refChannels[ch];
				const actual = testChannels[ch];
				const expected = ref[ref.length - 1];
				expect(expected).to.be.greaterThan(0.7);
				let maxStep = 0;
				for (let i = 0; i < actual.length; i++) {
					expect(actual[i]).to.be.closeTo(expected, 0.01);
					if (i > 0) {
						maxStep = Math.max(
							maxStep,
							Math.abs(actual[i] - actual[i - 1])
						);
					}
				}
				expect(maxStep).to.be.lessThan(0.01);
			}
		});

		it("starts LFOs on autostart with configured spread, type, and inverted gain range before lookAhead", async () => {
			let minSetCalls = -1;
			let maxSetCalls = -1;
			let typeSetCalls = -1;
			let phaseSetCalls = -1;
			const startedSnapshots: Array<{
				min: number;
				max: number;
				phase: number;
				type: ToneOscillatorType;
				units: string;
			}> = [];
			const buffer = await Offline(
				(context) => {
					context.lookAhead = 0.1;
					context.now = () => context.currentTime + context.lookAhead;
					const originalStart = LFO.prototype.start;
					try {
						const minSpy = sinon.spy(LFO.prototype, "min", ["set"]);
						const maxSpy = sinon.spy(LFO.prototype, "max", ["set"]);
						const typeSpy = sinon.spy(LFO.prototype, "type", [
							"set",
						]);
						const phaseSpy = sinon.spy(LFO.prototype, "phase", [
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
								type: this.type,
								units: this.units,
							});
							return originalStart.call(this, time);
						});

						const tremolo = new Tremolo({
							autostart: true,
							frequency: 10,
							depth: 0.5,
							spread: 0,
							type: "triangle",
						}).toDestination();
						minSetCalls = minSpy.set.callCount;
						maxSetCalls = maxSpy.set.callCount;
						typeSetCalls = typeSpy.set.callCount;
						phaseSetCalls = phaseSpy.set.callCount;
						expect(tremolo.spread).to.equal(0);
						expect(tremolo.type).to.equal("triangle");
						new Signal(1).connect(tremolo);
					} finally {
						sinon.restore();
					}
				},
				0.15,
				2
			);

			expect(minSetCalls).to.equal(0);
			expect(maxSetCalls).to.equal(0);
			expect(typeSetCalls).to.equal(0);
			expect(phaseSetCalls).to.equal(0);
			expect(startedSnapshots).to.have.lengthOf(2);
			for (const snapshot of startedSnapshots) {
				expect(snapshot.min).to.be.closeTo(1, 1e-6);
				expect(snapshot.max).to.be.closeTo(0, 1e-6);
				expect(snapshot.phase).to.be.closeTo(90, 1e-6);
				expect(snapshot.type).to.equal("triangle");
				expect(snapshot.units).to.equal("gain");
			}

			const [left, right] = buffer.toArray();
			expect(left[0]).to.be.closeTo(0.75, 0.05);
			expect(left[Math.floor(0.05 * buffer.sampleRate)]).to.be.closeTo(
				0.25,
				0.05
			);

			const preLookAheadEnd = Math.floor(0.095 * buffer.sampleRate);
			let minPre = Infinity;
			let maxPre = -Infinity;
			for (let i = 0; i < preLookAheadEnd; i++) {
				minPre = Math.min(minPre, left[i]);
				maxPre = Math.max(maxPre, left[i]);
			}
			expect(minPre).to.be.gte(0.2);
			expect(minPre).to.be.lt(0.3);
			expect(maxPre).to.be.gt(0.7);
			expect(maxPre).to.be.lte(0.8);

			let maxChannelDiff = 0;
			let maxStepL = 0;
			let maxStepR = 0;
			for (let i = 0; i < left.length; i++) {
				maxChannelDiff = Math.max(
					maxChannelDiff,
					Math.abs(left[i] - right[i])
				);
				if (i > 0) {
					maxStepL = Math.max(
						maxStepL,
						Math.abs(left[i] - left[i - 1])
					);
					maxStepR = Math.max(
						maxStepR,
						Math.abs(right[i] - right[i - 1])
					);
				}
			}
			expect(maxChannelDiff).to.be.lessThan(0.01);
			expect(maxStepL).to.be.lessThan(0.01);
			expect(maxStepR).to.be.lessThan(0.01);
		});
	});
});
