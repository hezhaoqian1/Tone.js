import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { ToneAudioBuffer } from "../core/index.js";
import { Player } from "../source/buffer/Player.js";
import { LFO } from "../source/oscillator/LFO.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { Phaser } from "./Phaser.js";

describe("Phaser", () => {
	BasicTests(Phaser);
	EffectTests(Phaser);

	it("matches a file basic", async () => {
		const buffer = await ToneAudioBuffer.fromUrl("./test/audio/FWDL.wav");
		return CompareToFile(
			() => {
				const phaser = new Phaser(2, 6, 200).toDestination();
				const player = new Player(buffer).connect(phaser).start();
			},
			"phaser.wav",
			0.1
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const phaser = new Phaser({
				frequency: 0.2,
			});
			expect(phaser.frequency.value).to.be.closeTo(0.2, 0.01);
			phaser.dispose();
		});

		it("can get/set the options", () => {
			const phaser = new Phaser();
			phaser.set({
				octaves: 0.21,
				baseFrequency: 300,
			});
			expect(phaser.get().baseFrequency).to.be.closeTo(300, 0.01);
			expect(phaser.get().octaves).to.be.closeTo(0.21, 0.01);
			phaser.dispose();
		});

		it("treats repeated sync() and unsync() calls as idempotent and cleans up synced signals on dispose", async () => {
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

					const phaser = new Phaser(2);
					phaser.unsync();
					expect(syncedSignals.length).to.equal(0);
					expect(phaser.frequency.value).to.be.closeTo(2, 0.01);
					expect(connectSpy.callCount).to.equal(0);

					phaser.sync();
					phaser.sync();
					expect(syncedSignals.length).to.equal(3);
					expect(connectSpy.callCount).to.equal(3);

					phaser.unsync();
					phaser.unsync();
					expect(syncedSignals.length).to.equal(0);
					expect(phaser.frequency.value).to.be.closeTo(2, 0.01);
					expect(disconnectSpy.callCount).to.equal(3);

					phaser.sync();
					phaser.sync();
					expect(syncedSignals.length).to.equal(3);
					expect(connectSpy.callCount).to.equal(6);
					const connectedTargets = connectSpy
						.getCalls()
						.map((call) => (call.args as unknown[])[0]);

					phaser.dispose();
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
				const phaser = new Phaser(2);
				phaser.sync();
				phaser.sync();
				phaser.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(repeatedBuffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(repeatedBuffer.getValueAtTime(0.05)).to.be.closeTo(4, 0.1);

			const modifiedBuffer = await Offline(({ transport }) => {
				const phaser = new Phaser(2);
				phaser.sync();
				phaser.frequency.value = 5;
				phaser.sync();
				phaser.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(modifiedBuffer.getValueAtTime(0)).to.be.closeTo(7, 0.1);
			expect(modifiedBuffer.getValueAtTime(0.05)).to.be.closeTo(9, 0.1);
		});

		it("initializes LFO cutoff range and phase immediately before lookAhead without a transient spike", async () => {
			const referenceBuffer = await Offline(
				() => {
					const phaser = new Phaser({
						baseFrequency: 350,
						octaves: 3,
						Q: 10,
					}).toDestination();
					new Oscillator(440, "sine").connect(phaser).start(0);
				},
				0.2,
				2
			);

			let minSetCalls = -1;
			let maxSetCalls = -1;
			let phaseSetCalls = -1;
			const startedSnapshots: Array<{
				min: number;
				max: number;
				phase: number;
				units: string;
			}> = [];
			const lookAheadBuffer = await Offline(
				(context) => {
					context.lookAhead = 0.1;
					context.now = () => context.currentTime + context.lookAhead;
					const originalStart = LFO.prototype.start;
					try {
						const minSpy = sinon.spy(LFO.prototype, "min", ["set"]);
						const maxSpy = sinon.spy(LFO.prototype, "max", ["set"]);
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
								units: this.units,
							});
							return originalStart.call(this, time);
						});

						const phaser = new Phaser({
							baseFrequency: 350,
							octaves: 3,
							Q: 10,
						}).toDestination();
						minSetCalls = minSpy.set.callCount;
						maxSetCalls = maxSpy.set.callCount;
						phaseSetCalls = phaseSpy.set.callCount;
						expect(phaser.baseFrequency).to.be.closeTo(350, 0.01);
						expect(phaser.octaves).to.equal(3);
						new Oscillator(440, "sine").connect(phaser).start(0);
					} finally {
						sinon.restore();
					}
				},
				0.2,
				2
			);

			expect(minSetCalls).to.equal(0);
			expect(maxSetCalls).to.equal(0);
			expect(phaseSetCalls).to.equal(0);
			expect(startedSnapshots).to.have.lengthOf(2);
			expect(startedSnapshots[0].min).to.be.closeTo(350, 1e-6);
			expect(startedSnapshots[0].max).to.be.closeTo(2800, 1e-6);
			expect(startedSnapshots[0].phase).to.be.closeTo(0, 1e-6);
			expect(startedSnapshots[0].units).to.equal("frequency");
			expect(startedSnapshots[1].min).to.be.closeTo(350, 1e-6);
			expect(startedSnapshots[1].max).to.be.closeTo(2800, 1e-6);
			expect(startedSnapshots[1].phase).to.be.closeTo(180, 1e-6);
			expect(startedSnapshots[1].units).to.equal("frequency");

			const refChannels = referenceBuffer.toArray();
			const testChannels = lookAheadBuffer.toArray();
			const checkStart = Math.floor(0.08 * lookAheadBuffer.sampleRate);
			const checkEnd = Math.floor(0.15 * lookAheadBuffer.sampleRate);
			for (let ch = 0; ch < 2; ch++) {
				const ref = refChannels[ch];
				const actual = testChannels[ch];
				let maxDiff = 0;
				for (let i = 0; i < actual.length; i++) {
					maxDiff = Math.max(maxDiff, Math.abs(actual[i] - ref[i]));
				}
				expect(maxDiff).to.be.lessThan(1e-4);

				let maxAbs = 0;
				let maxSecondDiff = 0;
				for (let i = checkStart; i < checkEnd; i++) {
					maxAbs = Math.max(maxAbs, Math.abs(actual[i]));
					maxSecondDiff = Math.max(
						maxSecondDiff,
						Math.abs(actual[i] - 2 * actual[i - 1] + actual[i - 2])
					);
				}
				expect(maxAbs).to.be.lessThan(1.03);
				expect(maxSecondDiff).to.be.lessThan(0.01);
			}
		});
	});
});
