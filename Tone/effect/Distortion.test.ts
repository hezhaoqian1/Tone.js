import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { getContext } from "../core/Global.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { Distortion } from "./Distortion.js";

describe("Distortion", () => {
	BasicTests(Distortion);
	EffectTests(Distortion);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const dist = new Distortion(0.8).toDestination();
				const osc = new Oscillator().connect(dist);
				osc.type = "square";
				osc.start(0).stop(0.4);
			},
			"distortion.wav",
			0.02
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const dist = new Distortion({
				distortion: 0.2,
			});
			expect(dist.distortion).to.be.closeTo(0.2, 0.01);
			dist.dispose();
		});

		it("can get/set the options", () => {
			const dist = new Distortion();
			dist.set({
				oversample: "4x",
			});
			expect(dist.get().oversample).to.equal("4x");
			dist.dispose();
		});

		it("rejects negative, non-finite, or overflowing distortion in constructor without leaking nodes", () => {
			const invalidValues = [
				-0.05,
				-Math.PI / 100,
				NaN,
				Infinity,
				-Infinity,
				1e305,
				1e308,
			];
			const context = getContext();
			const createGainSpy = sinon.spy(context, "createGain");
			const createWaveShaperSpy = sinon.spy(context, "createWaveShaper");
			try {
				for (const bad of invalidValues) {
					expect(() => new Distortion(bad)).to.throw(RangeError);
					expect(() => new Distortion({ distortion: bad })).to.throw(
						RangeError
					);
				}
				expect(createGainSpy.callCount).to.equal(0);
				expect(createWaveShaperSpy.callCount).to.equal(0);
			} finally {
				createGainSpy.restore();
				createWaveShaperSpy.restore();
			}

			for (const valid of [0, 0.4, 5]) {
				const dist = new Distortion(valid);
				try {
					expect(dist.distortion).to.equal(valid);
					const curve = (
						dist as unknown as {
							_shaper: { curve: Float32Array | null };
						}
					)._shaper.curve;
					expect(curve).to.be.instanceOf(Float32Array);
					if (curve) {
						expect(curve.length).to.be.greaterThan(0);
						for (let i = 0; i < curve.length; i++) {
							expect(Number.isFinite(curve[i])).to.equal(true);
						}
					}
				} finally {
					dist.dispose();
				}
			}
		});

		it("rejects invalid distortion assignments atomically and keeps offline audio finite", async () => {
			const buffer = await Offline(() => {
				const dist = new Distortion(0.4).toDestination();
				const shaper = (
					dist as unknown as {
						_shaper: { curve: Float32Array | null };
					}
				)._shaper;
				expect(shaper.curve).to.be.instanceOf(Float32Array);
				const initialCurve = shaper.curve
					? Array.from(shaper.curve)
					: [];

				for (const bad of [
					-0.05,
					-Math.PI / 100,
					NaN,
					Infinity,
					-Infinity,
					1e305,
					1e308,
				]) {
					expect(() => {
						dist.distortion = bad;
					}).to.throw(RangeError);
					expect(dist.distortion).to.equal(0.4);
					expect(shaper.curve).to.be.instanceOf(Float32Array);
					if (shaper.curve) {
						expect(Array.from(shaper.curve)).to.deep.equal(
							initialCurve
						);
					}
				}

				const osc = new Oscillator(440, "sawtooth").connect(dist);
				osc.start(0).stop(0.1);
			}, 0.1);

			expect(buffer.isSilent()).to.equal(false);
			buffer.forEach((sample) => {
				expect(Number.isFinite(sample)).to.equal(true);
			});
		});
	});
});
