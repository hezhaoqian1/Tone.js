import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { Signal } from "../signal/Signal.js";
import { Oscillator } from "../source/index.js";
import { LFO } from "../source/oscillator/LFO.js";
import { Chorus } from "./Chorus.js";

describe("Chorus", () => {
	BasicTests(Chorus);
	EffectTests(Chorus);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const chorus = new Chorus().toDestination().start();
				const osc = new Oscillator(220, "sawtooth")
					.connect(chorus)
					.start();
			},
			"chorus.wav",
			0.25
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const chorus = new Chorus({
				frequency: 2,
				delayTime: 1,
				depth: 0.4,
				spread: 90,
			});
			expect(chorus.frequency.value).to.be.closeTo(2, 0.01);
			expect(chorus.delayTime).to.be.closeTo(1, 0.01);
			expect(chorus.depth).to.be.closeTo(0.4, 0.01);
			expect(chorus.spread).to.be.equal(90);
			chorus.dispose();
		});

		it("can get/set the options", () => {
			const chorus = new Chorus();
			chorus.set({
				type: "square",
			});
			expect(chorus.get().type).to.equal("square");
			chorus.dispose();
		});

		it("can get/set the delayTime", () => {
			const chorus = new Chorus();
			chorus.delayTime = 3;
			expect(chorus.delayTime).to.equal(3);
			chorus.dispose();
		});

		it("can be started and stopped", () => {
			const chorus = new Chorus();
			chorus.start().stop("+0.2");
			chorus.dispose();
		});

		it("can sync the frequency to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const chorus = new Chorus(2);
				chorus.sync();
				chorus.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(4, 0.1);
		});

		it("can unsync the frequency to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const chorus = new Chorus(2);
				chorus.sync();
				chorus.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
				chorus.unsync();
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(2, 0.1);
		});

		it("initializes LFO delay range, spread, and type immediately before lookAhead", async () => {
			const delayBuffer = await Offline(
				(context) => {
					context.lookAhead = 0.1;
					context.now = () => context.currentTime + context.lookAhead;
					const chorus = new Chorus({
						delayTime: 5,
						depth: 0,
						wet: 1,
					}).toDestination();
					new Signal(1).connect(chorus);
				},
				0.2,
				2
			);
			const [delayL, delayR] = delayBuffer.toArray() as Float32Array[];
			const sampleIdx = Math.floor(0.05 * delayBuffer.sampleRate);
			expect(delayL[sampleIdx]).to.be.closeTo(1, 0.05);
			expect(delayR[sampleIdx]).to.be.closeTo(1, 0.05);

			const spreadBuffer = await Offline(
				(context) => {
					context.lookAhead = 0.1;
					context.now = () => context.currentTime + context.lookAhead;
					const chorus = new Chorus({
						delayTime: 20,
						depth: 1,
						spread: 0,
						type: "sine",
						wet: 1,
					}).toDestination();
					const sig = new Signal(0).connect(chorus);
					sig.setValueAtTime(1, 0.01);
				},
				0.15,
				2
			);
			const [spreadL, spreadR] = spreadBuffer.toArray() as Float32Array[];
			const spreadIdx = Math.floor(0.02 * spreadBuffer.sampleRate);
			expect(spreadL[spreadIdx]).to.be.closeTo(1, 0.05);
			expect(spreadR[spreadIdx]).to.be.closeTo(1, 0.05);

			let chorus: Chorus | undefined;
			try {
				const minSpy = sinon.spy(LFO.prototype, "min", ["set"]);
				const maxSpy = sinon.spy(LFO.prototype, "max", ["set"]);
				const typeSpy = sinon.spy(LFO.prototype, "type", ["set"]);
				const phaseSpy = sinon.spy(LFO.prototype, "phase", ["set"]);
				chorus = new Chorus({
					delayTime: 3.5,
					depth: 0.7,
					spread: 90,
					type: "square",
				});
				expect(minSpy.set.callCount).to.equal(0);
				expect(maxSpy.set.callCount).to.equal(0);
				expect(typeSpy.set.callCount).to.equal(0);
				expect(phaseSpy.set.callCount).to.equal(0);
				expect(chorus.delayTime).to.be.closeTo(3.5, 0.01);
				expect(chorus.depth).to.be.closeTo(0.7, 0.01);
				expect(chorus.spread).to.equal(90);
				expect(chorus.type).to.equal("square");
			} finally {
				sinon.restore();
				chorus?.dispose();
			}
		});

		it("does not stop running LFOs when unsync() is called while not synced", async () => {
			const referenceBuffer = await Offline(
				() => {
					const chorus = new Chorus({
						frequency: 10,
						delayTime: 5,
						depth: 0.7,
						wet: 1,
					})
						.toDestination()
						.start(0);
					new Oscillator(440, "sine").connect(chorus).start(0);
				},
				0.2,
				2
			);

			const stoppedBuffer = await Offline(
				() => {
					const chorus = new Chorus({
						frequency: 10,
						delayTime: 5,
						depth: 0.7,
						wet: 1,
					}).toDestination();
					new Oscillator(440, "sine").connect(chorus).start(0);
				},
				0.2,
				2
			);

			let stateAfterImmediateUnsync: [string, string] = ["", ""];
			let stateAfterMidUnsync: [string, string] = ["", ""];
			const unsyncedBuffer = await Offline(
				() => {
					const chorus = new Chorus({
						frequency: 10,
						delayTime: 5,
						depth: 0.7,
						wet: 1,
					})
						.toDestination()
						.start(0);
					const { _lfoL: lfoL, _lfoR: lfoR } = chorus as unknown as {
						_lfoL: LFO;
						_lfoR: LFO;
					};
					chorus.unsync();
					stateAfterImmediateUnsync = [lfoL.state, lfoR.state];
					new Oscillator(440, "sine").connect(chorus).start(0);
					return atTime(0.05, () => {
						chorus.unsync();
						stateAfterMidUnsync = [lfoL.state, lfoR.state];
					});
				},
				0.2,
				2
			);

			expect(stateAfterImmediateUnsync).to.deep.equal([
				"started",
				"started",
			]);
			expect(stateAfterMidUnsync).to.deep.equal(["started", "started"]);

			const refChannels = referenceBuffer.toArray();
			const stoppedChannels = stoppedBuffer.toArray();
			const unsyncedChannels = unsyncedBuffer.toArray();
			const checkStart = Math.floor(0.06 * unsyncedBuffer.sampleRate);
			const checkEnd = Math.floor(0.19 * unsyncedBuffer.sampleRate);
			for (let ch = 0; ch < 2; ch++) {
				let maxDiffFromRef = 0;
				let maxDiffFromStopped = 0;
				for (let i = 0; i < unsyncedChannels[ch].length; i++) {
					maxDiffFromRef = Math.max(
						maxDiffFromRef,
						Math.abs(unsyncedChannels[ch][i] - refChannels[ch][i])
					);
				}
				for (let i = checkStart; i < checkEnd; i++) {
					maxDiffFromStopped = Math.max(
						maxDiffFromStopped,
						Math.abs(
							unsyncedChannels[ch][i] - stoppedChannels[ch][i]
						)
					);
				}
				expect(maxDiffFromRef).to.be.lessThan(1e-4);
				expect(maxDiffFromStopped).to.be.greaterThan(0.5);
			}
		});

		it("treats repeated sync() and unsync() calls as idempotent, stops synced LFOs on unsync(), and guards disposed instances", async () => {
			await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const chorus = new Chorus(2);
				const { _lfoL: lfoL, _lfoR: lfoR } = chorus as unknown as {
					_lfoL: LFO;
					_lfoR: LFO;
				};
				try {
					const syncSpyL = sinon.spy(lfoL, "sync");
					const syncSpyR = sinon.spy(lfoR, "sync");
					const unsyncSpyL = sinon.spy(lfoL, "unsync");
					const unsyncSpyR = sinon.spy(lfoR, "unsync");

					chorus.unsync();
					expect(unsyncSpyL.callCount).to.equal(0);
					expect(unsyncSpyR.callCount).to.equal(0);
					expect(syncedSignals.length).to.equal(0);

					chorus.sync();
					chorus.sync();
					expect(syncSpyL.callCount).to.equal(1);
					expect(syncSpyR.callCount).to.equal(1);
					expect(syncedSignals.length).to.equal(2);

					chorus.unsync();
					chorus.unsync();
					expect(unsyncSpyL.callCount).to.equal(1);
					expect(unsyncSpyR.callCount).to.equal(1);
					expect(syncedSignals.length).to.equal(0);
					expect(chorus.frequency.value).to.be.closeTo(2, 0.01);

					chorus.sync();
					chorus.sync();
					expect(syncSpyL.callCount).to.equal(2);
					expect(syncSpyR.callCount).to.equal(2);
					expect(syncedSignals.length).to.equal(2);

					chorus.dispose();
					expect(syncedSignals.length).to.equal(0);
					chorus.sync();
					chorus.unsync();
					expect(syncSpyL.callCount).to.equal(2);
					expect(syncSpyR.callCount).to.equal(2);
					expect(unsyncSpyL.callCount).to.equal(1);
					expect(unsyncSpyR.callCount).to.equal(1);
					expect(syncedSignals.length).to.equal(0);
				} finally {
					sinon.restore();
				}
			}, 0.05);

			let syncedStateBeforeUnsync: [string, string] = ["", ""];
			let stateAfterSyncedUnsync: [string, string] = ["", ""];
			let stateAfterUnsyncedRestartAndUnsync: [string, string] = ["", ""];
			await Offline(({ transport }) => {
				const chorus = new Chorus(2);
				const { _lfoL: lfoL, _lfoR: lfoR } = chorus as unknown as {
					_lfoL: LFO;
					_lfoR: LFO;
				};
				chorus.sync().start(0);
				transport.start(0);
				return atTime(0.05, () => {
					syncedStateBeforeUnsync = [lfoL.state, lfoR.state];
					chorus.unsync();
					stateAfterSyncedUnsync = [lfoL.state, lfoR.state];
					chorus.start();
					chorus.unsync();
					stateAfterUnsyncedRestartAndUnsync = [
						lfoL.state,
						lfoR.state,
					];
				});
			}, 0.1);
			expect(syncedStateBeforeUnsync).to.deep.equal([
				"started",
				"started",
			]);
			expect(stateAfterSyncedUnsync).to.deep.equal([
				"stopped",
				"stopped",
			]);
			expect(stateAfterUnsyncedRestartAndUnsync).to.deep.equal([
				"started",
				"started",
			]);

			const repeatedSyncBuffer = await Offline(({ transport }) => {
				const chorus = new Chorus(2);
				chorus.sync();
				chorus.sync();
				chorus.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(repeatedSyncBuffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(repeatedSyncBuffer.getValueAtTime(0.05)).to.be.closeTo(
				4,
				0.1
			);
		});
	});
});
