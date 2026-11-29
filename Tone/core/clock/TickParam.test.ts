import { expect } from "chai";

import { BasicTests, testAudioContext } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { TickParam } from "./TickParam.js";

describe("TickParam", () => {
	// sanity checks
	BasicTests(TickParam, {
		context: testAudioContext,
		param: testAudioContext.createOscillator().frequency,
	});

	context("Ramp, step, and out-of-order scheduling precision", () => {
		it("computes exact tick times when a linear ramp ends at the same timestamp as a setValueAtTime step", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			param.setValueAtTime(60, 0);
			param.linearRampToValueAtTime(120, 2);
			param.setValueAtTime(240, 2);

			// [0, 2]: linear 60 -> 120 BPM (1 -> 2 beats/s) => 576 ticks at t = 2
			// [2, ...): constant 240 BPM (4 beats/s = 768 ticks/s)
			expect(param.getTicksAtTime(2)).to.be.closeTo(576, 1e-6);
			expect(param.getTicksAtTime(2.5)).to.be.closeTo(960, 1e-6);
			expect(param.getTimeOfTick(192)).to.be.closeTo(
				2 * (Math.sqrt(2) - 1),
				1e-6
			);
			expect(param.getTimeOfTick(384)).to.be.closeTo(
				2 * (Math.sqrt(3) - 1),
				1e-6
			);
			expect(param.getTimeOfTick(576)).to.be.closeTo(2, 1e-6);
			expect(param.getTimeOfTick(768)).to.be.closeTo(2.25, 1e-6);
			param.dispose();
		});

		it("does not return NaN or -Infinity when a linear ramp resets back to its starting tempo at the ramp end", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			param.setValueAtTime(120, 0);
			param.linearRampToValueAtTime(240, 1);
			param.setValueAtTime(120, 1);

			// [0, 1]: 384 -> 768 ticks/s, total = 576 ticks; tick 192 => t = (-384 + sqrt(384^2 + 2*384*192))/384 = sqrt(2) - 1
			expect(param.getTicksAtTime(1)).to.be.closeTo(576, 1e-6);
			expect(param.getTicksAtTime(2)).to.be.closeTo(960, 1e-6);
			expect(param.getTimeOfTick(192)).to.be.closeTo(
				Math.sqrt(2) - 1,
				1e-6
			);
			expect(param.getTimeOfTick(384)).to.be.closeTo(
				Math.sqrt(3) - 1,
				1e-6
			);
			expect(param.getTimeOfTick(576)).to.be.closeTo(1, 1e-6);
			// Sub-epsilon query right before the ramp+step boundary
			const nearEndTime = 1 - 1e-9;
			const nearEndTicks = param.getTicksAtTime(nearEndTime);
			expect(param.getTimeOfTick(nearEndTicks)).to.be.closeTo(
				nearEndTime,
				1e-7
			);
			param.dispose();
		});

		it("recomputes downstream cumulative ticks on out-of-order insertions", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			param.setValueAtTime(120, 0);
			param.setValueAtTime(180, 2);
			// Out-of-order insertion at t = 1 before t = 2
			param.setValueAtTime(60, 1);

			// [0,1)=384, [1,2)=192 => 576 at t=2, [2,3)=576 => 1152 at t=3
			expect(param.getTicksAtTime(1)).to.be.closeTo(384, 1e-6);
			expect(param.getTicksAtTime(2)).to.be.closeTo(576, 1e-6);
			expect(param.getTicksAtTime(3)).to.be.closeTo(1152, 1e-6);
			expect(param.getTimeOfTick(576)).to.be.closeTo(2, 1e-6);
			expect(param.getTimeOfTick(1152)).to.be.closeTo(3, 1e-6);
			param.dispose();
		});

		it("recomputes downstream ramp ticks when an earlier event is inserted before a linearRamp", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 60,
			});
			param.setValueAtTime(60, 0);
			param.linearRampToValueAtTime(180, 2);
			// Insert step at t = 1: [0,1) constant 60 BPM (192), [1,2] linear 120 -> 180 BPM (480) => 672 at t = 2
			param.setValueAtTime(120, 1);

			expect(param.getTicksAtTime(1)).to.be.closeTo(192, 1e-6);
			expect(param.getTicksAtTime(2)).to.be.closeTo(672, 1e-6);
			expect(param.getTimeOfTick(672)).to.be.closeTo(2, 1e-6);
			param.dispose();
		});

		it("maintains exact cumulative ticks across cancelAndHoldAtTime mid-ramp", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 60,
			});
			param.setValueAtTime(60, 0);
			param.linearRampToValueAtTime(180, 2);
			param.cancelAndHoldAtTime(1);

			// Held at 120 BPM (384 ticks/s) from t = 1; ticks at t = 1 is 0.5*(192+384)*1 = 288
			expect(param.getTicksAtTime(1)).to.be.closeTo(288, 1e-6);
			expect(param.getTicksAtTime(2)).to.be.closeTo(672, 1e-6);
			expect(param.getTimeOfTick(288)).to.be.closeTo(1, 1e-6);
			expect(param.getTimeOfTick(672)).to.be.closeTo(2, 1e-6);
			param.dispose();
		});

		it("handles ramps to/from zero and near-flat slopes without numerical cancellation", () => {
			const fromZero = new TickParam({
				context: testAudioContext,
				param: testAudioContext.createOscillator().frequency,
				units: "hertz",
				value: 0,
			});
			fromZero.linearRampToValueAtTime(2, 1);
			expect(fromZero.getTicksAtTime(1)).to.be.closeTo(1, 1e-6);
			expect(fromZero.getTimeOfTick(0.25)).to.be.closeTo(0.5, 1e-6);
			fromZero.dispose();

			const toZero = new TickParam({
				context: testAudioContext,
				param: testAudioContext.createOscillator().frequency,
				units: "hertz",
				value: 2,
			});
			toZero.linearRampToValueAtTime(0, 1);
			expect(toZero.getTicksAtTime(1)).to.be.closeTo(1, 1e-6);
			expect(toZero.getTimeOfTick(0.75)).to.be.closeTo(0.5, 1e-6);
			expect(toZero.getTimeOfTick(2)).to.equal(Infinity);
			toZero.dispose();

			const flat = new TickParam({
				context: testAudioContext,
				param: testAudioContext.createOscillator().frequency,
				units: "hertz",
				value: 2,
			});
			flat.linearRampToValueAtTime(2 + 1e-10, 1);
			expect(flat.getTimeOfTick(1)).to.be.closeTo(0.5, 1e-6);
			flat.dispose();
		});

		it("handles zero-duration exponentialRampToValueAtTime and rampTo without NaN", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			expect(() =>
				param.exponentialRampToValueAtTime(240, 0)
			).to.not.throw();
			expect(param.getValueAtTime(0)).to.be.closeTo(240, 1e-6);
			expect(param.getTicksAtTime(1)).to.be.closeTo(768, 1e-6);

			expect(() => param.rampTo(120, 0, 1)).to.not.throw();
			expect(param.getValueAtTime(1)).to.be.closeTo(120, 1e-6);
			expect(param.getTicksAtTime(2)).to.be.closeTo(1152, 1e-6);
			param.dispose();
		});

		it("returns 0 from getDurationOfTicks(0, time) when bpm is 0", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			param.setValueAtTime(120, 0);
			param.setValueAtTime(0, 1);

			expect(param.getDurationOfTicks(0, 5)).to.equal(0);
			expect(param.ticksToTime(0, 5)).to.equal(0);
			expect(param.getDurationOfTicks(192, 5)).to.equal(Infinity);

			// Temporary zero-bpm plateau [1, 3) before resuming 120 BPM
			param.setValueAtTime(120, 3);
			expect(param.getDurationOfTicks(0, 2)).to.equal(0);
			expect(param.getDurationOfTicks(192, 2)).to.be.closeTo(1.5, 1e-6);
			param.dispose();
		});

		it("defers tick 0 to exact plateau exit even when start falls within sub-epsilon before resumption", async () => {
			const plateau = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			plateau.setValueAtTime(120, 0);
			plateau.setValueAtTime(0, 1);
			plateau.setValueAtTime(120, 3);
			expect(plateau.getResumeTimeAt(3 - 5e-7)).to.equal(3);
			expect(plateau.getResumeTimeAt(1 - 5e-7)).to.equal(1 - 5e-7);
			plateau.dispose();

			const firedSubEpsilon: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 1);
				transport.bpm.setValueAtTime(120, 3);
				transport.schedule((time) => {
					firedSubEpsilon.push(time);
				}, 0);
				transport.start(3 - 5e-7);
			}, 3.5);
			expect(firedSubEpsilon).to.have.lengthOf(1);
			expect(firedSubEpsilon[0]).to.equal(3);
		});

		it("computes exact zero-BPM plateau exit times via getResumeTimeAt", () => {
			const plateau = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			plateau.setValueAtTime(120, 0);
			plateau.setValueAtTime(0, 1);
			plateau.setValueAtTime(120, 3);
			expect(plateau.getResumeTimeAt(-0.5)).to.equal(0);
			expect(plateau.getResumeTimeAt(0)).to.equal(0);
			expect(plateau.getResumeTimeAt(1)).to.be.closeTo(3, 1e-6);
			expect(plateau.getResumeTimeAt(1.5)).to.be.closeTo(3, 1e-6);
			expect(plateau.getResumeTimeAt(3)).to.be.closeTo(3, 1e-6);
			plateau.dispose();

			const startAtZero = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 0,
			});
			startAtZero.setValueAtTime(0, 0);
			startAtZero.setValueAtTime(120, 0.2);
			expect(startAtZero.getResumeTimeAt(-0.5)).to.be.closeTo(0.2, 1e-6);
			expect(startAtZero.getResumeTimeAt(0)).to.be.closeTo(0.2, 1e-6);
			expect(startAtZero.getResumeTimeAt(0.1)).to.be.closeTo(0.2, 1e-6);
			startAtZero.dispose();

			const staysZero = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			staysZero.setValueAtTime(120, 0);
			staysZero.setValueAtTime(0, 1);
			staysZero.setValueAtTime(120, 3);
			staysZero.setValueAtTime(0, 3);
			expect(staysZero.getResumeTimeAt(1.5)).to.equal(Infinity);
			expect(staysZero.getResumeTimeAt(3 - 5e-7)).to.equal(Infinity);
			expect(staysZero.getResumeTimeAt(3)).to.equal(Infinity);
			staysZero.dispose();

			const reverseSubEpsilonZero = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			reverseSubEpsilonZero.setValueAtTime(120, 0);
			reverseSubEpsilonZero.setValueAtTime(0, 1);
			reverseSubEpsilonZero.setValueAtTime(120, 3);
			reverseSubEpsilonZero.setValueAtTime(0, 3 - 5e-7);
			reverseSubEpsilonZero.setValueAtTime(0, 3 + 2e-7);
			reverseSubEpsilonZero.setValueAtTime(0, 5);
			expect(reverseSubEpsilonZero.getResumeTimeAt(1.5)).to.equal(
				Infinity
			);
			expect(reverseSubEpsilonZero.getResumeTimeAt(3 - 8e-7)).to.equal(
				Infinity
			);
			expect(reverseSubEpsilonZero.getResumeTimeAt(3 - 5e-7)).to.equal(
				Infinity
			);
			expect(reverseSubEpsilonZero.getResumeTimeAt(3 - 2e-7)).to.equal(
				Infinity
			);
			expect(reverseSubEpsilonZero.getResumeTimeAt(3 + 6e-7)).to.equal(
				Infinity
			);
			reverseSubEpsilonZero.dispose();

			const reverseSubEpsilonResume = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			reverseSubEpsilonResume.setValueAtTime(120, 0);
			reverseSubEpsilonResume.setValueAtTime(0, 1);
			reverseSubEpsilonResume.setValueAtTime(120, 3);
			reverseSubEpsilonResume.setValueAtTime(0, 3 - 5e-7);
			reverseSubEpsilonResume.setValueAtTime(120, 3 + 2e-7);
			expect(reverseSubEpsilonResume.getResumeTimeAt(1.5)).to.equal(
				3 + 2e-7
			);
			expect(reverseSubEpsilonResume.getResumeTimeAt(3 - 5e-7)).to.equal(
				3 + 2e-7
			);
			expect(reverseSubEpsilonResume.getResumeTimeAt(3 - 2e-7)).to.equal(
				3 + 2e-7
			);
			reverseSubEpsilonResume.dispose();

			const reverseSubEpsilonPositive = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 0,
			});
			reverseSubEpsilonPositive.setValueAtTime(0, 0);
			reverseSubEpsilonPositive.setValueAtTime(0, 1);
			reverseSubEpsilonPositive.setValueAtTime(0, 3);
			reverseSubEpsilonPositive.setValueAtTime(120, 3 - 6e-7);
			reverseSubEpsilonPositive.setValueAtTime(0, 5);
			reverseSubEpsilonPositive.setValueAtTime(0, 6);
			expect(
				reverseSubEpsilonPositive.getResumeTimeAt(3 + 5e-7)
			).to.equal(3 + 5e-7);
			reverseSubEpsilonPositive.dispose();

			const clearedRampFromZero = new TickParam({
				context: testAudioContext,
				multiplier: 1,
				param: testAudioContext.createDelay().delayTime,
				units: "hertz",
				value: 0,
			});
			clearedRampFromZero.cancelScheduledValues(0);
			clearedRampFromZero.linearRampToValueAtTime(1, 2);
			expect(clearedRampFromZero.getResumeTimeAt(0.5)).to.equal(2);
			clearedRampFromZero.dispose();

			const delayedRamp = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			delayedRamp.setValueAtTime(120, 0);
			delayedRamp.setValueAtTime(0, 1);
			delayedRamp.setValueAtTime(0, 2);
			delayedRamp.linearRampToValueAtTime(120, 4);
			expect(delayedRamp.getResumeTimeAt(1.5)).to.be.closeTo(2, 1e-6);
			expect(delayedRamp.getResumeTimeAt(2 - 5e-7)).to.equal(2);
			expect(delayedRamp.getResumeTimeAt(2)).to.be.closeTo(2, 1e-6);
			delayedRamp.dispose();

			const zeroRampThenPositive = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			zeroRampThenPositive.setValueAtTime(120, 0);
			zeroRampThenPositive.setValueAtTime(0, 1);
			zeroRampThenPositive.linearRampToValueAtTime(0, 2);
			zeroRampThenPositive.linearRampToValueAtTime(120, 4);
			expect(zeroRampThenPositive.getResumeTimeAt(1.5)).to.equal(2);
			expect(zeroRampThenPositive.getResumeTimeAt(2 - 5e-7)).to.equal(2);
			expect(zeroRampThenPositive.getResumeTimeAt(2)).to.equal(2);
			zeroRampThenPositive.dispose();

			const immediateRamp = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 0,
			});
			immediateRamp.linearRampToValueAtTime(120, 2);
			expect(immediateRamp.getResumeTimeAt(0)).to.equal(0);
			immediateRamp.dispose();

			const targetFromZero = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 0,
			});
			targetFromZero.setTargetAtTime(120, 2, 0.5);
			expect(targetFromZero.getResumeTimeAt(0.5)).to.be.closeTo(2, 1e-6);
			targetFromZero.dispose();

			const expFromZero = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 0,
			});
			expFromZero.exponentialRampTo(120, 1, 2);
			expect(expFromZero.getResumeTimeAt(0.5)).to.be.closeTo(2, 1e-6);
			expFromZero.dispose();
		});
	});
});
