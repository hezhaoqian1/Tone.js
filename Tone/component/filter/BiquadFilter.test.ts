import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { Oscillator } from "../../source/oscillator/Oscillator.js";
import { BiquadFilter } from "./BiquadFilter.js";

describe("BiquadFilter", () => {
	BasicTests(BiquadFilter);

	context("BiquadFiltering", () => {
		it("can be constructed with a arguments", () => {
			const filter = new BiquadFilter(200, "highpass");
			expect(filter.frequency.value).to.be.closeTo(200, 0.001);
			expect(filter.type).to.equal("highpass");
			filter.dispose();
		});

		it("can be constructed with an object", () => {
			const filter = new BiquadFilter({
				frequency: 340,
				type: "bandpass",
			});
			expect(filter.frequency.value).to.be.closeTo(340, 0.001);
			expect(filter.type).to.equal("bandpass");
			filter.dispose();
		});

		it("can set/get values as an Object", () => {
			const filter = new BiquadFilter();
			const values = {
				Q: 2,
				frequency: 440,
				gain: -6,
				type: "lowshelf" as const,
			};
			filter.set(values);
			expect(filter.get()).to.include.keys([
				"type",
				"frequency",
				"Q",
				"gain",
			]);
			expect(filter.type).to.equal(values.type);
			expect(filter.frequency.value).to.equal(values.frequency);
			expect(filter.Q.value).to.equal(values.Q);
			expect(filter.gain.value).to.be.closeTo(values.gain, 0.04);
			filter.dispose();
		});

		it("can get the frequency response curve", () => {
			const filter = new BiquadFilter();
			const curve = filter.getFrequencyResponse(32);
			expect(curve.length).to.equal(32);
			expect(curve[0]).be.closeTo(1, 0.01);
			expect(curve[5]).be.closeTo(0.5, 0.1);
			expect(curve[15]).be.closeTo(0, 0.01);
			expect(curve[31]).be.closeTo(0, 0.01);
			filter.dispose();
		});

		it("reaches 20Hz and 20kHz endpoints in getFrequencyResponse", () => {
			const filter = new BiquadFilter({
				frequency: 20000,
				type: "notch",
				Q: 10,
			});
			try {
				const refFilter = filter.context.createBiquadFilter();
				refFilter.type = "notch";
				refFilter.Q.value = 10;
				refFilter.frequency.value = 20000;
				const expectedMag = new Float32Array(2);
				const expectedPhase = new Float32Array(2);
				refFilter.getFrequencyResponse(
					new Float32Array([20, 20000]),
					expectedMag,
					expectedPhase
				);
				for (const len of [2, 16, 128]) {
					const curve = filter.getFrequencyResponse(len);
					expect(curve.length).to.equal(len);
					expect(curve[0]).to.be.closeTo(expectedMag[0], 1e-4);
					expect(curve[0]).to.be.closeTo(1, 1e-3);
					expect(curve[len - 1]).to.be.closeTo(expectedMag[1], 1e-4);
					expect(curve[len - 1]).to.be.closeTo(0, 1e-4);
				}
			} finally {
				filter.dispose();
			}
		});

		it("handles len = 1 and len = 0 safely in getFrequencyResponse", () => {
			const filter = new BiquadFilter({
				frequency: 20000,
				type: "notch",
				Q: 10,
			});
			try {
				const single = filter.getFrequencyResponse(1);
				expect(single).to.be.instanceOf(Float32Array);
				expect(single.length).to.equal(1);
				expect(Number.isFinite(single[0])).to.be.true;
				expect(single[0]).to.be.closeTo(1, 1e-3);

				const empty = filter.getFrequencyResponse(0);
				expect(empty).to.be.instanceOf(Float32Array);
				expect(empty.length).to.equal(0);
			} finally {
				filter.dispose();
			}
		});

		it("reflects detune in getFrequencyResponse", () => {
			const detuned = new BiquadFilter({
				frequency: 500,
				detune: 1200,
				type: "lowpass",
				Q: 1,
			});
			const octaveUp = new BiquadFilter({
				frequency: 1000,
				detune: 0,
				type: "lowpass",
				Q: 1,
			});
			const base = new BiquadFilter({
				frequency: 500,
				detune: 0,
				type: "lowpass",
				Q: 1,
			});
			try {
				const detunedCurve = detuned.getFrequencyResponse(64);
				const octaveUpCurve = octaveUp.getFrequencyResponse(64);
				const baseCurve = base.getFrequencyResponse(64);
				for (let i = 0; i < detunedCurve.length; i++) {
					expect(detunedCurve[i]).to.be.closeTo(
						octaveUpCurve[i],
						1e-4
					);
				}
				let maxDiffFromBase = 0;
				for (let i = 0; i < detunedCurve.length; i++) {
					maxDiffFromBase = Math.max(
						maxDiffFromBase,
						Math.abs(detunedCurve[i] - baseCurve[i])
					);
				}
				expect(maxDiffFromBase).to.be.greaterThan(0.2);
			} finally {
				detuned.dispose();
				octaveUp.dispose();
				base.dispose();
			}
		});

		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const filter = new BiquadFilter().toDestination();
				input.connect(filter);
			});
		});

		it("can set the basic filter types", () => {
			const filter = new BiquadFilter();
			const types: BiquadFilterType[] = [
				"lowpass",
				"highpass",
				"bandpass",
				"lowshelf",
				"highshelf",
				"notch",
				"allpass",
				"peaking",
			];
			for (const type of types) {
				filter.type = type;
				expect(filter.type).to.equal(type);
			}
			expect(() => {
				// @ts-ignore
				filter.type = "nontype";
			}).to.throw(Error);
			filter.dispose();
		});

		it("attenuates the incoming signal", async () => {
			const buffer = await Offline(() => {
				const filter = new BiquadFilter(700, "lowpass").toDestination();
				filter.Q.value = 0;
				const osc = new Oscillator(880).connect(filter);
				osc.start(0);
			}, 0.2);
			expect(buffer.getRmsAtTime(0.05)).to.be.within(0.37, 0.53);
			expect(buffer.getRmsAtTime(0.1)).to.be.within(0.37, 0.53);
		});
	});
});
