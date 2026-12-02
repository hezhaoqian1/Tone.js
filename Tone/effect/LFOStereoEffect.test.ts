import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { Offline } from "../../test/helper/Offline.js";
import { LFOStereoEffect, LFOStereoEffectOptions } from "./LFOStereoEffect.js";

describe("LFOStereoEffect", () => {
	class LFOStereoEffectTest extends LFOStereoEffect<LFOStereoEffectOptions> {
		getLfoState() {
			return this._lfoL.state;
		}
	}

	BasicTests(LFOStereoEffectTest);

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const stereoEffect = new LFOStereoEffectTest({
				frequency: 0.2,
			});
			expect(stereoEffect.frequency.value).to.be.closeTo(0.2, 0.01);
			stereoEffect.dispose();
		});

		it("can be started and stopped", () => {
			const stereoEffect = new LFOStereoEffectTest();
			stereoEffect.start().stop("+0.2");
			stereoEffect.dispose();
		});

		it("can get/set the options", () => {
			const stereoEffect = new LFOStereoEffectTest();
			stereoEffect.set({
				frequency: 2.4,
			});
			expect(stereoEffect.get().frequency).to.be.closeTo(2.4, 0.01);
			stereoEffect.dispose();
		});

		it("can set the frequency and depth", () => {
			const stereoEffect = new LFOStereoEffectTest();
			stereoEffect.frequency.value = 0.4;
			expect(stereoEffect.frequency.value).to.be.closeTo(0.4, 0.01);
			stereoEffect.dispose();
		});

		it("can sync the frequency to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const stereoEffect = new LFOStereoEffectTest({
					frequency: 2,
				});
				stereoEffect.sync();
				stereoEffect.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(4, 0.1);
		});

		it("can unsync the frequency to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const stereoEffect = new LFOStereoEffectTest({
					frequency: 2,
				});
				stereoEffect.sync();
				stereoEffect.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
				stereoEffect.unsync();
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(2, 0.1);
		});

		it("autostart the LFO", () => {
			const stereoEffect = new LFOStereoEffectTest({
				frequency: 0.2,
				autostart: true,
			});
			expect(stereoEffect.frequency.value).to.be.closeTo(0.2, 0.01);

			expect(stereoEffect.getLfoState()).to.equal("started");
			stereoEffect.dispose();
		});

		it("treats repeated sync() calls as idempotent without duplicating synced signals or summing BPM ratios", async () => {
			const repeatedBuffer = await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const stereoEffect = new LFOStereoEffectTest({
					frequency: 2,
				});
				stereoEffect.sync();
				const syncedCountAfterFirst = syncedSignals.length;
				expect(syncedCountAfterFirst).to.equal(3);
				stereoEffect.sync();
				expect(syncedSignals.length).to.equal(syncedCountAfterFirst);
				stereoEffect.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(repeatedBuffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(repeatedBuffer.getValueAtTime(0.05)).to.be.closeTo(4, 0.1);

			const modifiedBuffer = await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const stereoEffect = new LFOStereoEffectTest({
					frequency: 2,
				});
				stereoEffect.sync();
				stereoEffect.frequency.value = 5;
				stereoEffect.sync();
				expect(syncedSignals.length).to.equal(3);
				expect(stereoEffect.frequency.value).to.be.closeTo(5, 0.01);
				stereoEffect.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(modifiedBuffer.getValueAtTime(0)).to.be.closeTo(7, 0.1);
			expect(modifiedBuffer.getValueAtTime(0.05)).to.be.closeTo(9, 0.1);

			const reSyncedBuffer = await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const stereoEffect = new LFOStereoEffectTest({
					frequency: 2,
				});
				stereoEffect.sync();
				stereoEffect.unsync();
				expect(syncedSignals.length).to.equal(0);
				expect(stereoEffect.frequency.value).to.be.closeTo(2, 0.01);
				stereoEffect.frequency.value = 5;
				stereoEffect.sync();
				expect(syncedSignals.length).to.equal(3);
				stereoEffect.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
			}, 0.1);
			expect(reSyncedBuffer.getValueAtTime(0)).to.be.closeTo(5, 0.1);
			expect(reSyncedBuffer.getValueAtTime(0.05)).to.be.closeTo(10, 0.1);
		});

		it("treats unsync() before sync() and repeated unsync() calls as clean no-ops and cleans up on dispose", async () => {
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

					const stereoEffect = new LFOStereoEffectTest({
						frequency: 2,
						autostart: true,
					});
					expect(stereoEffect.getLfoState()).to.equal("started");

					stereoEffect.unsync();
					expect(stereoEffect.getLfoState()).to.equal("started");
					expect(stereoEffect.frequency.value).to.be.closeTo(2, 0.01);
					expect(syncedSignals.length).to.equal(0);
					expect(connectSpy.callCount).to.equal(0);

					stereoEffect.sync();
					stereoEffect.sync();
					expect(syncedSignals.length).to.equal(3);
					expect(connectSpy.callCount).to.equal(3);

					stereoEffect.unsync();
					stereoEffect.unsync();
					expect(syncedSignals.length).to.equal(0);
					expect(stereoEffect.frequency.value).to.be.closeTo(2, 0.01);
					expect(disconnectSpy.callCount).to.equal(3);

					stereoEffect.start();
					expect(stereoEffect.getLfoState()).to.equal("started");
					stereoEffect.unsync();
					expect(stereoEffect.getLfoState()).to.equal("started");

					stereoEffect.sync();
					stereoEffect.sync();
					expect(syncedSignals.length).to.equal(3);
					expect(connectSpy.callCount).to.equal(6);
					const connectedTargets = connectSpy
						.getCalls()
						.map((call) => (call.args as unknown[])[0]);

					stereoEffect.dispose();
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
		});
	});
});
