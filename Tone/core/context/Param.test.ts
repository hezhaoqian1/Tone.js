import { expect } from "chai";

import { BasicTests, testAudioContext } from "../../../test/helper/Basic.js";
import { Plot } from "../../../test/helper/compare/index.js";
import { atTime, Offline } from "../../../test/helper/Offline.js";
import { Signal } from "../../signal/Signal.js";
import { getContext } from "../Global.js";
import { dbToGain } from "../type/Conversions.js";
import { UnitName } from "../type/Units.js";
import { Gain } from "./Gain.js";
import { Param } from "./Param.js";
import { connect } from "./ToneAudioNode.js";

const audioContext = getContext();

describe("Param", () => {
	BasicTests(Param, {
		context: testAudioContext,
		param: testAudioContext.createOscillator().frequency,
	});

	context("constructor", () => {
		it("can be created and disposed", async () => {
			await Offline((context) => {
				const param = new Param<"time">({
					context,
					param: context.createConstantSource().offset,
					units: "time",
				});
				expect(param.getValueAtTime(0)).to.equal(1);
				param.dispose();
			});
		});

		it("can pass in a value", async () => {
			await Offline((context) => {
				const param = new Param({
					context,
					param: context.createConstantSource().offset,
					value: 1.1,
				});
				expect(param.getValueAtTime(0)).to.equal(1.1);
				param.dispose();
			});
		});

		it("requires a param in the constructor", () => {
			expect(() => {
				const param = new Param({
					value: 1.1,
				});
			}).throws(Error);
		});
	});

	context("Scheduling Curves", () => {
		const sampleRate = 11025;
		function matchesOutputCurve(param, outBuffer): void {
			outBuffer.toArray()[0].forEach((sample, index) => {
				try {
					expect(
						param.getValueAtTime(index / sampleRate)
					).to.be.closeTo(sample, 0.1);
				} catch (e) {
					throw e;
				}
			});
		}

		it("correctly handles setTargetAtTime followed by a ramp", async () => {
			let param;
			// this fails on FF
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					param = new Param({
						context,
						param: source.offset,
					});
					param.setTargetAtTime(2, 0.5, 0.1);
					expect(param.getValueAtTime(0.6)).to.be.closeTo(1.6, 0.1);
					param.linearRampToValueAtTime(0.5, 0.7);
					expect(param.getValueAtTime(0.6)).to.be.closeTo(0.75, 0.1);
				},
				1.5,
				1,
				sampleRate
			);
			document.body.appendChild(await Plot.signal(testBuffer));
			matchesOutputCurve(param, testBuffer);
		});

		it("schedules a value curve", async () => {
			let param;
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					param = new Param({
						context,
						param: source.offset,
						units: "number",
						value: 0,
					});
					param.setValueCurveAtTime(
						[0, 0.5, 0, 1, 1.5],
						0.1,
						0.8,
						0.5
					);
					expect(param.getValueAtTime(0.91)).to.be.closeTo(
						0.75,
						0.01
					);
				},
				1,
				1,
				sampleRate
			);
			matchesOutputCurve(param, testBuffer);
		});

		it("a mixture of scheduling curves", async () => {
			let param;
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					param = new Param({
						context,
						param: source.offset,
						value: 0.1,
					});
					param.setValueAtTime(0, 0);
					param.setValueAtTime(1, 0.1);
					param.linearRampToValueAtTime(3, 0.2);
					param.exponentialRampToValueAtTime(0.01, 0.3);
					param.setTargetAtTime(-1, 0.35, 0.2);
					param.cancelAndHoldAtTime(0.6);
					param.rampTo(1.1, 0.2, 0.7);
					param.exponentialRampTo(0, 0.1, 0.85);
					param.setValueAtTime(0, 1);
					param.linearRampTo(1, 0.2, 1);
					param.targetRampTo(0, 0.1, 1.1);
					param.setValueAtTime(4, 1.2);
					param.cancelScheduledValues(1.2);
					param.linearRampToValueAtTime(1, 1.3);
				},
				1.5,
				1,
				sampleRate
			);
			matchesOutputCurve(param, testBuffer);
		});

		it.skip("can cancel and hold", async () => {
			let param;
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					param = new Param({
						context,
						param: source.offset,
						value: 0.1,
					});
					param.setValueAtTime(0, 0);
					param.setValueAtTime(1, 0.2);
					param.cancelAndHoldAtTime(0.1);
					param.linearRampToValueAtTime(1, 0.3);
					param.cancelAndHoldAtTime(0.2);
					expect(param.getValueAtTime(0.2)).to.be.closeTo(0.5, 0.001);
					param.exponentialRampToValueAtTime(0, 0.4);
					param.cancelAndHoldAtTime(0.25);
					expect(param.getValueAtTime(0.25)).to.be.closeTo(
						0.033,
						0.001
					);
					param.setTargetAtTime(1, 0.3, 0.1);
					param.cancelAndHoldAtTime(0.4);
					expect(param.getValueAtTime(0.4)).to.be.closeTo(
						0.644,
						0.001
					);
					param.setValueAtTime(0, 0.45);
					param.setValueAtTime(1, 0.48);
					param.cancelAndHoldAtTime(0.45);
					expect(param.getValueAtTime(0.45)).to.be.closeTo(0, 0.001);
				},
				0.5,
				1,
				sampleRate
			);
			matchesOutputCurve(param, testBuffer);
		});

		it("accurately evaluates chained setTargetAtTime events", async () => {
			let param!: Param<"number">;
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					param = new Param({
						context,
						param: source.offset,
						value: 0,
					});
					param.setValueAtTime(0, 0);
					param.setTargetAtTime(1, 0, 0.2);
					param.setTargetAtTime(0, 0.2, 0.2);
					param.setTargetAtTime(0.8, 0.35, 0.1);
				},
				0.5,
				1,
				sampleRate
			);
			const expectedAt01 = 1 - Math.exp(-0.1 / 0.2);
			const at02 = 1 - Math.exp(-0.2 / 0.2);
			const expectedAt03 = at02 * Math.exp(-0.1 / 0.2);
			const at035 = at02 * Math.exp(-0.15 / 0.2);
			const expectedAt045 = 0.8 + (at035 - 0.8) * Math.exp(-0.1 / 0.1);

			expect(param.getValueAtTime(0.1)).to.be.closeTo(
				expectedAt01,
				0.001
			);
			expect(testBuffer.getValueAtTime(0.1)).to.be.closeTo(
				expectedAt01,
				0.015
			);
			expect(param.getValueAtTime(0.3)).to.be.closeTo(
				expectedAt03,
				0.001
			);
			expect(testBuffer.getValueAtTime(0.3)).to.be.closeTo(
				expectedAt03,
				0.015
			);
			expect(param.getValueAtTime(0.45)).to.be.closeTo(
				expectedAt045,
				0.001
			);
			expect(testBuffer.getValueAtTime(0.45)).to.be.closeTo(
				expectedAt045,
				0.015
			);
			matchesOutputCurve(param, testBuffer);
		});

		it("accurately evaluates chained setTargetAtTime followed by linearRampToValueAtTime", async () => {
			let param!: Param<"number">;
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					param = new Param({
						context,
						param: source.offset,
						value: 0,
					});
					param.setValueAtTime(0, 0);
					param.setTargetAtTime(1, 0, 0.2);
					param.setTargetAtTime(2, 0.2, 0.1);
					param.linearRampToValueAtTime(0.2, 0.4);
				},
				0.5,
				1,
				sampleRate
			);
			const at02 = 1 - Math.exp(-0.2 / 0.2);
			const expectedMidpoint = (at02 + 0.2) / 2;

			expect(param.getValueAtTime(0.3)).to.be.closeTo(
				expectedMidpoint,
				0.001
			);
			expect(testBuffer.getValueAtTime(0.3)).to.be.closeTo(
				expectedMidpoint,
				0.015
			);
			matchesOutputCurve(param, testBuffer);
		});

		it("handles same-timestamp setTargetAtTime events without drift", async () => {
			let param!: Param<"number">;
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					param = new Param({
						context,
						param: source.offset,
						value: 0,
					});
					param.setValueAtTime(0, 0);
					param.setTargetAtTime(1, 0, 0.2);
					param.setTargetAtTime(0.5, 0, 0.1);
				},
				0.2,
				1,
				sampleRate
			);
			const expectedAt01 = 0.5 * (1 - Math.exp(-0.1 / 0.1));

			expect(param.getValueAtTime(0.1)).to.be.closeTo(
				expectedAt01,
				0.001
			);
			expect(testBuffer.getValueAtTime(0.1)).to.be.closeTo(
				expectedAt01,
				0.015
			);
		});

		it("cancelAndHoldAtTime cancels IEEE-754 strict-future events without resurrection", async () => {
			let holdParam!: Param<"normalRange">;
			const holdBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					holdParam = new Param<"normalRange">({
						context,
						param: source.offset,
						units: "normalRange",
						value: 0,
					});
					holdParam.setValueAtTime(0, 0);
					// 0.1 * 0.9 === 0.09000000000000001 > 0.09
					holdParam.linearRampToValueAtTime(1, 0.1 * 0.9);
					holdParam.linearRampToValueAtTime(0.2, 0.2);
					holdParam.cancelAndHoldAtTime(0.09);
				},
				0.3,
				1,
				sampleRate
			);
			expect(holdParam.getValueAtTime(0.045)).to.be.closeTo(0.5, 0.01);
			expect(holdParam.getValueAtTime(0.09)).to.be.closeTo(1, 0.001);
			expect(holdParam.getValueAtTime(0.15)).to.be.closeTo(1, 0.001);
			expect(holdParam.getValueAtTime(0.25)).to.be.closeTo(1, 0.001);
			expect(holdBuffer.getValueAtTime(0.15)).to.be.closeTo(1, 0.01);
			expect(holdBuffer.getValueAtTime(0.25)).to.be.closeTo(1, 0.01);

			let dropParam!: Param<"number">;
			const dropBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					dropParam = new Param({
						context,
						param: source.offset,
						value: 0,
					});
					dropParam.setValueAtTime(0, 0);
					dropParam.linearRampToValueAtTime(1, 0.1 * 0.9);
					dropParam.linearRampToValueAtTime(0.2, 0.2);
					dropParam.cancelAndHoldAtTime(0.09);
					dropParam.setValueAtTime(0, 0.09);
				},
				0.3,
				1,
				sampleRate
			);
			expect(dropParam.getValueAtTime(0.15)).to.be.closeTo(0, 0.001);
			expect(dropBuffer.getValueAtTime(0.15)).to.be.closeTo(0, 0.005);
			expect(dropBuffer.getValueAtTime(0.25)).to.be.closeTo(0, 0.005);
		});

		it("cancelAndHoldAtTime preserves events at computedTime when cancelling strict-future EQ events", async () => {
			let param!: Param<"number">;
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					param = new Param({
						context,
						param: source.offset,
						value: 0,
					});
					param.setValueAtTime(0, 0);
					param.linearRampToValueAtTime(0.5, 0.09);
					param.linearRampToValueAtTime(1, 0.1 * 0.9);
					param.linearRampToValueAtTime(0.2, 0.2);
					param.cancelAndHoldAtTime(0.09);
				},
				0.3,
				1,
				sampleRate
			);
			expect(param.getValueAtTime(0.045)).to.be.closeTo(0.25, 0.01);
			expect(testBuffer.getValueAtTime(0.045)).to.be.closeTo(0.25, 0.015);
			expect(param.getValueAtTime(0.09)).to.be.closeTo(0.5, 0.001);
			expect(param.getValueAtTime(0.15)).to.be.closeTo(0.5, 0.001);
			expect(testBuffer.getValueAtTime(0.15)).to.be.closeTo(0.5, 0.01);
			expect(testBuffer.getValueAtTime(0.25)).to.be.closeTo(0.5, 0.01);
		});

		it("cancelAndHoldAtTime holds chained setTargetAtTime and mid-curve values flat", async () => {
			let targetParam!: Param<"number">;
			const targetBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					targetParam = new Param({
						context,
						param: source.offset,
						value: 0,
					});
					targetParam.setValueAtTime(0, 0);
					targetParam.setTargetAtTime(1, 0, 0.2);
					targetParam.setTargetAtTime(0, 0.2, 0.2);
					targetParam.cancelAndHoldAtTime(0.3);
				},
				0.5,
				1,
				sampleRate
			);
			const expectedHold =
				(1 - Math.exp(-0.2 / 0.2)) * Math.exp(-0.1 / 0.2);
			expect(targetParam.getValueAtTime(0.4)).to.be.closeTo(
				expectedHold,
				0.001
			);
			expect(targetBuffer.getValueAtTime(0.4)).to.be.closeTo(
				expectedHold,
				0.015
			);

			let curveParam!: Param<"number">;
			const curveBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					curveParam = new Param({
						context,
						param: source.offset,
						value: 0,
					});
					curveParam.setValueCurveAtTime([0, 1, 0], 0, 0.2);
					curveParam.cancelAndHoldAtTime(0.05);
				},
				0.25,
				1,
				sampleRate
			);
			expect(curveParam.getValueAtTime(0.15)).to.be.closeTo(0.5, 0.001);
			expect(curveBuffer.getValueAtTime(0.15)).to.be.closeTo(0.5, 0.015);
		});

		it("handles single-value and rejects empty setValueCurveAtTime curves", async () => {
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					const param = new Param({
						context,
						param: source.offset,
						value: 0,
					});
					expect(() => {
						param.setValueCurveAtTime([], 0, 0.1);
					}).to.throw(Error, /setValueCurveAtTime/);
					const overriddenSource = context.createConstantSource();
					const overriddenParam = new Param({
						context,
						param: overriddenSource.offset,
						value: 0,
					});
					overriddenParam.overridden = true;
					expect(() => {
						overriddenParam.setValueCurveAtTime([], 0, 0.1);
					}).to.throw(Error, /setValueCurveAtTime/);
					overriddenParam.dispose();
					param.setValueCurveAtTime([0.5], 0.05, 0.1);
					expect(param.getValueAtTime(0.06)).to.be.closeTo(
						0.5,
						0.001
					);
				},
				0.1,
				1,
				sampleRate
			);
			expect(testBuffer.getValueAtTime(0.06)).to.be.closeTo(0.5, 0.01);
		});
	});

	context("Units", () => {
		it("throws an error with invalid values", () => {
			const osc = audioContext.createOscillator();
			const param = new Param<"frequency">({
				context: audioContext,
				param: osc.frequency,
				units: "frequency",
			});
			expect(() => {
				// @ts-ignore
				expect(param.setValueAtTime("bad", "bad"));
			}).to.throw(Error);
			expect(() => {
				// @ts-ignore
				expect(param.linearRampToValueAtTime("bad", "bad"));
			}).to.throw(Error);
			expect(() => {
				// @ts-ignore
				expect(param.exponentialRampToValueAtTime("bad", "bad"));
			}).to.throw(Error);
			expect(() => {
				// @ts-ignore
				expect(param.setTargetAtTime("bad", "bad", 0.1));
			}).to.throw(Error);
			expect(() => {
				// @ts-ignore
				expect(param.cancelScheduledValues("bad"));
			}).to.throw(Error);
			param.dispose();
		});

		it("can be created with specific units", () => {
			const gain = audioContext.createGain();
			const param = new Param<"bpm">({
				context: audioContext,
				param: gain.gain,
				units: "bpm",
			});
			expect(param.units).to.equal("bpm");
			param.dispose();
		});

		it("can evaluate the given units", () => {
			const gain = audioContext.createGain();
			const param = new Param<"decibels">({
				context: audioContext,
				param: gain.gain,
				units: "decibels",
			});
			param.value = 0.5;
			expect(param.value).to.be.closeTo(0.5, 0.001);
			param.dispose();
		});

		it("can be forced to not convert", async () => {
			const testBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					const param = new Param({
						context,
						convert: false,
						param: source.offset,
						units: "decibels",
					});
					param.value = -10;
					expect(param.value).to.be.closeTo(-10, 0.01);
				},
				0.001,
				1
			);
			expect(testBuffer.getValueAtTime(0)).to.be.closeTo(-10, 0.01);
		});

		it("ramps convert:false decibels linearly and handles 0 dB on maxValue <= 0 params", async () => {
			let param!: Param<"decibels">;
			const buffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					param = new Param<"decibels">({
						context,
						convert: false,
						maxValue: 0,
						minValue: -100,
						param: source.offset,
						units: "decibels",
						value: -24,
					});
					param.rampTo(-6, 0.2, 0);
					expect(() => {
						param.rampTo(0, 0.2, 0.2);
					}).to.not.throw();
					expect(() => {
						param.rampTo(-20, 0.2, 0.4);
					}).to.not.throw();
				},
				0.65,
				1
			);
			expect(param.getValueAtTime(0.1)).to.be.closeTo(-15, 0.5);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(-15, 0.5);
			expect(param.getValueAtTime(0.3)).to.be.closeTo(-3, 0.5);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(-3, 0.5);
			expect(param.getValueAtTime(0.4)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(0, 0.05);
			expect(param.getValueAtTime(0.5)).to.be.closeTo(-10, 0.5);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(-10, 0.5);
			expect(param.getValueAtTime(0.6)).to.be.closeTo(-20, 0.01);
			expect(buffer.getValueAtTime(0.6)).to.be.closeTo(-20, 0.05);
		});

		it("preserves exact zero in setRampPoint, linearRampTo, and targetRampTo while keeping exponentialRampTo from zero", async () => {
			let linearParam!: Param<"decibels">;
			const linearBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					linearParam = new Param<"decibels">({
						context,
						convert: false,
						maxValue: 0,
						minValue: -100,
						param: source.offset,
						units: "decibels",
						value: 0,
					});
					expect(() => {
						linearParam.setRampPoint(0);
					}).to.not.throw();
					expect(linearParam.getValueAtTime(0)).to.equal(0);
					expect(() => {
						linearParam.linearRampTo(-20, 0.1, 0);
					}).to.not.throw();
				},
				0.15,
				1
			);
			expect(linearParam.getValueAtTime(0)).to.equal(0);
			expect(linearParam.getValueAtTime(0.05)).to.be.closeTo(-10, 0.5);
			expect(linearBuffer.getValueAtTime(0.05)).to.be.closeTo(-10, 0.5);
			expect(linearParam.getValueAtTime(0.1)).to.be.closeTo(-20, 0.01);
			expect(linearBuffer.getValueAtTime(0.1)).to.be.closeTo(-20, 0.05);

			let targetParam!: Param<"decibels">;
			const targetBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					targetParam = new Param<"decibels">({
						context,
						convert: false,
						maxValue: 0,
						minValue: -100,
						param: source.offset,
						units: "decibels",
						value: 0,
					});
					expect(() => {
						targetParam.targetRampTo(-20, 0.1, 0);
					}).to.not.throw();
				},
				0.15,
				1
			);
			expect(targetParam.getValueAtTime(0)).to.equal(0);
			expect(targetParam.getValueAtTime(0.1)).to.be.closeTo(-20, 0.01);
			expect(targetBuffer.getValueAtTime(0.1)).to.be.closeTo(-20, 0.05);

			let exponentialParam!: Param<"decibels">;
			const exponentialBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					exponentialParam = new Param<"decibels">({
						context,
						convert: false,
						maxValue: 0,
						minValue: -100,
						param: source.offset,
						units: "decibels",
						value: 0,
					});
					expect(() => {
						exponentialParam.exponentialRampTo(-20, 0.1, 0);
					}).to.not.throw();
					expect(() => {
						exponentialParam.exponentialRampTo(0, 0.1, 0.12);
					}).to.not.throw();
				},
				0.25,
				1
			);
			expect(exponentialParam.getValueAtTime(0.11)).to.be.closeTo(
				-20,
				0.01
			);
			expect(exponentialBuffer.getValueAtTime(0.11)).to.be.closeTo(
				-20,
				0.05
			);
			expect(exponentialParam.getValueAtTime(0.23)).to.be.closeTo(
				0,
				0.01
			);
			expect(exponentialBuffer.getValueAtTime(0.23)).to.be.closeTo(
				0,
				0.05
			);

			let bipolarParam!: Param<"decibels">;
			const bipolarBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					bipolarParam = new Param<"decibels">({
						context,
						convert: false,
						maxValue: 40,
						minValue: -40,
						param: source.offset,
						units: "decibels",
						value: -12,
					});
					bipolarParam.exponentialRampTo(0, 0.2, 0);
				},
				0.25,
				1
			);
			const expectedBipolarQuarter = -12 * Math.pow(1e-7 / 12, 0.25);
			const expectedBipolarMid = -12 * Math.sqrt(1e-7 / 12);
			expect(bipolarParam.getValueAtTime(0.05)).to.be.closeTo(
				expectedBipolarQuarter,
				0.001
			);
			expect(bipolarBuffer.getValueAtTime(0.05)).to.be.closeTo(
				expectedBipolarQuarter,
				0.01
			);
			expect(bipolarParam.getValueAtTime(0.1)).to.be.closeTo(
				expectedBipolarMid,
				0.0001
			);
			expect(bipolarBuffer.getValueAtTime(0.1)).to.be.closeTo(
				expectedBipolarMid,
				0.0005
			);
			expect(bipolarParam.getValueAtTime(0.2)).to.be.closeTo(0, 0.01);

			await Offline((context) => {
				const linearSource = context.createConstantSource();
				const standardLinear = new Param({
					context,
					param: linearSource.offset,
					value: 0,
				});
				standardLinear.linearRampTo(1, 0.1, 0);
				expect(standardLinear.getValueAtTime(0)).to.equal(0);
				expect(standardLinear.getValueAtTime(0.1)).to.be.closeTo(
					1,
					0.01
				);

				const targetSource = context.createConstantSource();
				const standardTarget = new Param({
					context,
					param: targetSource.offset,
					value: 0,
				});
				standardTarget.targetRampTo(1, 0.1, 0);
				expect(standardTarget.getValueAtTime(0)).to.equal(0);
				expect(standardTarget.getValueAtTime(0.1)).to.be.closeTo(
					1,
					0.01
				);
			}, 0.15);

			const decibelBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					const decibelParam = new Param<"decibels">({
						context,
						param: source.offset,
						units: "decibels",
						value: -Infinity,
					});
					decibelParam.rampTo(0, 0.2, 0);
				},
				0.25,
				1
			);
			expect(decibelBuffer.getValueAtTime(0.1)).to.be.above(0);
			expect(decibelBuffer.getValueAtTime(0.2)).to.be.closeTo(1, 0.01);
		});

		it("handles exponentialRampToValueAtTime, exponentialRampTo, and rampTo when overridden without throwing or injecting DC offset", async () => {
			let freqParam!: Param<"frequency">;
			let dbParam!: Param<"decibels">;
			const freqBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					freqParam = new Param<"frequency">({
						context,
						param: source.offset,
						units: "frequency",
						value: 220,
					});
					const mod = new Signal({
						context,
						units: "frequency",
						value: 440,
					});
					mod.connect(freqParam);
					expect(freqParam.overridden).to.equal(true);
					freqParam.exponentialRampToValueAtTime(880, 0.05);
					freqParam.exponentialRampTo(660, 0.05, 0.06);
					freqParam.rampTo(330, 0.05, 0.12);
					expect(() => {
						freqParam.exponentialRampToValueAtTime(880, NaN);
					}).to.throw(Error);
				},
				0.2,
				1
			);
			expect(freqParam.getValueAtTime(0.025)).to.equal(0);
			expect(freqParam.getValueAtTime(0.085)).to.equal(0);
			expect(freqParam.getValueAtTime(0.145)).to.equal(0);
			expect(freqBuffer.getValueAtTime(0.025)).to.be.closeTo(440, 1e-4);
			expect(freqBuffer.getValueAtTime(0.085)).to.be.closeTo(440, 1e-4);
			expect(freqBuffer.getValueAtTime(0.145)).to.be.closeTo(440, 1e-4);

			const dbBuffer = await Offline(
				(context) => {
					const source = context.createConstantSource();
					source.connect(context.rawContext.destination);
					source.start(0);
					dbParam = new Param<"decibels">({
						context,
						param: source.offset,
						units: "decibels",
						value: 0,
					});
					const mod = new Signal({
						context,
						value: 0.5,
					});
					mod.connect(dbParam);
					expect(dbParam.overridden).to.equal(true);
					dbParam.rampTo(-6, 0.1, 0);
				},
				0.15,
				1
			);
			expect(dbParam.getValueAtTime(0.05)).to.equal(-Infinity);
			expect(dbBuffer.getValueAtTime(0.05)).to.be.closeTo(0.5, 1e-6);
			expect(dbBuffer.getValueAtTime(0.12)).to.be.closeTo(0.5, 1e-6);
		});

		it("matches Web Audio spec for zero-start, sign-crossing, and zero-duration exponential ramps without NaN", async () => {
			// 1. Zero-start exponential ramp holds 0 on [0, 0.2) and jumps to 1 at 0.2
			let zeroParam!: Param<"number">;
			const zeroBuffer = await Offline((context) => {
				const source = context.createConstantSource();
				source.connect(context.rawContext.destination);
				source.start(0);
				zeroParam = new Param({
					context,
					param: source.offset,
					value: 0,
				});
				zeroParam.setValueAtTime(0, 0);
				zeroParam.exponentialRampToValueAtTime(1, 0.2);
			}, 0.25);
			expect(zeroParam.getValueAtTime(0.1)).to.equal(0);
			expect(zeroParam.getValueAtTime(0.2)).to.be.closeTo(1, 1e-6);
			expect(zeroBuffer.getValueAtTime(0.1)).to.be.closeTo(0, 1e-6);
			expect(zeroBuffer.getValueAtTime(0.21)).to.be.closeTo(1, 1e-6);

			// 2. Decibels -Infinity -> 0 exponential ramp holds -Infinity before endpoint
			let dbParam!: Param<"decibels">;
			const dbBuffer = await Offline((context) => {
				const source = context.createConstantSource();
				source.connect(context.rawContext.destination);
				source.start(0);
				dbParam = new Param<"decibels">({
					context,
					param: source.offset,
					units: "decibels",
					value: -Infinity,
				});
				dbParam.setValueAtTime(-Infinity, 0);
				dbParam.exponentialRampToValueAtTime(0, 0.2);
			}, 0.25);
			expect(dbParam.getValueAtTime(0.1)).to.equal(-Infinity);
			expect(dbParam.getValueAtTime(0.2)).to.be.closeTo(0, 1e-4);
			expect(dbBuffer.getValueAtTime(0.1)).to.be.closeTo(0, 1e-6);
			expect(dbBuffer.getValueAtTime(0.21)).to.be.closeTo(1, 1e-4);

			// 3. Sign-crossing (-1 -> 1, 1 -> -1) holds v0 on [0, 0.2), while same-sign (-1 -> -4) ramps normally
			let crossNegPos!: Param<"number">;
			let crossPosNeg!: Param<"number">;
			let sameNeg!: Param<"number">;
			const crossBuffer = await Offline((context) => {
				const source = context.createConstantSource();
				source.connect(context.rawContext.destination);
				source.start(0);
				crossNegPos = new Param({
					context,
					param: source.offset,
					value: -1,
				});
				crossNegPos.setValueAtTime(-1, 0);
				crossNegPos.exponentialRampToValueAtTime(1, 0.2);

				const g2 = context.createGain();
				crossPosNeg = new Param({
					context,
					param: g2.gain,
					value: 1,
				});
				crossPosNeg.setValueAtTime(1, 0);
				crossPosNeg.exponentialRampToValueAtTime(-1, 0.2);

				const g3 = context.createGain();
				sameNeg = new Param({
					context,
					param: g3.gain,
					value: -1,
				});
				sameNeg.setValueAtTime(-1, 0);
				sameNeg.exponentialRampToValueAtTime(-4, 0.2);
			}, 0.25);
			expect(crossNegPos.getValueAtTime(0.1)).to.equal(-1);
			expect(crossNegPos.getValueAtTime(0.2)).to.be.closeTo(1, 1e-6);
			expect(crossBuffer.getValueAtTime(0.1)).to.be.closeTo(-1, 1e-6);
			expect(crossBuffer.getValueAtTime(0.21)).to.be.closeTo(1, 1e-6);
			expect(crossPosNeg.getValueAtTime(0.1)).to.equal(1);
			expect(crossPosNeg.getValueAtTime(0.2)).to.be.closeTo(-1, 1e-6);
			expect(sameNeg.getValueAtTime(0.1)).to.be.closeTo(-2, 1e-6);
			expect(sameNeg.getValueAtTime(0.2)).to.be.closeTo(-4, 1e-6);

			// 4. cancelAndHoldAtTime and linearRampTo mid-way through zero-start, sign-crossing, and setTargetAtTime-preceded exp ramps
			let holdZeroParam!: Param<"number">;
			const holdZeroBuffer = await Offline((context) => {
				const source = context.createConstantSource();
				source.connect(context.rawContext.destination);
				source.start(0);
				holdZeroParam = new Param({
					context,
					param: source.offset,
					value: 0,
				});
				holdZeroParam.setValueAtTime(0, 0);
				holdZeroParam.exponentialRampToValueAtTime(1, 0.3);
				holdZeroParam.cancelAndHoldAtTime(0.1);
			}, 0.25);
			expect(holdZeroParam.getValueAtTime(0.1)).to.equal(0);
			expect(holdZeroParam.getValueAtTime(0.2)).to.equal(0);
			expect(holdZeroBuffer.getValueAtTime(0.15)).to.be.closeTo(0, 1e-6);

			// Preceding setTargetAtTime stays suppressed when degenerate exp ramp is cancelled via cancelAndHoldAtTime
			const targetSuppressBuffer = await Offline((context) => {
				const source = context.createConstantSource();
				source.connect(context.rawContext.destination);
				source.start(0);
				const param = new Param({
					context,
					param: source.offset,
					value: 0,
				});
				param.setValueAtTime(0, 0);
				param.setTargetAtTime(10, 0.05, 0.05);
				param.exponentialRampToValueAtTime(1, 0.2);
				param.cancelAndHoldAtTime(0.1);
			}, 0.2);
			expect(targetSuppressBuffer.getValueAtTime(0.08)).to.be.closeTo(
				0,
				1e-4
			);
			expect(targetSuppressBuffer.getValueAtTime(0.15)).to.be.closeTo(
				0,
				1e-4
			);

			// linearRampTo after zero-start exp ramp starts cleanly from 0
			const followRampBuffer = await Offline((context) => {
				const source = context.createConstantSource();
				source.connect(context.rawContext.destination);
				source.start(0);
				const param = new Param({
					context,
					param: source.offset,
					value: 0,
				});
				param.setValueAtTime(0, 0);
				param.exponentialRampToValueAtTime(1, 0.3);
				param.linearRampTo(0.5, 0.1, 0.1);
			}, 0.25);
			expect(followRampBuffer.getValueAtTime(0.05)).to.be.closeTo(
				0,
				1e-4
			);
			expect(followRampBuffer.getValueAtTime(0.15)).to.be.closeTo(
				0.25,
				0.02
			);
			expect(followRampBuffer.getValueAtTime(0.21)).to.be.closeTo(
				0.5,
				1e-4
			);

			// 5. Zero-duration interpolation returns endpoint without NaN
			class TestableParam extends Param<"number"> {
				evalLinear(
					t0: number,
					v0: number,
					t1: number,
					v1: number,
					t: number
				): number {
					return this._linearInterpolate(t0, v0, t1, v1, t);
				}
				evalExp(
					t0: number,
					v0: number,
					t1: number,
					v1: number,
					t: number
				): number {
					return this._exponentialInterpolate(t0, v0, t1, v1, t);
				}
			}
			const gain = new Gain();
			const testable = new TestableParam({
				context: gain.context,
				param: gain.gain.input as AudioParam,
			});
			expect(testable.evalLinear(0.5, 1, 0.5, 2, 0.5)).to.equal(2);
			expect(testable.evalLinear(0.5, 1, 0.5, 2, 0.2)).to.equal(1);
			expect(testable.evalExp(0.5, 1, 0.5, 2, 0.5)).to.equal(2);
			expect(testable.evalExp(0.5, 0, 0.5, 2, 0.5)).to.equal(2);
			testable.dispose();
			gain.dispose();
		});

		it("pins final setValueCurveAtTime timestamp to exact endTime and validates inputs atomically", async () => {
			// 1. Exact endTime pinning prevents IEEE-754 overshoot (3 * (0.23 / 3) > 0.23)
			// from obliterating a subsequent setTargetAtTime scheduled at startTime + duration
			const targetAfterCurve = await Offline((context) => {
				const source = context.createConstantSource();
				source.connect(context.rawContext.destination);
				source.start(0);
				const param = new Param({
					context,
					param: source.offset,
					value: 0,
				});
				param.setValueCurveAtTime([0, 0.3, 0.7, 1], 0, 0.23);
				param.setTargetAtTime(0.2, 0.23, 0.03);
			}, 0.45);
			expect(targetAfterCurve.getValueAtTime(0.23)).to.be.closeTo(
				1,
				0.02
			);
			expect(targetAfterCurve.getValueAtTime(0.4)).to.be.closeTo(
				0.2,
				0.02
			);

			// 2. Atomic pre-validation rejects bad startTime, duration, scaling, or later curve elements
			// without mutating scheduled events or native AudioParam output
			const atomicBuffer = await Offline((context) => {
				const source = context.createConstantSource();
				source.connect(context.rawContext.destination);
				source.start(0);
				const param = new Param<"normalRange">({
					context,
					param: source.offset,
					units: "normalRange",
					value: 0.25,
				});
				param.setValueAtTime(0.25, 0);

				expect(() =>
					param.setValueCurveAtTime([0.1, 0.5, NaN], 0.05, 0.1)
				).to.throw(Error);
				expect(() =>
					param.setValueCurveAtTime([0.1, 0.5, 2], 0.05, 0.1)
				).to.throw(RangeError);
				expect(() =>
					param.setValueCurveAtTime([0.1, 0.5], -0.05, 0.1)
				).to.throw(Error);
				expect(() =>
					param.setValueCurveAtTime([0.1, 0.5], 0.05, -0.1)
				).to.throw(Error);
				expect(() =>
					param.setValueCurveAtTime([0.1, 0.5], 0.05, 0.1, NaN)
				).to.throw(Error);
			}, 0.2);
			expect(atomicBuffer.getValueAtTime(0.05)).to.be.closeTo(0.25, 1e-6);
			expect(atomicBuffer.getValueAtTime(0.15)).to.be.closeTo(0.25, 1e-6);
		});
	});

	context("apply", () => {
		it("can apply a scheduled curve", async () => {
			let sig;
			const buffer = await Offline((context) => {
				const signal = new Signal();
				sig = signal;
				signal.setValueAtTime(0, 0);
				signal.linearRampToValueAtTime(0.5, 0.1);
				signal.exponentialRampToValueAtTime(0.2, 0.5);
				signal.linearRampToValueAtTime(4, 2);
				signal.cancelScheduledValues(1);
				signal.setTargetAtTime(4, 1, 0.1);
				const source = context.createConstantSource();
				source.start(0);
				connect(source, context.destination);
				return atTime(0.4, () => {
					signal.apply(source.offset);
				});
			}, 2);
			for (let time = 0.41; time < 2; time += 0.1) {
				expect(buffer.getValueAtTime(time)).to.be.closeTo(
					sig.getValueAtTime(time),
					0.01
				);
			}
		});

		it("can apply a scheduled curve that starts with a setTargetAtTime", async () => {
			let sig;
			const buffer = await Offline((context) => {
				const signal = new Signal();
				sig = signal;
				signal.setTargetAtTime(2, 0, 0.2);
				const source = context.createConstantSource();
				source.start(0);
				connect(source, context.destination);
				return atTime(0.4, () => {
					signal.apply(source.offset);
				});
			}, 2);
			for (let time = 0.41; time < 2; time += 0.1) {
				expect(buffer.getValueAtTime(time)).to.be.closeTo(
					sig.getValueAtTime(time),
					0.05
				);
			}
		});

		it("can apply a scheduled curve that starts with a setTargetAtTime and then schedules other things", async () => {
			let sig;
			const buffer = await Offline((context) => {
				const signal = new Signal();
				sig = signal;
				signal.setTargetAtTime(2, 0, 0.2);
				signal.setValueAtTime(1, 0.8);
				signal.linearRampToValueAtTime(0, 2);
				const source = context.createConstantSource();
				source.start(0);
				connect(source, context.destination);
				return atTime(0.4, () => {
					signal.apply(source.offset);
				});
			}, 2);
			for (let time = 0.41; time < 2; time += 0.1) {
				expect(buffer.getValueAtTime(time)).to.be.closeTo(
					sig.getValueAtTime(time),
					0.05
				);
			}
		});

		it("can set the param if the Param is marked as swappable", async () => {
			const buffer = await Offline((context) => {
				const constSource = context.createConstantSource();
				const param = new Param({
					swappable: true,
					param: constSource.offset,
				});
				param.setValueAtTime(0.1, 0.1);
				param.setValueAtTime(0.2, 0.2);
				param.setValueAtTime(0.3, 0.3);
				const constSource2 = context.createConstantSource();
				constSource2.start(0);
				param.setParam(constSource2.offset);
				connect(constSource2, context.destination);
			}, 0.5);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.1, 0.001);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(0.2, 0.001);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(0.3, 0.001);
		});

		it("throws an error if the param is not set to swappable", () => {
			return Offline((context) => {
				const constSource = context.createConstantSource();
				const param = new Param({
					param: constSource.offset,
				});
				const constSource2 = context.createConstantSource();
				expect(() => {
					param.setParam(constSource2.offset);
				}).to.throw(Error);
			}, 0.5);
		});

		it("disconnects its internal GainNode on dispose when swappable", async () => {
			const buffer = await Offline((context) => {
				const constSource = context.createConstantSource();
				constSource.offset.value = 0;
				constSource.start(0);
				connect(constSource, context.destination);
				const param = new Param({
					context,
					swappable: true,
					param: constSource.offset,
				});
				const modulator = context.createConstantSource();
				modulator.offset.value = 0.5;
				modulator.start(0);
				modulator.connect(param.input as GainNode);
				param.dispose();
			}, 0.05);
			expect(buffer.isSilent()).to.be.true;
		});

		it("applies decibels Param automation to a native AudioParam without unit corruption", async () => {
			const buffer = await Offline((context) => {
				const dummy = context.createGain();
				const srcParam = new Param<"decibels">({
					context,
					param: dummy.gain,
					units: "decibels",
					value: -12,
				});
				srcParam.setValueAtTime(-12, 0);
				srcParam.linearRampToValueAtTime(-6, 0.1);
				srcParam.setTargetAtTime(-20, 0.15, 0.05);

				const source = context.createConstantSource();
				source.offset.setValueAtTime(1, 0);
				const nativeGain = context.createGain();
				srcParam.apply(nativeGain.gain);
				source.connect(nativeGain);
				nativeGain.connect(context.rawContext.destination);
				source.start(0);
			}, 0.3);

			const gain12 = dbToGain(-12);
			const gain6 = dbToGain(-6);
			const gain20 = dbToGain(-20);
			const expectedMidRamp = (gain12 + gain6) / 2;
			const expectedTarget =
				gain20 + (gain6 - gain20) * Math.exp(-0.1 / 0.05);

			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(
				expectedMidRamp,
				0.02
			);
			expect(buffer.getValueAtTime(0.12)).to.be.closeTo(gain6, 0.015);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(
				expectedTarget,
				0.015
			);
		});

		it("applies decibels Param automation to another decibels Param without double-conversion", async () => {
			let dstParam!: Param<"decibels">;
			const buffer = await Offline((context) => {
				const srcGain = context.createGain();
				const srcParam = new Param<"decibels">({
					context,
					param: srcGain.gain,
					units: "decibels",
					value: -12,
				});
				srcParam.setValueAtTime(-12, 0);
				srcParam.linearRampToValueAtTime(-6, 0.1);
				srcParam.setTargetAtTime(-20, 0.15, 0.05);
				srcParam.setValueCurveAtTime([-20, -6, -12], 0.3, 0.2);

				const source = context.createConstantSource();
				source.offset.setValueAtTime(1, 0);
				const dstGain = context.createGain();
				dstParam = new Param<"decibels">({
					context,
					param: dstGain.gain,
					units: "decibels",
					value: 0,
				});
				srcParam.apply(dstParam);
				source.connect(dstGain);
				dstGain.connect(context.rawContext.destination);
				source.start(0);
			}, 0.6);

			const gain12 = dbToGain(-12);
			const gain6 = dbToGain(-6);
			const gain20 = dbToGain(-20);
			const expectedTarget =
				gain20 + (gain6 - gain20) * Math.exp(-0.1 / 0.05);

			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(
				(gain12 + gain6) / 2,
				0.02
			);
			expect(buffer.getValueAtTime(0.12)).to.be.closeTo(gain6, 0.015);
			expect(dstParam.getValueAtTime(0.12)).to.be.closeTo(-6, 0.1);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(
				expectedTarget,
				0.015
			);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(gain6, 0.015);
			expect(buffer.getValueAtTime(0.55)).to.be.closeTo(gain12, 0.015);
		});

		it("applies mid-setTargetAtTime decibels curves cleanly to both native AudioParam and Param", async () => {
			let srcParam!: Param<"decibels">;
			const nativeBuffer = await Offline((context) => {
				const dummy = context.createGain();
				srcParam = new Param<"decibels">({
					context,
					param: dummy.gain,
					units: "decibels",
					value: -12,
				});
				srcParam.setValueAtTime(-12, 0);
				srcParam.setTargetAtTime(-6, 0, 0.2);

				const source = context.createConstantSource();
				source.offset.setValueAtTime(1, 0);
				const nativeGain = context.createGain();
				source.connect(nativeGain);
				nativeGain.connect(context.rawContext.destination);
				source.start(0);
				return atTime(0.1, () => {
					srcParam.apply(nativeGain.gain);
				});
			}, 0.5);

			expect(nativeBuffer.getValueAtTime(0.25)).to.be.closeTo(
				dbToGain(srcParam.getValueAtTime(0.25)),
				0.03
			);

			let dbSrc!: Param<"decibels">;
			const paramBuffer = await Offline((context) => {
				const dummy = context.createGain();
				dbSrc = new Param<"decibels">({
					context,
					param: dummy.gain,
					units: "decibels",
					value: -12,
				});
				dbSrc.setValueAtTime(-12, 0);
				dbSrc.setTargetAtTime(-6, 0, 0.2);
				dbSrc.setValueAtTime(-18, 0.2);

				const source = context.createConstantSource();
				source.offset.setValueAtTime(1, 0);
				const dstGain = context.createGain();
				const dstParam = new Param<"decibels">({
					context,
					param: dstGain.gain,
					units: "decibels",
					value: 0,
				});
				source.connect(dstGain);
				dstGain.connect(context.rawContext.destination);
				source.start(0);
				return atTime(0.1, () => {
					dbSrc.apply(dstParam);
				});
			}, 0.25);

			expect(paramBuffer.getValueAtTime(0.15)).to.be.closeTo(
				dbToGain(dbSrc.getValueAtTime(0.15)),
				0.03
			);
			expect(paramBuffer.getValueAtTime(0.22)).to.be.closeTo(
				dbToGain(-18),
				0.015
			);

			const tinyIntervalBuffer = await Offline((context) => {
				const dummy = context.createGain();
				const tinySrc = new Param<"decibels">({
					context,
					param: dummy.gain,
					units: "decibels",
					value: -12,
				});
				tinySrc.setValueAtTime(-12, 0);
				tinySrc.setTargetAtTime(-6, 0, 0.2);

				const source = context.createConstantSource();
				source.offset.setValueAtTime(1, 0);
				const dstGain = context.createGain();
				const dstParam = new Param<"decibels">({
					context,
					param: dstGain.gain,
					units: "decibels",
					value: 0,
				});
				source.connect(dstGain);
				dstGain.connect(context.rawContext.destination);
				source.start(0);
				return atTime(0.1, () => {
					tinySrc.setValueAtTime(-18, context.currentTime + 2e-6);
					tinySrc.apply(dstParam);
				});
			}, 0.2);

			expect(tinyIntervalBuffer.getValueAtTime(0.15)).to.be.closeTo(
				dbToGain(-18),
				0.015
			);
		});

		it("preserves exact setTargetAtTime curves and subsequent exponential ramps during apply()", async () => {
			// Fast timeConstant: exact setTargetAtTime avoids linear chord error
			const fastBuffer = await Offline((context) => {
				const dummy = context.createConstantSource();
				const srcParam = new Param({
					context,
					param: dummy.offset,
					value: 0,
				});
				srcParam.setValueAtTime(0, 0);
				srcParam.setTargetAtTime(1, 0, 0.05);

				const source = context.createConstantSource();
				source.start(0);
				connect(source, context.destination);
				srcParam.apply(source.offset);
			}, 0.2);
			expect(fastBuffer.getValueAtTime(0.05)).to.be.closeTo(
				1 - Math.exp(-1),
				0.01
			);

			// Bounded setTargetAtTime: no flat last 10% before next setValueAtTime
			const boundedBuffer = await Offline((context) => {
				const dummy = context.createConstantSource();
				const srcParam = new Param({
					context,
					param: dummy.offset,
					value: 0,
				});
				srcParam.setValueAtTime(0, 0);
				srcParam.setTargetAtTime(1, 0, 0.5);
				srcParam.setValueAtTime(0, 0.2);

				const source = context.createConstantSource();
				source.start(0);
				connect(source, context.destination);
				srcParam.apply(source.offset);
			}, 0.25);
			expect(boundedBuffer.getValueAtTime(0.199)).to.be.closeTo(
				1 - Math.exp(-0.199 / 0.5),
				0.01
			);
			expect(boundedBuffer.getValueAtTime(0.21)).to.be.closeTo(0, 0.01);

			// setTargetAtTime followed by exponentialRampToValueAtTime keeps exponential curve
			const expRampBuffer = await Offline((context) => {
				const dummy = context.createConstantSource();
				const srcParam = new Param({
					context,
					param: dummy.offset,
					value: 1,
				});
				srcParam.setValueAtTime(1, 0);
				srcParam.setTargetAtTime(10, 0, 0.2);
				srcParam.exponentialRampToValueAtTime(100, 1.0);

				const source = context.createConstantSource();
				source.start(0);
				connect(source, context.destination);
				srcParam.apply(source.offset);
			}, 1.05);
			expect(expRampBuffer.getValueAtTime(0.85)).to.be.closeTo(
				Math.pow(100, 0.85),
				0.2
			);
		});
	});

	context("Unit Conversions", () => {
		function testUnitConversion(
			units: UnitName,
			inputValue: any,
			inputVerification: number,
			outputValue: number
		): void {
			it(`converts to ${units}`, async () => {
				const testBuffer = await Offline(
					(context) => {
						const source = context.createConstantSource();
						source.connect(context.rawContext.destination);
						source.start(0);
						const param = new Param({
							context,
							param: source.offset,
							units,
						});
						param.value = inputValue;
						expect(param.value).to.be.closeTo(
							inputVerification,
							0.01
						);
					},
					0.001,
					1
				);
				expect(testBuffer.getValueAtTime(0)).to.be.closeTo(
					outputValue,
					0.01
				);
			});
		}

		testUnitConversion("number", 3, 3, 3);
		testUnitConversion("decibels", -10, -10, 0.31);
		testUnitConversion("decibels", -20, -20, 0.1);
		testUnitConversion("decibels", -100, -100, 0);
		testUnitConversion("gain", 1.2, 1.2, 1.2);
		testUnitConversion("positive", 1.5, 1.5, 1.5);
		testUnitConversion("positive", 0, 0, 0);
		testUnitConversion("time", 2, 2, 2);
		testUnitConversion("time", 0, 0, 0);
		testUnitConversion("frequency", 20, 20, 20);
		testUnitConversion("frequency", 0.1, 0.1, 0.1);
		testUnitConversion("normalRange", 0, 0, 0);
		testUnitConversion("normalRange", 0.5, 0.5, 0.5);
		testUnitConversion("audioRange", -1, -1, -1);
		testUnitConversion("audioRange", 0.5, 0.5, 0.5);
		testUnitConversion("audioRange", 1, 1, 1);
	});

	context("min/maxValue", () => {
		function testMinMaxValue(units: UnitName, min, max): void {
			it(`has proper min/max for ${units}`, () => {
				const source = audioContext.createConstantSource();
				source.connect(audioContext.rawContext.destination);
				const param = new Param({
					context: audioContext,
					param: source.offset,
					units,
				});
				expect(param.minValue).to.be.equal(min);
				expect(param.maxValue).to.be.equal(max);
			});
		}
		// number, decibels, normalRange, audioRange, gain
		// positive, time, frequency, transportTime, ticks, bpm, degrees, samples, hertz
		const rangeMax = 3.4028234663852886e38;
		testMinMaxValue("number", -rangeMax, rangeMax);
		testMinMaxValue("decibels", -Infinity, rangeMax);
		testMinMaxValue("normalRange", 0, 1);
		testMinMaxValue("audioRange", -1, 1);
		testMinMaxValue("gain", -rangeMax, rangeMax);
		testMinMaxValue("positive", 0, rangeMax);
		testMinMaxValue("time", 0, rangeMax);
		testMinMaxValue("frequency", 0, rangeMax);
		testMinMaxValue("transportTime", 0, rangeMax);
		testMinMaxValue("ticks", 0, rangeMax);
		testMinMaxValue("bpm", 0, rangeMax);
		testMinMaxValue("degrees", -rangeMax, rangeMax);
		testMinMaxValue("samples", 0, rangeMax);
		testMinMaxValue("hertz", 0, rangeMax);

		it("can pass in a min and max value", () => {
			const source = audioContext.createConstantSource();
			source.connect(audioContext.rawContext.destination);
			const param = new Param({
				context: audioContext,
				param: source.offset,
				minValue: 0.3,
				maxValue: 0.5,
			});
			expect(param.minValue).to.be.equal(0.3);
			expect(param.maxValue).to.be.equal(0.5);
		});
	});

	context("defaultValue", () => {
		it("has the right default value for default units", () => {
			const source = audioContext.createConstantSource();
			source.connect(audioContext.rawContext.destination);
			const param = new Param({
				context: audioContext,
				param: source.offset,
			});
			expect(param.defaultValue).to.be.equal(1);
		});

		it("has the right default value for default decibels", () => {
			const source = audioContext.createConstantSource();
			source.connect(audioContext.rawContext.destination);
			const param = new Param({
				context: audioContext,
				param: source.offset,
				units: "decibels",
			});
			expect(param.defaultValue).to.be.equal(0);
		});
	});

	// const allSchedulingMethods = ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime']

	context("setValueAtTime", () => {
		function testSetValueAtTime(
			units: UnitName,
			value0: number,
			value1: number,
			value2: number
		): void {
			it(`can schedule value with units ${units}`, async () => {
				const testBuffer = await Offline(
					(context) => {
						const source = context.createConstantSource();
						source.connect(context.rawContext.destination);
						source.start(0);
						const param = new Param({
							context,
							param: source.offset,
							units,
						});
						param.setValueAtTime(value0, 0);
						param.setValueAtTime(value1, 0.01);
						param.setValueAtTime(value2, 0.02);

						expect(param.getValueAtTime(0)).to.be.closeTo(
							value0,
							0.01
						);
						expect(param.getValueAtTime(0.01)).to.be.closeTo(
							value1,
							0.01
						);
						expect(param.getValueAtTime(0.02)).to.be.closeTo(
							value2,
							0.01
						);
					},
					0.022,
					1
				);
				expect(testBuffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
				expect(testBuffer.getValueAtTime(0.011)).to.be.closeTo(1, 0.01);
				expect(testBuffer.getValueAtTime(0.021)).to.be.closeTo(
					0.5,
					0.01
				);
			});
		}

		const allUnits: UnitName[] = [
			"number",
			"decibels",
			"normalRange",
			"audioRange",
			"gain",
			"positive",
			"time",
			"frequency",
			"transportTime",
			"ticks",
			"bpm",
			"degrees",
			"samples",
			"hertz",
		];

		allUnits.forEach((unit) => {
			if (unit === "decibels") {
				testSetValueAtTime(unit, -100, 0, -6);
			} else {
				testSetValueAtTime(unit, 0, 1, 0.5);
			}
		});

		it("asserts a value range", async () => {
			let errored = false;
			try {
				const source = new Gain();
				const param = new Param({
					param: source.gain,
					units: "normalRange",
				});
				param.setValueAtTime(2, 0);
			} catch (e) {
				errored = true;
			}
		});
	});

	["linearRampToValueAtTime", "exponentialRampToValueAtTime"].forEach(
		(method) => {
			context(method, () => {
				function testRampToValueAtTime(
					units: UnitName,
					value0: number,
					value1: number,
					value2: number
				): void {
					it(`can schedule value with units ${units}`, async () => {
						const testBuffer = await Offline(
							(context) => {
								const source = context.createConstantSource();
								source.connect(context.rawContext.destination);
								source.start(0);
								const param = new Param({
									context,
									param: source.offset,
									units,
								});
								param.setValueAtTime(value0, 0);
								param[method](value1, 0.01);
								param[method](value2, 0.02);

								expect(param.getValueAtTime(0)).to.be.closeTo(
									value0,
									0.01
								);
								expect(
									param.getValueAtTime(0.01)
								).to.be.closeTo(value1, 0.01);
								expect(
									param.getValueAtTime(0.02)
								).to.be.closeTo(value2, 0.01);
							},
							0.022,
							1
						);
						expect(testBuffer.getValueAtTime(0)).to.be.closeTo(
							1,
							0.01
						);
						expect(testBuffer.getValueAtTime(0.01)).to.be.closeTo(
							0.7,
							0.01
						);
						expect(testBuffer.getValueAtTime(0.02)).to.be.closeTo(
							0,
							0.01
						);
					});
				}

				const allUnits: UnitName[] = [
					"number",
					"decibels",
					"normalRange",
					"audioRange",
					"gain",
					"positive",
					"time",
					"frequency",
					"transportTime",
					"ticks",
					"bpm",
					"degrees",
					"samples",
					"hertz",
				];

				allUnits.forEach((unit) => {
					if (unit === "decibels") {
						testRampToValueAtTime(unit, 0, -3, -100);
					} else {
						testRampToValueAtTime(unit, 1, 0.7, 0);
					}
				});
			});
		}
	);

	["linearRampTo", "exponentialRampTo", "rampTo", "targetRampTo"].forEach(
		(method) => {
			context(method, () => {
				function testRampToValueAtTime(
					units: UnitName,
					value0: number,
					value1: number,
					value2: number
				): void {
					it(`can schedule value with units ${units}`, async () => {
						const testBuffer = await Offline(
							(context) => {
								const source = context.createConstantSource();
								source.connect(context.rawContext.destination);
								source.start(0);
								const param = new Param({
									context,
									param: source.offset,
									units,
									value: value0,
								});
								param[method](value1, 0.009, 0);
								param[method](value2, 0.01, 0.01);

								expect(param.getValueAtTime(0)).to.be.closeTo(
									value0,
									0.02
								);
								expect(
									param.getValueAtTime(0.01)
								).to.be.closeTo(value1, 0.02);
								if (units !== "decibels") {
									expect(
										param.getValueAtTime(0.025)
									).to.be.closeTo(value2, 0.01);
								}
							},
							0.021,
							1
						);
						// document.body.appendChild(await Plot.signal(testBuffer));
						expect(testBuffer.getValueAtTime(0)).to.be.closeTo(
							1,
							0.01
						);
						expect(testBuffer.getValueAtTime(0.01)).to.be.closeTo(
							0.7,
							0.01
						);
						expect(testBuffer.getValueAtTime(0.02)).to.be.closeTo(
							0,
							0.01
						);
					});
				}

				const allUnits: UnitName[] = [
					"number",
					"decibels",
					"normalRange",
					"audioRange",
					"gain",
					"positive",
					"time",
					"frequency",
					"transportTime",
					"ticks",
					"bpm",
					"degrees",
					"samples",
					"hertz",
				];

				allUnits.forEach((unit) => {
					if (unit === "decibels") {
						testRampToValueAtTime(unit, 0, -3, -100);
					} else {
						testRampToValueAtTime(unit, 1, 0.7, 0);
					}
				});
			});
		}
	);
});
