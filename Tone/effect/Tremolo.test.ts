import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { Oscillator } from "../source/index.js";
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
	});
});
