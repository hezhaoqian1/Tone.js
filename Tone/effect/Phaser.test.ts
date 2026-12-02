import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { ToneAudioBuffer } from "../core/index.js";
import { Player } from "../source/buffer/Player.js";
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
	});
});
