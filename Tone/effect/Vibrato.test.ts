import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { Context } from "../core/context/Context.js";
import { Signal } from "../signal/Signal.js";
import { LFO } from "../source/oscillator/LFO.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { Vibrato } from "./Vibrato.js";

describe("Vibrato", () => {
	BasicTests(Vibrato);
	EffectTests(Vibrato);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const vibrato = new Vibrato(4, 1).toDestination();
				const osc = new Oscillator().connect(vibrato).start();
			},
			"vibrato.wav",
			0.02
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const vibrato = new Vibrato({
				maxDelay: 0.02,
				depth: 0.25,
				type: "sawtooth",
			});
			expect(vibrato.depth.value).to.be.closeTo(0.25, 0.001);
			expect(vibrato.type).to.equal("sawtooth");
			vibrato.dispose();
		});

		it("can get/set the options", () => {
			const vibrato = new Vibrato();
			vibrato.set({
				frequency: 2.4,
				type: "triangle",
			});
			expect(vibrato.get().frequency).to.be.closeTo(2.4, 0.01);
			expect(vibrato.get().type).to.equal("triangle");
			vibrato.dispose();
		});

		it("can set the frequency and depth", () => {
			const vibrato = new Vibrato();
			vibrato.depth.value = 0.4;
			vibrato.frequency.value = 0.4;
			expect(vibrato.depth.value).to.be.closeTo(0.4, 0.01);
			expect(vibrato.frequency.value).to.be.closeTo(0.4, 0.01);
			vibrato.dispose();
		});

		it("initializes depth, LFO units, and immediate start without clicking at lookAhead", async () => {
			const stepBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const vibrato = new Vibrato({
					frequency: 5,
					depth: 0,
					maxDelay: 0.02,
					wet: 1,
				}).toDestination();
				const sig = new Signal(0).connect(vibrato);
				sig.setValueAtTime(1, 0.02);
			}, 0.15);
			expect(stepBuffer.getValueAtTime(0.035)).to.be.closeTo(1, 0.05);

			const sineBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const vibrato = new Vibrato({
					frequency: 5,
					depth: 0,
					maxDelay: 0.02,
					wet: 1,
				}).toDestination();
				new Oscillator(440, "sine").connect(vibrato).start(0);
			}, 0.15);
			const samples = sineBuffer.toArray()[0];
			const startIdx = Math.floor(0.095 * sineBuffer.sampleRate);
			const endIdx = Math.floor(0.105 * sineBuffer.sampleRate);
			let maxStep = 0;
			for (let i = startIdx; i < endIdx; i++) {
				maxStep = Math.max(
					maxStep,
					Math.abs(samples[i] - samples[i - 1])
				);
			}
			expect(maxStep).to.be.lessThan(0.1);

			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			let vibrato: Vibrato | undefined;
			try {
				const minSpy = sinon.spy(LFO.prototype, "min", ["set"]);
				const maxSpy = sinon.spy(LFO.prototype, "max", ["set"]);
				vibrato = new Vibrato({
					context: ctx,
					frequency: 5,
					depth: 0.25,
					maxDelay: 0.02,
				});
				expect(minSpy.set.callCount).to.equal(0);
				expect(maxSpy.set.callCount).to.equal(0);
				expect(
					vibrato.depth.getValueAtTime(vibrato.immediate())
				).to.be.closeTo(0.25, 0.001);
			} finally {
				sinon.restore();
				vibrato?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});
	});
});
