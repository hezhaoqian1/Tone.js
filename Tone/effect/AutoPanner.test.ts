import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { Signal } from "../signal/Signal.js";
import { LFO } from "../source/oscillator/LFO.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { AutoPanner } from "./AutoPanner.js";

describe("AutoPanner", () => {
	BasicTests(AutoPanner);
	EffectTests(AutoPanner);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const autoFilter = new AutoPanner({
					type: "sine",
					frequency: 3,
				}).toDestination();
				new Oscillator().connect(autoFilter).start();
				autoFilter.start(0.2);
			},
			"autoPanner.wav",
			0.01
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const autoPanner = new AutoPanner({
				type: "sawtooth",
				depth: 0.2,
			});
			expect(autoPanner.depth.value).to.be.closeTo(0.2, 0.01);
			expect(autoPanner.type).to.equal("sawtooth");
			autoPanner.dispose();
		});

		it("can be started and stopped", () => {
			const autoPanner = new AutoPanner();
			autoPanner.start().stop("+0.2");
			autoPanner.dispose();
		});

		it("can get/set the options", () => {
			const autoPanner = new AutoPanner();
			autoPanner.set({
				frequency: 2.4,
				type: "triangle",
			});
			expect(autoPanner.get().frequency).to.be.closeTo(2.4, 0.01);
			expect(autoPanner.get().type).to.equal("triangle");
			autoPanner.dispose();
		});

		it("can set the frequency and depth", () => {
			const autoPanner = new AutoPanner();
			autoPanner.depth.value = 0.4;
			autoPanner.frequency.value = 0.4;
			expect(autoPanner.depth.value).to.be.closeTo(0.4, 0.01);
			expect(autoPanner.frequency.value).to.be.closeTo(0.4, 0.01);
			autoPanner.dispose();
		});

		it("can sync the frequency to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const panner = new AutoPanner(2);
				panner.sync();
				panner.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
				// transport.start(0)
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(4, 0.1);
		});

		it("can unsync the frequency to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const panner = new AutoPanner(2);
				panner.sync();
				panner.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
				panner.unsync();
				// transport.start(0)
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(2, 0.1);
		});

		it("initializes LFO pan range and type immediately without a lookAhead step click", async () => {
			const buffer = await Offline(
				(context) => {
					context.lookAhead = 0.1;
					context.now = () => context.currentTime + context.lookAhead;
					const autoPanner = new AutoPanner().toDestination();
					new Signal(1).connect(autoPanner);
				},
				0.15,
				2
			);

			const [left, right] = buffer.toArray();
			const expected = Math.SQRT1_2;
			expect(left[0]).to.be.closeTo(expected, 0.01);
			expect(right[0]).to.be.closeTo(expected, 0.01);

			const checkStart = Math.floor(0.01 * buffer.sampleRate);
			const checkEnd = Math.floor(0.09 * buffer.sampleRate);
			for (let i = checkStart; i < checkEnd; i++) {
				expect(left[i]).to.be.closeTo(expected, 0.01);
				expect(right[i]).to.be.closeTo(expected, 0.01);
			}

			const stepStart = Math.floor(0.095 * buffer.sampleRate);
			const stepEnd = Math.floor(0.105 * buffer.sampleRate);
			let maxStepL = 0;
			let maxStepR = 0;
			for (let i = stepStart; i < stepEnd; i++) {
				maxStepL = Math.max(maxStepL, Math.abs(left[i] - left[i - 1]));
				maxStepR = Math.max(
					maxStepR,
					Math.abs(right[i] - right[i - 1])
				);
			}
			expect(maxStepL).to.be.lessThan(0.01);
			expect(maxStepR).to.be.lessThan(0.01);

			let autoPanner: AutoPanner | undefined;
			try {
				const minSpy = sinon.spy(LFO.prototype, "min", ["set"]);
				const maxSpy = sinon.spy(LFO.prototype, "max", ["set"]);
				const typeSpy = sinon.spy(LFO.prototype, "type", ["set"]);
				autoPanner = new AutoPanner({
					frequency: 3,
					type: "square",
				});
				expect(minSpy.set.callCount).to.equal(0);
				expect(maxSpy.set.callCount).to.equal(0);
				expect(typeSpy.set.callCount).to.equal(0);
				expect(autoPanner.type).to.equal("square");
			} finally {
				sinon.restore();
				autoPanner?.dispose();
			}
		});
	});
});
