import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { getContext } from "../core/Global.js";
import { Synth } from "../instrument/index.js";
import { WaveShaper } from "../signal/WaveShaper.js";
import { Chebyshev } from "./Chebyshev.js";

describe("Chebyshev", () => {
	BasicTests(Chebyshev);
	EffectTests(Chebyshev, 51);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const cheby = new Chebyshev(100).toDestination();
				const synth = new Synth().connect(cheby);
				synth.triggerAttackRelease("C2", 0.2);
			},
			"chebyshev.wav",
			0.01
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const cheby = new Chebyshev({
				order: 2,
			});
			expect(cheby.order).to.equal(2);
			cheby.dispose();
		});

		it("can get/set the options", () => {
			const cheby = new Chebyshev();
			cheby.set({
				order: 40,
			});
			expect(cheby.get().order).to.equal(40);
			cheby.dispose();
		});

		it("throws an error if order is not an integer", () => {
			const cheby = new Chebyshev();
			expect(() => {
				cheby.order = 0.2;
			}).to.throw(Error);
			cheby.dispose();
		});

		it("rejects invalid orders in constructor without allocating audio nodes", () => {
			const invalidOrders = [-1, 0, 1.5, NaN, Infinity, -Infinity];
			const context = getContext();
			const createGainSpy = sinon.spy(context, "createGain");
			const createWaveShaperSpy = sinon.spy(context, "createWaveShaper");
			try {
				for (const bad of invalidOrders) {
					expect(() => new Chebyshev(bad)).to.throw(RangeError);
					expect(() => new Chebyshev({ order: bad })).to.throw(
						RangeError
					);
				}
				expect(createGainSpy.callCount).to.equal(0);
				expect(createWaveShaperSpy.callCount).to.equal(0);
			} finally {
				sinon.restore();
			}
		});

		it("rejects invalid orders in setter without mutating order or curve", () => {
			const invalidOrders = [-1, 0, 1.5, NaN, Infinity, -Infinity];
			const cheby = new Chebyshev(5);
			try {
				const shaper = (cheby as unknown as { _shaper: WaveShaper })
					._shaper;
				const initialCurve = shaper.curve;
				expect(initialCurve).to.be.instanceof(Float32Array);
				const initialSnapshot = Array.from(
					initialCurve as Float32Array
				);
				const setMapSpy = sinon.spy(shaper, "setMap");

				for (const bad of invalidOrders) {
					expect(() => {
						cheby.order = bad;
					}).to.throw(RangeError);
					expect(cheby.order).to.equal(5);
					expect(shaper.curve).to.be.instanceof(Float32Array);
					expect(
						Array.from(shaper.curve as Float32Array)
					).to.deep.equal(initialSnapshot);
				}
				expect(setMapSpy.callCount).to.equal(0);

				setMapSpy.restore();
				sinon
					.stub(shaper, "setMap")
					.throws(new Error("shaper failure"));
				expect(() => {
					cheby.order = 7;
				}).to.throw("shaper failure");
				expect(cheby.order).to.equal(5);
			} finally {
				sinon.restore();
				cheby.dispose();
			}
		});

		it("computes large orders iteratively without stack overflow", () => {
			const largeOrder = 20000;
			const cheby = new Chebyshev(largeOrder);
			try {
				expect(cheby.order).to.equal(largeOrder);
				const shaper = (cheby as unknown as { _shaper: WaveShaper })
					._shaper;
				const curve = shaper.curve;
				expect(curve).to.be.instanceof(Float32Array);
				const values = curve as Float32Array;
				expect(values.length).to.equal(1024);
				for (let i = 0; i < values.length; i++) {
					expect(Number.isFinite(values[i])).to.equal(true);
				}
				expect(values[0]).to.equal(largeOrder);
				expect(values[values.length - 1]).to.equal(largeOrder);
			} finally {
				cheby.dispose();
			}
		});
	});
});
