import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { connectFrom } from "../../../test/helper/Connect.js";
import { Offline } from "../../../test/helper/Offline.js";
import { OscillatorTests } from "../../../test/helper/OscillatorTests.js";
import { SourceTests } from "../../../test/helper/SourceTests.js";
import { FMOscillator } from "./FMOscillator.js";
import { FMConstructorOptions } from "./OscillatorInterface.js";

describe("FMOscillator", () => {
	// run the common tests
	BasicTests(FMOscillator);
	SourceTests(FMOscillator);
	OscillatorTests(FMOscillator);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const osc = new FMOscillator().toDestination();
				osc.start(0);
			},
			"fmOscillator.wav",
			0.01
		);
	});

	context("Frequency Modulation", () => {
		it("can pass in parameters in the constructor", () => {
			const fmOsc = new FMOscillator({
				harmonicity: 3,
				modulationType: "square3",
				type: "triangle2",
			});
			expect(fmOsc.type).to.equal("triangle2");
			expect(fmOsc.harmonicity.value).to.be.closeTo(3, 0.001);
			expect(fmOsc.modulationType).to.equal("square3");
			fmOsc.dispose();
		});

		it("can set the harmonicity", () => {
			const fmOsc = new FMOscillator();
			fmOsc.harmonicity.value = 0.2;
			expect(fmOsc.harmonicity.value).to.be.closeTo(0.2, 0.001);
			fmOsc.dispose();
		});

		it("can set the modulationIndex", () => {
			const fmOsc = new FMOscillator({
				modulationIndex: 3,
			});
			expect(fmOsc.modulationIndex.value).to.be.closeTo(3, 0.001);
			fmOsc.modulationIndex.value = 0.2;
			expect(fmOsc.modulationIndex.value).to.be.closeTo(0.2, 0.001);
			fmOsc.dispose();
		});

		it("can connect a signal to the harmonicity", () => {
			const fmOsc = new FMOscillator();
			connectFrom().connect(fmOsc.harmonicity);
			fmOsc.dispose();
		});

		it("can set the modulationType", () => {
			const fmOsc = new FMOscillator();
			fmOsc.modulationType = "triangle5";
			expect(fmOsc.modulationType).to.equal("triangle5");
			fmOsc.dispose();
		});

		it("can get/set the baseType", () => {
			const osc = new FMOscillator();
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
			osc.baseType = "square";
			expect(osc.type).to.equal("square");
			osc.dispose();
		});

		it("forwards custom partials in the constructor, preserves cache hits, and avoids caller aliasing", async () => {
			const inputPartials = [1, 0.25, 0.125];
			let fm1: FMOscillator | undefined;
			let fm2: FMOscillator | undefined;
			let fmEmpty: FMOscillator | undefined;
			try {
				fm1 = new FMOscillator({
					partials: inputPartials,
					type: "custom",
				});
				inputPartials[0] = 0;
				fm2 = new FMOscillator({
					partials: [1, 0.25, 0.125],
					type: "custom",
				});
				expect(fm1.type).to.equal("custom");
				expect(fm1.partialCount).to.equal(3);
				expect(fm1.partials).to.deep.equal([1, 0.25, 0.125]);
				expect(fm2.partialCount).to.equal(3);
				expect(fm2.partials).to.deep.equal([1, 0.25, 0.125]);

				const wave = await fm2.asArray(256);
				let wavePeak = 0;
				for (let i = 0; i < wave.length; i++) {
					wavePeak = Math.max(wavePeak, Math.abs(wave[i]));
				}
				expect(wavePeak).to.be.greaterThan(0.1);

				const fromCtor = await Offline(() => {
					new FMOscillator({
						frequency: 220,
						partials: [1, 0.25, 0.125],
						type: "custom",
					})
						.toDestination()
						.start(0);
				}, 0.05);
				const fromSetter = await Offline(() => {
					const ref = new FMOscillator({
						frequency: 220,
					}).toDestination();
					ref.partials = [1, 0.25, 0.125];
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

				fmEmpty = new FMOscillator({
					partials: [],
					type: "custom",
				});
				expect(fmEmpty.type).to.equal("custom");
				expect(fmEmpty.partialCount).to.equal(0);
				expect(fmEmpty.partials).to.deep.equal([]);
			} finally {
				fm1?.dispose();
				fm2?.dispose();
				fmEmpty?.dispose();
			}
		});

		it("forwards partialCount in the constructor", () => {
			const fm = new FMOscillator({
				partialCount: 4,
				type: "square",
			} as unknown as Partial<FMConstructorOptions>);
			try {
				expect(fm.type).to.equal("square4");
				expect(fm.partialCount).to.equal(4);
				expect(fm.partials.length).to.equal(4);
				expect(fm.partials[0]).to.be.closeTo(4 / Math.PI, 1e-6);
				expect(fm.partials[1]).to.equal(0);
				expect(fm.partials[2]).to.be.closeTo(4 / (3 * Math.PI), 1e-6);
				expect(fm.partials[3]).to.equal(0);
			} finally {
				fm.dispose();
			}
		});
	});
});
