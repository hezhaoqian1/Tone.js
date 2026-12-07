import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { atTime, Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { getContext } from "../../core/Global.js";
import { Frequency } from "../../core/type/Units.js";
import { Signal } from "../../signal/Signal.js";
import { Oscillator } from "../../source/oscillator/Oscillator.js";
import { OnePoleFilter } from "./OnePoleFilter.js";

describe("OnePoleFilter", () => {
	BasicTests(OnePoleFilter);

	it("matches a file when set to lowpass", () => {
		return CompareToFile(
			() => {
				const filter = new OnePoleFilter(
					300,
					"lowpass"
				).toDestination();
				const osc = new Oscillator().connect(filter);
				osc.type = "square";
				osc.start(0).stop(0.1);
			},
			"onePoleLowpass.wav",
			0.05
		);
	});

	it("matches a file when set to highpass", () => {
		return CompareToFile(
			() => {
				const filter = new OnePoleFilter(
					700,
					"highpass"
				).toDestination();
				const osc = new Oscillator().connect(filter);
				osc.type = "square";
				osc.start(0).stop(0.1);
			},
			"onePoleHighpass.wav",
			0.05
		);
	});

	context("Filtering", () => {
		it("can set the frequency more than once", () => {
			return Offline(() => {
				const filter = new OnePoleFilter(200);
				filter.frequency = 300;
				return atTime(0.1, () => {
					filter.frequency = 400;
				});
			}, 1);
		});

		it("can be constructed with an object", () => {
			const filter = new OnePoleFilter({
				frequency: 400,
				type: "lowpass",
			});
			expect(filter.frequency).to.be.closeTo(400, 0.1);
			expect(filter.type).to.equal("lowpass");
			filter.dispose();
		});

		it("can be constructed with args", () => {
			const filter = new OnePoleFilter(120, "highpass");
			expect(filter.frequency).to.be.closeTo(120, 0.1);
			expect(filter.type).to.equal("highpass");
			filter.dispose();
		});

		it("can be get and set through object", () => {
			const filter = new OnePoleFilter();
			filter.set({
				frequency: 200,
				type: "highpass",
			});
			expect(filter.get().type).to.equal("highpass");
			expect(filter.get().frequency).to.be.closeTo(200, 0.1);
			filter.dispose();
		});

		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const filter = new OnePoleFilter(5000).toDestination();
				input.connect(filter);
			});
		});

		it("disconnects the previous IIRFilterNode synchronously without scheduling setTimeout or parallel-summing spikes", async () => {
			const context = getContext();
			let filter: OnePoleFilter | undefined;
			try {
				const createIIRFilterSpy = sinon.spy(
					context,
					"createIIRFilter"
				);
				const setTimeoutSpy = sinon.spy(context, "setTimeout");
				filter = new OnePoleFilter(880, "lowpass");
				expect(createIIRFilterSpy.callCount).to.equal(1);

				const firstFilter = createIIRFilterSpy.returnValues[0];
				const firstDisconnectSpy = sinon.spy(firstFilter, "disconnect");
				const inputDisconnectSpy = sinon.spy(
					filter.input,
					"disconnect"
				);

				filter.frequency = 400;
				expect(createIIRFilterSpy.callCount).to.equal(2);
				expect(setTimeoutSpy.callCount).to.equal(0);
				expect(inputDisconnectSpy.calledWith(firstFilter)).to.equal(
					true
				);
				expect(firstDisconnectSpy.callCount).to.equal(1);

				const secondFilter = createIIRFilterSpy.returnValues[1];
				const secondDisconnectSpy = sinon.spy(
					secondFilter,
					"disconnect"
				);

				filter.type = "highpass";
				expect(createIIRFilterSpy.callCount).to.equal(3);
				expect(setTimeoutSpy.callCount).to.equal(0);
				expect(inputDisconnectSpy.calledWith(secondFilter)).to.equal(
					true
				);
				expect(secondDisconnectSpy.callCount).to.equal(1);

				const thirdFilter = createIIRFilterSpy.returnValues[2];
				const thirdDisconnectSpy = sinon.spy(thirdFilter, "disconnect");

				// immediate dispose after a frequency change disconnects all created filters
				filter.frequency = 200;
				expect(createIIRFilterSpy.callCount).to.equal(4);
				expect(setTimeoutSpy.callCount).to.equal(0);
				expect(inputDisconnectSpy.calledWith(thirdFilter)).to.equal(
					true
				);
				expect(thirdDisconnectSpy.callCount).to.equal(1);

				const fourthFilter = createIIRFilterSpy.returnValues[3];
				const fourthDisconnectSpy = sinon.spy(
					fourthFilter,
					"disconnect"
				);

				filter.dispose();
				expect(fourthDisconnectSpy.callCount).to.equal(1);
				expect(setTimeoutSpy.callCount).to.equal(0);
			} finally {
				try {
					if (filter && !filter.disposed) {
						filter.dispose();
					}
				} finally {
					sinon.restore();
				}
			}

			const buffer = await Offline(() => {
				const filterNode = new OnePoleFilter(5000).toDestination();
				new Signal(1).connect(filterNode);
				return [
					atTime(0.02, () => {
						filterNode.frequency = 4000;
						filterNode.frequency = 3000;
						filterNode.frequency = 2000;
					}),
					atTime(0.098, () => {
						filterNode.frequency = 3500;
						filterNode.frequency = 2500;
						filterNode.frequency = 1500;
					}),
				];
			}, 0.1);
			expect(buffer.max()).to.be.at.most(1.05);
			expect(buffer.getValueAtTime(0.08)).to.be.closeTo(1, 0.05);
		});

		it("ignores redundant frequency/type updates and setters after dispose", () => {
			const filter = new OnePoleFilter(880, "lowpass");
			try {
				const createIIRFilterSpy = sinon.spy(
					filter.context,
					"createIIRFilter"
				);
				filter.frequency = 880;
				filter.frequency = "A5";
				filter.type = "lowpass";
				expect(createIIRFilterSpy.callCount).to.equal(0);
				expect(filter.frequency).to.equal("A5");

				filter.dispose();
				filter.frequency = 440;
				filter.frequency = 0;
				filter.type = "highpass";
				expect(createIIRFilterSpy.callCount).to.equal(0);
				expect(filter.frequency).to.equal("A5");
				expect(filter.type).to.equal("lowpass");
			} finally {
				try {
					if (!filter.disposed) {
						filter.dispose();
					}
				} finally {
					sinon.restore();
				}
			}
		});

		it("rejects non-positive or non-finite frequencies without mutating state", () => {
			const invalidFrequencies: Frequency[] = [
				0,
				-100,
				NaN,
				Infinity,
				-Infinity,
				"0hz",
				"0s",
				1e308,
				Number.MIN_VALUE,
			];
			const context = getContext();
			let filter: OnePoleFilter | undefined;
			try {
				const createGainSpy = sinon.spy(context, "createGain");
				const createIIRFilterSpy = sinon.spy(
					context,
					"createIIRFilter"
				);
				for (const bad of invalidFrequencies) {
					expect(() => new OnePoleFilter(bad)).to.throw(RangeError);
					expect(
						() => new OnePoleFilter({ frequency: bad })
					).to.throw(RangeError);
				}
				expect(createGainSpy.callCount).to.equal(0);
				expect(createIIRFilterSpy.callCount).to.equal(0);

				const validFilter = new OnePoleFilter(600, "lowpass");
				filter = validFilter;
				expect(createIIRFilterSpy.callCount).to.equal(1);
				for (const bad of invalidFrequencies) {
					expect(() => {
						validFilter.frequency = bad;
					}).to.throw(RangeError);
					expect(validFilter.frequency).to.equal(600);
				}
				expect(createIIRFilterSpy.callCount).to.equal(1);

				createIIRFilterSpy.restore();
				sinon
					.stub(context, "createIIRFilter")
					.throws(new Error("IIR failure"));
				expect(() => {
					validFilter.frequency = 1200;
				}).to.throw("IIR failure");
				expect(validFilter.frequency).to.equal(600);
				expect(() => {
					validFilter.type = "highpass";
				}).to.throw("IIR failure");
				expect(validFilter.type).to.equal("lowpass");
			} finally {
				try {
					if (filter && !filter.disposed) {
						filter.dispose();
					}
				} finally {
					sinon.restore();
				}
			}
		});
	});

	context("Response Curve", () => {
		it("can get the response curve", () => {
			const filter = new OnePoleFilter();
			const response = filter.getFrequencyResponse(128);
			expect(response.length).to.equal(128);
			response.forEach((v) => expect(v).to.be.within(0, 1));
			filter.dispose();
		});

		it("reaches 20Hz and 20kHz endpoints in getFrequencyResponse", () => {
			const filter = new OnePoleFilter(5000, "lowpass");
			try {
				const t = 1 / (2 * Math.PI * 5000);
				const a0 = 1 / (t * filter.context.sampleRate);
				const b1 = a0 - 1;
				const refFilter = filter.context.createIIRFilter(
					[a0, 0],
					[1, b1]
				);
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
					expect(curve[0]).to.be.closeTo(expectedMag[0], 1e-5);
					expect(curve[len - 1]).to.be.closeTo(expectedMag[1], 1e-5);
				}
			} finally {
				filter.dispose();
			}
		});

		it("handles len = 1 and len = 0 safely in getFrequencyResponse", () => {
			const filter = new OnePoleFilter(5000, "lowpass");
			try {
				const curve2 = filter.getFrequencyResponse(2);
				const single = filter.getFrequencyResponse(1);
				expect(single).to.be.instanceOf(Float32Array);
				expect(single.length).to.equal(1);
				expect(Number.isFinite(single[0])).to.be.true;
				expect(single[0]).to.be.closeTo(curve2[0], 1e-5);

				const empty = filter.getFrequencyResponse(0);
				expect(empty).to.be.instanceOf(Float32Array);
				expect(empty.length).to.equal(0);
			} finally {
				filter.dispose();
			}
		});
	});
});
