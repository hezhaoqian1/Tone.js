import { expect } from "chai";

import { BasicTests, testAudioContext } from "../../../test/helper/Basic.js";
import { atTime, Offline } from "../../../test/helper/Offline.js";
import { getAttachedParams } from "../context/Param.js";
import { TickParam } from "./TickParam.js";
import { TickSignal } from "./TickSignal.js";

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

		it("returns the earliest time for a tick held across a zero-BPM plateau", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			param.setValueAtTime(120, 0);
			param.setValueAtTime(0, 1);
			param.setValueAtTime(120, 3);

			expect(param.getTimeOfTick(384)).to.be.closeTo(1, 1e-6);
			expect(param.getDurationOfTicks(192, 0.5)).to.be.closeTo(0.5, 1e-6);
			expect(param.getDurationOfTicks(192, 2)).to.be.closeTo(1.5, 1e-6);
			param.dispose();

			const reverseSubEpsilon = new TickParam({
				context: testAudioContext,
				param: testAudioContext.createOscillator().frequency,
				units: "hertz",
				value: 1,
			});
			reverseSubEpsilon.setValueAtTime(1, 0);
			reverseSubEpsilon.setValueAtTime(0, 1.0000005);
			reverseSubEpsilon.setValueAtTime(2, 1.0);

			const tickTime = reverseSubEpsilon.getTimeOfTick(1.0000005);
			expect(tickTime).to.equal(1.0);
			expect(tickTime).to.be.at.most(
				reverseSubEpsilon.getTimeOfTick(1.0000005 + 1e-8)
			);
			reverseSubEpsilon.dispose();

			const startAtZero = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 0,
			});
			startAtZero.setValueAtTime(0, 0);
			startAtZero.setValueAtTime(120, 0.2);
			expect(startAtZero.getTimeOfTick(0)).to.equal(0);
			startAtZero.dispose();

			const multiSegment = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			multiSegment.setValueAtTime(120, 0);
			multiSegment.linearRampToValueAtTime(0, 1);
			multiSegment.setValueAtTime(0, 2);
			multiSegment.linearRampToValueAtTime(0, 3);
			multiSegment.setValueAtTime(120, 4);
			expect(multiSegment.getTimeOfTick(192)).to.be.closeTo(1, 1e-6);
			expect(multiSegment.getTimeOfTick(384)).to.be.closeTo(4.5, 1e-6);
			multiSegment.dispose();

			const reverseSubEpsilonResume = new TickParam({
				context: testAudioContext,
				param: testAudioContext.createOscillator().frequency,
				units: "hertz",
				value: 1,
			});
			reverseSubEpsilonResume.setValueAtTime(1, 0);
			reverseSubEpsilonResume.setValueAtTime(0, 1.0);
			reverseSubEpsilonResume.setValueAtTime(0, 3.0000005);
			reverseSubEpsilonResume.setValueAtTime(2, 3.0);
			expect(reverseSubEpsilonResume.getTimeOfTick(1.0)).to.equal(1.0);
			reverseSubEpsilonResume.dispose();
		});

		it("fires transport events scheduled at the start of a zero-BPM plateau without delay", async () => {
			const fired: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 1);
				transport.bpm.setValueAtTime(120, 3);
				transport.schedule((time) => {
					fired.push(time);
				}, "2n");
				transport.start(0);
			}, 3.5);
			expect(fired).to.have.lengthOf(1);
			expect(fired[0]).to.be.closeTo(1, 1e-3);
		});

		it("fires tick 0 when transport starts during a zero-BPM plateau or from zero BPM at t=0", async () => {
			const firedMidPlateau: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 1);
				transport.bpm.setValueAtTime(120, 3);
				transport.schedule((time) => {
					firedMidPlateau.push(time);
				}, 0);
				transport.start(1.5);
			}, 3.5);
			expect(firedMidPlateau).to.have.lengthOf(1);
			expect(firedMidPlateau[0]).to.be.closeTo(3, 1e-3);

			const firedAtPlateauStart: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 1);
				transport.bpm.setValueAtTime(120, 3);
				transport.schedule((time) => {
					firedAtPlateauStart.push(time);
				}, 0);
				transport.start(1);
			}, 3.5);
			expect(firedAtPlateauStart).to.have.lengthOf(1);
			expect(firedAtPlateauStart[0]).to.be.closeTo(3, 1e-3);

			const firedFromZeroAtT0: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(0, 0);
				transport.bpm.setValueAtTime(120, 0.2);
				transport.schedule((time) => {
					firedFromZeroAtT0.push(time);
				}, 0);
				transport.start(0);
			}, 0.5);
			expect(firedFromZeroAtT0).to.have.lengthOf(1);
			expect(firedFromZeroAtT0[0]).to.be.closeTo(0.2, 1e-3);

			const firedAtRampStart: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 1);
				transport.bpm.setValueAtTime(0, 2);
				transport.bpm.linearRampToValueAtTime(120, 4);
				transport.schedule((time) => {
					firedAtRampStart.push(time);
				}, 0);
				transport.start(1.5);
			}, 2.5);
			expect(firedAtRampStart).to.have.lengthOf(1);
			expect(firedAtRampStart[0]).to.be.closeTo(2, 1e-3);

			const firedAfterSeek: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 1);
				transport.bpm.setValueAtTime(120, 3);
				transport.schedule((time) => {
					firedAfterSeek.push(time);
				}, "4n");
				transport.start(1.5);
				return atTime(2, () => {
					transport.ticks = 192;
				});
			}, 3.5);
			expect(firedAfterSeek).to.have.lengthOf(1);
			expect(firedAfterSeek[0]).to.be.closeTo(3, 1e-3);

			const firedNever: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(120, 0);
				transport.bpm.setValueAtTime(0, 1);
				transport.schedule((time) => {
					firedNever.push(time);
				}, 0);
				transport.start(1.5);
			}, 2.5);
			expect(firedNever).to.have.lengthOf(0);
		});

		it("validates setTargetAtTime arguments and caps segments for tiny time constants", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			try {
				param.setValueAtTime(240, 2);
				for (const badConstant of [-0.1, NaN, Infinity, 0]) {
					expect(() =>
						param.setTargetAtTime(180, 1, badConstant)
					).to.throw("timeConstant must be a number greater than 0");
				}
				for (const badValue of [-10, NaN, Infinity]) {
					expect(() =>
						param.setTargetAtTime(badValue, 1, 0.5)
					).to.throw();
				}
				for (const badTime of [-1, NaN, Infinity]) {
					expect(() =>
						param.setTargetAtTime(180, badTime, 0.5)
					).to.throw();
				}
				expect(param.getValueAtTime(1)).to.be.closeTo(120, 1e-6);
				expect(param.getValueAtTime(2)).to.be.closeTo(240, 1e-6);

				const boundedHighMult = new TickParam({
					context: testAudioContext,
					maxValue: 300,
					minValue: 40,
					multiplier: 192,
					param: testAudioContext.createOscillator().frequency,
					units: "bpm",
					value: 120,
				});
				try {
					boundedHighMult.setTargetAtTime(180, 1, 0.5);
					expect(boundedHighMult.getValueAtTime(2)).to.be.closeTo(
						171.88,
						0.1
					);
				} finally {
					boundedHighMult.dispose();
				}

				const boundedUnitMult = new TickParam({
					context: testAudioContext,
					maxValue: 200,
					minValue: 40,
					multiplier: 1,
					param: testAudioContext.createOscillator().frequency,
					units: "bpm",
					value: 120,
				});
				try {
					boundedUnitMult.setValueAtTime(180, 2);
					expect(() =>
						boundedUnitMult.setTargetAtTime(500, 1, 0.5)
					).to.throw(RangeError);
					expect(boundedUnitMult.getValueAtTime(1)).to.be.closeTo(
						120,
						1e-6
					);
					expect(boundedUnitMult.getValueAtTime(2)).to.be.closeTo(
						180,
						1e-6
					);
				} finally {
					boundedUnitMult.dispose();
				}

				param.setTargetAtTime(240, 1, 0.005);
				const events = (
					param as unknown as { _events: { length: number } }
				)._events;
				expect(events.length).to.be.at.most(45);
				expect(param.getValueAtTime(1.2)).to.be.closeTo(240, 1e-4);

				const tinyParam = new TickParam({
					context: testAudioContext,
					multiplier: 192,
					param: testAudioContext.createOscillator().frequency,
					units: "bpm",
					value: 120,
				});
				try {
					tinyParam.setTargetAtTime(240, 1, 1e-6);
					const tinyEvents = (
						tinyParam as unknown as { _events: { length: number } }
					)._events;
					expect(tinyEvents.length).to.be.at.most(45);
					expect(tinyParam.getValueAtTime(1.001)).to.be.closeTo(
						240,
						1e-4
					);
					expect(
						tinyParam.getDurationOfTicks(192, 1.5)
					).to.be.closeTo(0.25, 1e-6);

					tinyParam.setTargetAtTime(60, 10, 1e-20);
					expect(tinyParam.getValueAtTime(10)).to.be.closeTo(
						60,
						1e-6
					);
				} finally {
					tinyParam.dispose();
				}
			} finally {
				param.dispose();
			}
		});

		it("validates exponentialRampToValueAtTime atomically, avoids sub-epsilon lookahead, and pins the final timestamp", async () => {
			const param = new TickParam({
				context: testAudioContext,
				param: testAudioContext.createOscillator().frequency,
				units: "hertz",
				value: 1,
			});
			try {
				const events = (
					param as unknown as { _events: { length: number } }
				)._events;
				const initialLength = events.length;
				expect(initialLength).to.equal(1);
				for (const badVal of [-10, NaN, Infinity]) {
					expect(() =>
						param.exponentialRampToValueAtTime(badVal, 2)
					).to.throw();
				}
				for (const badTime of [-1, NaN, Infinity]) {
					expect(() =>
						param.exponentialRampToValueAtTime(4, badTime)
					).to.throw();
				}
				expect(events.length).to.equal(initialLength);

				// Sub-epsilon lookahead must not collapse ramp into a step
				param.setValueAtTime(10, 2);
				param.exponentialRampToValueAtTime(4, 2 - 5e-7);
				expect(param.getValueAtTime(1)).to.be.closeTo(2, 0.05);
			} finally {
				param.dispose();
			}

			// Endpoint pinning: 0.3 -> 0.9 must not overshoot 0.9 and clobber setValueAtTime(1, 0.9)
			const buffer = await Offline((context) => {
				const sig = new TickSignal({
					context,
					value: 1,
				}).toDestination();
				sig.setValueAtTime(1, 0.3);
				sig.exponentialRampToValueAtTime(4, 0.9);
				sig.setValueAtTime(1, 0.9);
			}, 1.0);
			expect(buffer.getValueAtTime(0.95)).to.be.closeTo(1, 0.01);
		});

		it("avoids NaN for infinite queries at 0 frequency and cleared 0-default getTimeOfTick(0), and cleans up on constructor error", () => {
			const param = new TickParam({
				context: testAudioContext,
				multiplier: 192,
				param: testAudioContext.createOscillator().frequency,
				units: "bpm",
				value: 120,
			});
			try {
				param.setValueAtTime(120, 0);
				param.setValueAtTime(0, 1);
				expect(param.getTicksAtTime(Infinity)).to.equal(384);
				expect(param.timeToTicks(Infinity, 0)).to.equal(384);
				expect(param.timeToTicks(Infinity, 2)).to.equal(0);
			} finally {
				param.dispose();
			}

			const zeroDefault = new TickParam({
				context: testAudioContext,
				param: testAudioContext.createDelay().delayTime,
				units: "hertz",
				value: 0,
			});
			try {
				zeroDefault.cancelScheduledValues(0);
				expect(zeroDefault.getTicksAtTime(Infinity)).to.equal(0);
				expect(zeroDefault.getTimeOfTick(0)).to.equal(0);
				expect(zeroDefault.getTimeOfTick(1)).to.equal(Infinity);
			} finally {
				zeroDefault.dispose();
			}

			const nativeParam = testAudioContext.createGain().gain;
			expect(
				() =>
					new TickParam({
						context: testAudioContext,
						multiplier: Infinity,
						param: nativeParam,
						swappable: true,
						units: "bpm",
						value: 120,
					})
			).to.throw();
			expect(getAttachedParams(nativeParam)).to.be.undefined;
		});

		it("keeps post-clear unanchored linear and exponential ramps consistent across queries, integration, resume time, cancelAndHoldAtTime, and audio", async () => {
			let sig!: TickSignal<"hertz">;
			let expSig!: TickSignal<"hertz">;
			const buffer = await Offline(
				(context) => {
					const linearZero = new TickParam({
						context,
						multiplier: 1,
						param: context.createDelay().delayTime,
						units: "hertz",
						value: 0,
					});
					try {
						linearZero.cancelScheduledValues(0);
						linearZero.linearRampToValueAtTime(1, 2);
						expect(linearZero.getValueAtTime(0)).to.equal(0);
						expect(linearZero.getValueAtTime(0.5)).to.equal(0);
						expect(linearZero.getValueAtTime(1)).to.equal(0);
						expect(linearZero.getValueAtTime(2)).to.equal(1);
						expect(linearZero.getTicksAtTime(1)).to.equal(0);
						expect(linearZero.getTicksAtTime(2)).to.equal(0);
						expect(linearZero.getTicksAtTime(3)).to.equal(1);
						expect(linearZero.getTimeOfTick(0.5)).to.be.closeTo(
							2.5,
							1e-6
						);
						expect(linearZero.getResumeTimeAt(0.5)).to.equal(2);

						linearZero.cancelAndHoldAtTime(1);
						expect(linearZero.getValueAtTime(0.5)).to.equal(0);
						expect(linearZero.getValueAtTime(1)).to.equal(0);
						expect(linearZero.getValueAtTime(2)).to.equal(0);
						expect(linearZero.getTicksAtTime(1)).to.equal(0);
						expect(linearZero.getTicksAtTime(2)).to.equal(0);
						expect(linearZero.getTicksAtTime(3)).to.equal(0);
						expect(linearZero.getResumeTimeAt(0.5)).to.equal(
							Infinity
						);
					} finally {
						linearZero.dispose();
					}

					const rampPointZero = new TickParam({
						context,
						multiplier: 1,
						param: context.createDelay().delayTime,
						units: "hertz",
						value: 0,
					});
					try {
						rampPointZero.cancelScheduledValues(0);
						rampPointZero.linearRampToValueAtTime(0.5, 2);
						rampPointZero.setRampPoint(1);
						rampPointZero.linearRampToValueAtTime(1, 2);
						expect(rampPointZero.getValueAtTime(0.5)).to.equal(0);
						expect(rampPointZero.getValueAtTime(1)).to.equal(0);
						expect(rampPointZero.getValueAtTime(1.5)).to.be.closeTo(
							0.5,
							1e-6
						);
						expect(rampPointZero.getValueAtTime(2)).to.equal(1);
						expect(rampPointZero.getTicksAtTime(1)).to.equal(0);
						expect(rampPointZero.getTicksAtTime(1.5)).to.be.closeTo(
							0.125,
							1e-6
						);
						expect(rampPointZero.getTicksAtTime(2)).to.be.closeTo(
							0.5,
							1e-6
						);
						expect(
							rampPointZero.getTimeOfTick(0.125)
						).to.be.closeTo(1.5, 1e-6);
						expect(rampPointZero.getResumeTimeAt(0.5)).to.equal(1);
					} finally {
						rampPointZero.dispose();
					}

					const chainedZero = new TickParam({
						context,
						multiplier: 1,
						param: context.createDelay().delayTime,
						units: "hertz",
						value: 0,
					});
					try {
						chainedZero.cancelScheduledValues(0);
						chainedZero.linearRampToValueAtTime(0.5, 2);
						chainedZero.linearRampToValueAtTime(1, 4);
						expect(chainedZero.getValueAtTime(1)).to.equal(0);
						expect(chainedZero.getValueAtTime(2)).to.equal(0.5);
						expect(chainedZero.getValueAtTime(3)).to.be.closeTo(
							0.75,
							1e-6
						);
						expect(chainedZero.getValueAtTime(4)).to.equal(1);
						expect(chainedZero.getTicksAtTime(2)).to.equal(0);
						expect(chainedZero.getTicksAtTime(3)).to.be.closeTo(
							0.625,
							1e-6
						);
						expect(chainedZero.getTicksAtTime(4)).to.be.closeTo(
							1.5,
							1e-6
						);
						expect(chainedZero.getResumeTimeAt(0.5)).to.equal(2);
					} finally {
						chainedZero.dispose();
					}

					const expZero = new TickParam({
						context,
						multiplier: 1,
						param: context.createDelay().delayTime,
						units: "hertz",
						value: 0,
					});
					try {
						expZero.cancelScheduledValues(0);
						expZero.exponentialRampToValueAtTime(1, 2);
						expect(expZero.getValueAtTime(0)).to.equal(0);
						expect(expZero.getValueAtTime(1)).to.equal(0);
						expect(expZero.getValueAtTime(2)).to.equal(1);
						expect(expZero.getTicksAtTime(1)).to.equal(0);
						expect(expZero.getTicksAtTime(2)).to.equal(0);
						expect(expZero.getTicksAtTime(3)).to.equal(1);
						expect(expZero.getTimeOfTick(0.5)).to.be.closeTo(
							2.5,
							1e-6
						);
						expect(expZero.getResumeTimeAt(0.5)).to.equal(2);

						expZero.cancelAndHoldAtTime(1);
						expect(expZero.getValueAtTime(1)).to.equal(0);
						expect(expZero.getValueAtTime(2)).to.equal(0);
						expect(expZero.getTicksAtTime(3)).to.equal(0);
						expect(expZero.getResumeTimeAt(0.5)).to.equal(Infinity);
					} finally {
						expZero.dispose();
					}

					const validated = new TickParam({
						context,
						multiplier: 1,
						param: context.createDelay().delayTime,
						units: "hertz",
						value: 0,
					});
					try {
						validated.cancelScheduledValues(0);
						expect(() =>
							validated.linearRampToValueAtTime(NaN, 1)
						).to.throw(Error, /linearRampToValueAtTime/);
						expect(() =>
							validated.linearRampToValueAtTime(0.5, NaN)
						).to.throw(Error, /linearRampToValueAtTime/);
						expect(() =>
							validated.linearRampToValueAtTime(0.5, Infinity)
						).to.throw(Error, /linearRampToValueAtTime/);
						expect(() =>
							validated.linearRampToValueAtTime(-1, 1)
						).to.throw(RangeError);
						expect(() =>
							validated.linearRampToValueAtTime(0.5, -1)
						).to.throw(RangeError);
						const events = (
							validated as unknown as {
								_events: { length: number };
							}
						)._events;
						expect(events.length).to.equal(0);
					} finally {
						validated.dispose();
					}

					sig = new TickSignal({
						context,
						units: "hertz",
						value: 1,
					}).toDestination();
					sig.cancelScheduledValues(0);
					sig.linearRampToValueAtTime(4, 0.4);

					expSig = new TickSignal({
						context,
						units: "hertz",
						value: 1,
					});
					expSig.cancelScheduledValues(0);
					expSig.exponentialRampToValueAtTime(4, 0.4);
				},
				0.7,
				1
			);
			expect(sig.getValueAtTime(0.2)).to.equal(1);
			expect(sig.getValueAtTime(0.4)).to.equal(4);
			expect(sig.getTicksAtTime(0.2)).to.be.closeTo(0.2, 1e-6);
			expect(sig.getTicksAtTime(0.4)).to.be.closeTo(0.4, 1e-6);
			expect(sig.getTicksAtTime(0.6)).to.be.closeTo(1.2, 1e-6);
			expect(sig.getTimeOfTick(0.2)).to.be.closeTo(0.2, 1e-6);
			expect(sig.getTimeOfTick(0.8)).to.be.closeTo(0.5, 1e-6);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(4, 0.01);

			expect(expSig.getValueAtTime(0.2)).to.equal(1);
			expect(expSig.getValueAtTime(0.4)).to.equal(4);
			expect(expSig.getTicksAtTime(0.4)).to.be.closeTo(0.4, 1e-6);
		});
	});
});
