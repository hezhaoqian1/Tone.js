import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { Offline } from "../../../test/helper/Offline.js";
import { OscillatorTests } from "../../../test/helper/OscillatorTests.js";
import { SourceTests } from "../../../test/helper/SourceTests.js";
import { AMOscillator } from "./AMOscillator.js";
import { AMConstructorOptions } from "./OscillatorInterface.js";

describe("AMOscillator", () => {
	// run the common tests
	BasicTests(AMOscillator);
	SourceTests(AMOscillator);
	OscillatorTests(AMOscillator);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const osc = new AMOscillator().toDestination();
				osc.start(0.1).stop(0.4);
			},
			"amOscillator.wav",
			0.03
		);
	});

	context("Amplitude Modulation", () => {
		it("can pass in parameters in the constructor", () => {
			const amOsc = new AMOscillator({
				harmonicity: 3,
				modulationType: "square3",
				type: "triangle2",
			});
			expect(amOsc.type).to.equal("triangle2");
			expect(amOsc.harmonicity.value).to.be.closeTo(3, 0.001);
			expect(amOsc.modulationType).to.equal("square3");
			amOsc.dispose();
		});

		it("can set the harmonicity", () => {
			const amOsc = new AMOscillator();
			amOsc.harmonicity.value = 0.2;
			expect(amOsc.harmonicity.value).to.be.closeTo(0.2, 0.001);
			amOsc.dispose();
		});

		it("can set the modulationType", () => {
			const amOsc = new AMOscillator();
			amOsc.modulationType = "triangle5";
			expect(amOsc.modulationType).to.equal("triangle5");
			amOsc.dispose();
		});

		it("can get/set the baseType", () => {
			const osc = new AMOscillator();
			osc.type = "sine5";
			expect(osc.baseType).to.equal("sine");
			osc.baseType = "triangle";
			expect(osc.type).to.equal("triangle5");
			expect(osc.partialCount).to.equal(5);
			osc.partialCount = 2;
			expect(osc.type).to.equal("triangle2");
			osc.baseType = "custom";
			expect(osc.type).to.equal("custom");
			osc.partials = [1, 2, 3];
			expect(osc.baseType).to.equal("custom");
			expect(osc.partials).to.deep.equal([1, 2, 3]);
			osc.baseType = "square";
			expect(osc.type).to.equal("square");
			osc.dispose();
		});

		it("forwards custom partials in the constructor, preserves cache hits, and avoids caller aliasing", async () => {
			const inputPartials = [1, 0.5, 0.125];
			let am1: AMOscillator | undefined;
			let am2: AMOscillator | undefined;
			let amEmpty: AMOscillator | undefined;
			try {
				am1 = new AMOscillator({
					partials: inputPartials,
					type: "custom",
				});
				inputPartials[0] = 0;
				am2 = new AMOscillator({
					partials: [1, 0.5, 0.125],
					type: "custom",
				});
				expect(am1.type).to.equal("custom");
				expect(am1.partialCount).to.equal(3);
				expect(am1.partials).to.deep.equal([1, 0.5, 0.125]);
				expect(am2.partialCount).to.equal(3);
				expect(am2.partials).to.deep.equal([1, 0.5, 0.125]);

				const wave = await am2.asArray(256);
				let wavePeak = 0;
				for (let i = 0; i < wave.length; i++) {
					wavePeak = Math.max(wavePeak, Math.abs(wave[i]));
				}
				expect(wavePeak).to.be.greaterThan(0.1);

				const fromCtor = await Offline(() => {
					new AMOscillator({
						frequency: 220,
						partials: [1, 0.5, 0.125],
						type: "custom",
					})
						.toDestination()
						.start(0);
				}, 0.05);
				const fromSetter = await Offline(() => {
					const ref = new AMOscillator({
						frequency: 220,
					}).toDestination();
					ref.partials = [1, 0.5, 0.125];
					ref.start(0);
				}, 0.05);
				const ctorSamples = fromCtor.toArray()[0];
				const setterSamples = fromSetter.toArray()[0];
				let offlinePeak = 0;
				let maxDiff = 0;
				for (let i = 0; i < ctorSamples.length; i++) {
					offlinePeak = Math.max(
						offlinePeak,
						Math.abs(ctorSamples[i])
					);
					maxDiff = Math.max(
						maxDiff,
						Math.abs(ctorSamples[i] - setterSamples[i])
					);
				}
				expect(offlinePeak).to.be.greaterThan(0.1);
				expect(maxDiff).to.be.lessThan(1e-6);

				amEmpty = new AMOscillator({
					partials: [],
					type: "custom",
				});
				expect(amEmpty.type).to.equal("custom");
				expect(amEmpty.partialCount).to.equal(0);
				expect(amEmpty.partials).to.deep.equal([]);
			} finally {
				am1?.dispose();
				am2?.dispose();
				amEmpty?.dispose();
			}
		});

		it("forwards partialCount in the constructor", () => {
			const am = new AMOscillator({
				partialCount: 3,
				type: "sine",
			} as unknown as Partial<AMConstructorOptions>);
			try {
				expect(am.type).to.equal("sine3");
				expect(am.partialCount).to.equal(3);
				expect(am.partials).to.deep.equal([1, 1, 1]);
			} finally {
				am.dispose();
			}
		});
	});
});
