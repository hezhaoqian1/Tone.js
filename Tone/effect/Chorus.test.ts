import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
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
	});
});
