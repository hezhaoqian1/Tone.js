import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { Signal } from "../../signal/Signal.js";
import { ToneConstantSource } from "../../signal/ToneConstantSource.js";
import { Context } from "../context/Context.js";
import { TickSignal } from "./TickSignal.js";

describe("TickSignal", () => {
	BasicTests(TickSignal);

	it("can be created and disposed", () => {
		const tickSignal = new TickSignal();
		tickSignal.dispose();
	});

	it("can schedule a change in the future", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(2, 0.2);
		tickSignal.dispose();
	});

	it("can schedule a ramp in the future", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(2, 0);
		tickSignal.linearRampToValueAtTime(0.1, 0.2);
		tickSignal.exponentialRampToValueAtTime(1, 0.4);
		tickSignal.dispose();
	});

	it("calculates the ticks when no changes are scheduled", () => {
		const tickSignal0 = new TickSignal(2);
		expect(tickSignal0.getTicksAtTime(1)).to.be.closeTo(2, 0.01);
		expect(tickSignal0.getTicksAtTime(2)).to.be.closeTo(4, 0.01);
		expect(tickSignal0.getTimeOfTick(4)).to.be.closeTo(2, 0.01);
		tickSignal0.dispose();

		const tickSignal1 = new TickSignal(1);
		expect(tickSignal1.getTicksAtTime(1)).to.be.closeTo(1, 0.01);
		expect(tickSignal1.getTicksAtTime(2)).to.be.closeTo(2, 0.01);
		expect(tickSignal1.getTimeOfTick(2)).to.be.closeTo(2, 0.01);
		tickSignal1.dispose();
	});

	it("calculates the ticks in the future when a setValueAtTime is scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(2, 0.5);
		expect(tickSignal.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTicksAtTime(0.5)).to.be.closeTo(0.5, 0.01);
		expect(tickSignal.getTicksAtTime(0.75)).to.be.closeTo(1, 0.01);
		expect(tickSignal.getTicksAtTime(1)).to.be.closeTo(1.5, 0.01);
		expect(tickSignal.getTimeOfTick(1.5)).to.be.closeTo(1, 0.01);
		tickSignal.dispose();
	});

	it("calculates the ticks in the future when multiple setValueAtTime are scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(2, 1);
		tickSignal.setValueAtTime(4, 2);
		expect(tickSignal.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTicksAtTime(0.5)).to.be.closeTo(0.5, 0.01);
		expect(tickSignal.getTicksAtTime(1)).to.be.closeTo(1, 0.01);
		expect(tickSignal.getTicksAtTime(1.5)).to.be.closeTo(2, 0.01);
		expect(tickSignal.getTicksAtTime(2)).to.be.closeTo(3, 0.01);
		expect(tickSignal.getTicksAtTime(2.5)).to.be.closeTo(5, 0.01);
		expect(tickSignal.getTicksAtTime(3)).to.be.closeTo(7, 0.01);
		expect(tickSignal.getTimeOfTick(7)).to.be.closeTo(3, 0.01);
		tickSignal.dispose();
	});

	it("if ticks are 0, getTicksAtTime will return 0", () => {
		const tickSignal = new TickSignal(0);
		tickSignal.setValueAtTime(0, 1);
		tickSignal.linearRampToValueAtTime(0, 2);
		expect(tickSignal.getTicksAtTime(0)).to.equal(0);
		expect(tickSignal.getTicksAtTime(1)).to.equal(0);
		expect(tickSignal.getTicksAtTime(2)).to.equal(0);
		expect(tickSignal.getTicksAtTime(3)).to.equal(0);
		tickSignal.dispose();
	});

	it("calculates the ticks in the future when a linearRampToValueAtTime is scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(1, 0);
		tickSignal.linearRampToValueAtTime(2, 1);
		expect(tickSignal.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTicksAtTime(0.5)).to.be.closeTo(0.62, 0.01);
		expect(tickSignal.getTicksAtTime(1)).to.be.closeTo(1.5, 0.01);
		expect(tickSignal.getTicksAtTime(2)).to.be.closeTo(3.5, 0.01);
		tickSignal.dispose();
	});

	it("calculates the ticks in the future when multiple linearRampToValueAtTime are scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(1, 0);
		tickSignal.linearRampToValueAtTime(2, 1);
		tickSignal.linearRampToValueAtTime(0, 2);
		expect(tickSignal.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTicksAtTime(0.5)).to.be.closeTo(0.62, 0.01);
		expect(tickSignal.getTicksAtTime(1)).to.be.closeTo(1.5, 0.01);
		expect(tickSignal.getTicksAtTime(2)).to.be.closeTo(2.5, 0.01);
		expect(tickSignal.getTicksAtTime(3)).to.be.closeTo(2.5, 0.01);
		tickSignal.dispose();
	});

	it("calculates the ticks in the future when a exponentialRampToValueAtTime is scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(1, 0);
		tickSignal.exponentialRampToValueAtTime(2, 1);
		expect(tickSignal.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTicksAtTime(0.5)).to.be.closeTo(0.6, 0.01);
		expect(tickSignal.getTicksAtTime(1)).to.be.closeTo(1.5, 0.1);
		expect(tickSignal.getTicksAtTime(2)).to.be.closeTo(3.5, 0.1);
		expect(tickSignal.getTicksAtTime(3)).to.be.closeTo(5.5, 0.1);
		tickSignal.dispose();
	});

	it("calculates the ticks in the future when multiple exponentialRampToValueAtTime are scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(1, 0);
		tickSignal.exponentialRampToValueAtTime(2, 1);
		tickSignal.exponentialRampToValueAtTime(0, 2);
		expect(tickSignal.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTicksAtTime(0.5)).to.be.closeTo(0.6, 0.01);
		expect(tickSignal.getTicksAtTime(1)).to.be.closeTo(1.5, 0.1);
		expect(tickSignal.getTicksAtTime(2)).to.be.closeTo(1.54, 0.1);
		expect(tickSignal.getTicksAtTime(3)).to.be.closeTo(1.54, 0.1);
		tickSignal.dispose();
	});

	it("computes the time of a given tick when setTargetAtTime is scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setTargetAtTime(0.5, 0, 0.1);
		expect(tickSignal.getTimeOfTick(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTimeOfTick(1)).to.be.closeTo(1.89, 0.01);
		expect(tickSignal.getTimeOfTick(2)).to.be.closeTo(3.89, 0.01);
		tickSignal.dispose();
	});

	it("computes the time of a given tick when multiple setTargetAtTime are scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setTargetAtTime(0.5, 0, 0.1);
		tickSignal.setTargetAtTime(2, 1, 1);
		expect(tickSignal.getTimeOfTick(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTimeOfTick(1)).to.be.closeTo(1.5, 0.1);
		expect(tickSignal.getTimeOfTick(2)).to.be.closeTo(2.28, 0.1);
		tickSignal.dispose();
	});

	it("computes the time of a given tick when nothing is scheduled", () => {
		const tickSignal0 = new TickSignal(1);
		expect(tickSignal0.getTimeOfTick(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal0.getTimeOfTick(1)).to.be.closeTo(1, 0.01);
		expect(tickSignal0.getTimeOfTick(2)).to.be.closeTo(2, 0.01);
		expect(tickSignal0.getTimeOfTick(3)).to.be.closeTo(3, 0.01);
		tickSignal0.dispose();

		const tickSignal = new TickSignal(2);
		expect(tickSignal.getTimeOfTick(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTimeOfTick(1)).to.be.closeTo(0.5, 0.01);
		expect(tickSignal.getTimeOfTick(2)).to.be.closeTo(1, 0.01);
		expect(tickSignal.getTimeOfTick(3)).to.be.closeTo(1.5, 0.01);
		tickSignal.dispose();
	});

	it("computes the time of a given tick when setValueAtTime is scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(0.5, 1);
		expect(tickSignal.getTimeOfTick(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTimeOfTick(1)).to.be.closeTo(1, 0.01);
		expect(tickSignal.getTimeOfTick(2)).to.be.closeTo(3, 0.01);
		expect(tickSignal.getTimeOfTick(3)).to.be.closeTo(5, 0.01);
		tickSignal.dispose();
	});

	it("returns Infinity if the tick interval is 0", () => {
		const tickSignal = new TickSignal(0);
		expect(tickSignal.getTimeOfTick(1)).to.equal(Infinity);
		tickSignal.dispose();
	});

	it("computes the time of a given tick when multiple setValueAtTime are scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(0.5, 1);
		tickSignal.setValueAtTime(0, 2);
		expect(tickSignal.getTimeOfTick(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTimeOfTick(1)).to.be.closeTo(1, 0.01);
		expect(tickSignal.getTimeOfTick(1.499)).to.be.closeTo(2, 0.01);
		expect(tickSignal.getTimeOfTick(2)).to.equal(Infinity);
		tickSignal.dispose();
	});

	it("computes the time of a given tick when a linearRampToValueAtTime is scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(1, 0);
		tickSignal.linearRampToValueAtTime(2, 1);
		expect(tickSignal.getTimeOfTick(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTimeOfTick(1)).to.be.closeTo(0.75, 0.1);
		expect(tickSignal.getTimeOfTick(2)).to.be.closeTo(1.25, 0.1);
		expect(tickSignal.getTimeOfTick(3)).to.be.closeTo(1.75, 0.1);
		tickSignal.dispose();
	});

	it("computes the time of a given tick when multiple linearRampToValueAtTime are scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(1, 0);
		tickSignal.linearRampToValueAtTime(2, 1);
		tickSignal.linearRampToValueAtTime(0, 2);
		expect(tickSignal.getTimeOfTick(0)).to.be.closeTo(0, 0.1);
		expect(tickSignal.getTimeOfTick(1)).to.be.closeTo(0.75, 0.1);
		expect(tickSignal.getTimeOfTick(2)).to.be.closeTo(1.25, 0.1);
		expect(tickSignal.getTimeOfTick(3)).to.equal(Infinity);
		tickSignal.dispose();
	});

	it("computes the time of a given tick when a exponentialRampToValueAtTime is scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.exponentialRampToValueAtTime(2, 1);
		expect(tickSignal.getTimeOfTick(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTimeOfTick(2)).to.be.closeTo(1.25, 0.1);
		expect(tickSignal.getTimeOfTick(3)).to.be.closeTo(1.75, 0.1);
		tickSignal.dispose();
	});

	it("computes the time of a given tick when multiple exponentialRampToValueAtTime are scheduled", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(1, 0);
		tickSignal.exponentialRampToValueAtTime(2, 1);
		tickSignal.exponentialRampToValueAtTime(0, 2);
		expect(tickSignal.getTimeOfTick(0)).to.be.closeTo(0, 0.01);
		expect(tickSignal.getTimeOfTick(0.5)).to.be.closeTo(0.5, 0.1);
		expect(tickSignal.getTimeOfTick(1.5)).to.be.closeTo(1, 0.1);
		expect(tickSignal.getTimeOfTick(3)).to.equal(Infinity);
		tickSignal.dispose();
	});

	it("can schedule multiple types of curves", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(1, 0);
		tickSignal.exponentialRampToValueAtTime(4, 1);
		tickSignal.linearRampToValueAtTime(0.2, 2);
		tickSignal.setValueAtTime(2, 3);
		tickSignal.linearRampToValueAtTime(2, 4);
		tickSignal.setTargetAtTime(8, 5, 0.2);

		for (let time = 0; time < 5; time += 0.2) {
			const tick = tickSignal.getTicksAtTime(time);
			expect(tickSignal.getTimeOfTick(tick)).to.be.closeTo(time, 0.1);
		}

		tickSignal.dispose();
	});

	it("can get the duration of a tick at any point in time", () => {
		const tickSignal = new TickSignal(1);
		tickSignal.setValueAtTime(2, 1);
		tickSignal.setValueAtTime(10, 2);
		expect(tickSignal.getDurationOfTicks(1, 0)).to.be.closeTo(1, 0.01);
		expect(tickSignal.getDurationOfTicks(1, 1)).to.be.closeTo(0.5, 0.01);
		expect(tickSignal.getDurationOfTicks(1, 2)).to.be.closeTo(0.1, 0.01);
		expect(tickSignal.getDurationOfTicks(2, 1.5)).to.be.closeTo(0.6, 0.01);
	});

	context("BPM / PPQ", () => {
		it("can be set as PPQ", () => {
			const tickSignal = new TickSignal({
				multiplier: 10,
				units: "bpm",
				value: 120,
			});
			expect(tickSignal.multiplier).to.equal(10);
			expect(tickSignal.getTicksAtTime(1)).to.be.closeTo(20, 0.01);
			expect(tickSignal.getTicksAtTime(2)).to.be.closeTo(40, 0.01);
			expect(tickSignal.getTimeOfTick(40)).to.be.closeTo(2, 0.01);
			tickSignal.dispose();
		});

		it("calculates the ticks in the future when multiple setValueAtTime are scheduled", () => {
			const tickSignal = new TickSignal({
				multiplier: 20,
				units: "bpm",
				value: 60,
			});
			tickSignal.setValueAtTime(120, 1);
			tickSignal.setValueAtTime(180, 2);
			expect(tickSignal.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(tickSignal.getTicksAtTime(0.5)).to.be.closeTo(10, 0.01);
			expect(tickSignal.getTicksAtTime(1)).to.be.closeTo(20, 0.01);
			expect(tickSignal.getTicksAtTime(1.5)).to.be.closeTo(40, 0.01);
			expect(tickSignal.getTicksAtTime(2)).to.be.closeTo(60, 0.01);
			expect(tickSignal.getTicksAtTime(2.5)).to.be.closeTo(90, 0.01);
			expect(tickSignal.getTicksAtTime(3)).to.be.closeTo(120, 0.01);
			expect(tickSignal.getTimeOfTick(120)).to.be.closeTo(3, 0.01);
			tickSignal.dispose();
		});
	});

	it("outputs a signal", async () => {
		const buffer = await Offline((context) => {
			const sched = new TickSignal(1).connect(context.destination);
			sched.linearRampTo(3, 1, 0);
		}, 1.01);
		expect(buffer.getValueAtTime(0)).to.be.closeTo(1, 0.01);
		expect(buffer.getValueAtTime(0.5)).to.be.closeTo(2, 0.01);
		expect(buffer.getValueAtTime(1)).to.be.closeTo(3, 0.01);
	});

	it("outputs a signal with bpm units", async () => {
		const buffer = await Offline((context) => {
			const sched = new TickSignal({
				units: "bpm",
				value: 120,
			}).connect(context.destination);
			sched.linearRampTo(60, 1, 0);
		}, 1.01);
		expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.01);
		expect(buffer.getValueAtTime(0.5)).to.be.closeTo(1.5, 0.01);
		expect(buffer.getValueAtTime(1)).to.be.closeTo(1, 0.01);
	});

	it("outputs a signal with bpm units and a multiplier", async () => {
		const buffer = await Offline((context) => {
			const sched = new TickSignal({
				multiplier: 10,
				units: "bpm",
				value: 60,
			}).connect(context.destination);
			sched.linearRampTo(120, 1, 0);
		}, 1.01);
		expect(buffer.getValueAtTime(0)).to.be.closeTo(10, 0.01);
		expect(buffer.getValueAtTime(0.5)).to.be.closeTo(15, 0.01);
		expect(buffer.getValueAtTime(1)).to.be.closeTo(20, 0.01);
	});

	context("Ticks <-> Time", () => {
		it("converts from time to ticks", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(20);
				expect(tickSignal.ticksToTime(20, 0).valueOf()).to.be.closeTo(
					1,
					0.01
				);
				expect(tickSignal.ticksToTime(10, 0).valueOf()).to.be.closeTo(
					0.5,
					0.01
				);
				expect(tickSignal.ticksToTime(10, 10).valueOf()).to.be.closeTo(
					0.5,
					0.01
				);
				tickSignal.dispose();
			});
		});

		it("converts from time to ticks with a linear ramp on the tempo", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(1);
				tickSignal.linearRampTo(2, 2, 1);
				expect(tickSignal.ticksToTime(1, 0).valueOf()).to.be.closeTo(
					1,
					0.01
				);
				expect(tickSignal.ticksToTime(1, 1).valueOf()).to.be.closeTo(
					0.82,
					0.01
				);
				expect(tickSignal.ticksToTime(2, 0).valueOf()).to.be.closeTo(
					1.82,
					0.01
				);
				expect(tickSignal.ticksToTime(1, 3).valueOf()).to.be.closeTo(
					0.5,
					0.01
				);
				tickSignal.dispose();
			});
		});

		it("converts from time to ticks with a setValueAtTime", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(1);
				tickSignal.setValueAtTime(2, 1);
				expect(tickSignal.ticksToTime(1, 0).valueOf()).to.be.closeTo(
					1,
					0.01
				);
				expect(tickSignal.ticksToTime(1, 1).valueOf()).to.be.closeTo(
					0.5,
					0.01
				);
				expect(tickSignal.ticksToTime(2, 0).valueOf()).to.be.closeTo(
					1.5,
					0.01
				);
				expect(tickSignal.ticksToTime(1, 3).valueOf()).to.be.closeTo(
					0.5,
					0.01
				);
				expect(tickSignal.ticksToTime(1, 0.5).valueOf()).to.be.closeTo(
					0.75,
					0.01
				);
				tickSignal.dispose();
			});
		});

		it("converts from time to ticks with an exponential ramp", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(1);
				tickSignal.exponentialRampTo(2, 1, 1);
				expect(tickSignal.ticksToTime(1, 0).valueOf()).to.be.closeTo(
					1,
					0.01
				);
				expect(tickSignal.ticksToTime(1, 1).valueOf()).to.be.closeTo(
					0.75,
					0.01
				);
				expect(tickSignal.ticksToTime(2, 0).valueOf()).to.be.closeTo(
					1.75,
					0.01
				);
				expect(tickSignal.ticksToTime(1, 3).valueOf()).to.be.closeTo(
					0.5,
					0.01
				);
				tickSignal.dispose();
			});
		});

		it("converts from time to ticks with a setTargetAtTime", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(1);
				tickSignal.setTargetAtTime(2, 1, 1);
				expect(tickSignal.ticksToTime(1, 0).valueOf()).to.be.closeTo(
					1,
					0.01
				);
				expect(tickSignal.ticksToTime(1, 1).valueOf()).to.be.closeTo(
					0.79,
					0.01
				);
				expect(tickSignal.ticksToTime(2, 0).valueOf()).to.be.closeTo(
					1.79,
					0.01
				);
				expect(tickSignal.ticksToTime(1, 3).valueOf()).to.be.closeTo(
					0.61,
					0.01
				);
				tickSignal.dispose();
			});
		});

		it("converts from ticks to time", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(20);
				expect(tickSignal.timeToTicks(1, 0).valueOf()).to.be.closeTo(
					20,
					0.01
				);
				expect(tickSignal.timeToTicks(0.5, 0).valueOf()).to.be.closeTo(
					10,
					0.01
				);
				expect(tickSignal.timeToTicks(0.5, 2).valueOf()).to.be.closeTo(
					10,
					0.01
				);
				tickSignal.dispose();
			});
		});

		it("converts from ticks to time with a setValueAtTime", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(1);
				tickSignal.setValueAtTime(2, 1);
				expect(tickSignal.timeToTicks(1, 0).valueOf()).to.be.closeTo(
					1,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 1).valueOf()).to.be.closeTo(
					2,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 2).valueOf()).to.be.closeTo(
					2,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 0.5).valueOf()).to.be.closeTo(
					1.5,
					0.01
				);
				tickSignal.dispose();
			});
		});

		it("converts from ticks to time with a linear ramp", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(1);
				tickSignal.linearRampTo(2, 1, 1);
				expect(tickSignal.timeToTicks(1, 0).valueOf()).to.be.closeTo(
					1,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 1).valueOf()).to.be.closeTo(
					1.5,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 2).valueOf()).to.be.closeTo(
					2,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 0.5).valueOf()).to.be.closeTo(
					1.12,
					0.01
				);
				tickSignal.dispose();
			});
		});

		it("converts from ticks to time with an exponential ramp", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(1);
				tickSignal.exponentialRampTo(2, 1, 1);
				expect(tickSignal.timeToTicks(1, 0).valueOf()).to.be.closeTo(
					1,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 1).valueOf()).to.be.closeTo(
					1.44,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 2).valueOf()).to.be.closeTo(
					2,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 0.5).valueOf()).to.be.closeTo(
					1.09,
					0.01
				);
				tickSignal.dispose();
			});
		});

		it("converts from ticks to time with a setTargetAtTime", () => {
			return Offline(() => {
				const tickSignal = new TickSignal(1);
				tickSignal.setTargetAtTime(2, 1, 1);
				expect(tickSignal.timeToTicks(1, 0).valueOf()).to.be.closeTo(
					1,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 1).valueOf()).to.be.closeTo(
					1.31,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 2).valueOf()).to.be.closeTo(
					1.63,
					0.01
				);
				expect(tickSignal.timeToTicks(1, 0.5).valueOf()).to.be.closeTo(
					1.07,
					0.01
				);
				tickSignal.dispose();
			});
		});
	});

	context("Suspended AudioContext, range bounds, and overrides", () => {
		it("keeps TickParam swappable onto the live ConstantSourceNode when resumed from a suspended context", async () => {
			const context = new Context();
			let signal: TickSignal<"bpm"> | undefined;
			let modulator: Signal | undefined;
			let modulated: TickSignal<"bpm"> | undefined;
			const origCreate = context.createConstantSource.bind(context);
			const offsetSpies = new Map<AudioParam, sinon.SinonSpy>();
			const createStub = sinon
				.stub(context, "createConstantSource")
				.callsFake(() => {
					const node = origCreate();
					offsetSpies.set(
						node.offset,
						sinon.spy(node.offset, "setValueAtTime")
					);
					return node;
				});
			try {
				expect(context.state).to.equal("suspended");
				signal = new TickSignal({
					context,
					multiplier: 10,
					units: "bpm",
					value: 120,
				});
				signal.setValueAtTime(180, 0);
				// Also verify Transport.bpm initialized while context is suspended
				const transport = context.transport;

				// Also verify a modulator connected while suspended preserves override across resume
				modulated = new TickSignal({
					context,
					multiplier: 10,
					units: "bpm",
					value: 120,
				});
				modulator = new Signal({ context, value: 5 });
				modulator.connect(modulated);

				await context.resume();

				const sigInternals = signal as unknown as {
					_constantSource: { _source?: ConstantSourceNode };
					_param: { _getNativeParam(): AudioParam };
				};
				expect(sigInternals._constantSource._source).to.not.be
					.undefined;
				const sigNative = sigInternals._constantSource._source!.offset;
				expect(
					sigInternals._param._getNativeParam() === sigNative
				).to.equal(true);
				const sigSpy = offsetSpies.get(sigNative)!;
				expect(sigSpy.callCount).to.be.greaterThan(0);
				expect(sigSpy.lastCall.args[0]).to.be.closeTo(30, 1e-6);

				signal.setValueAtTime(240, 0.5);
				expect(sigSpy.lastCall.args[0]).to.be.closeTo(40, 1e-6);
				expect(sigSpy.lastCall.args[1]).to.equal(0.5);

				const bpmInternals = transport.bpm as unknown as {
					_constantSource: { _source?: ConstantSourceNode };
					_param: { _getNativeParam(): AudioParam };
				};
				expect(bpmInternals._constantSource._source).to.not.be
					.undefined;
				const bpmNative = bpmInternals._constantSource._source!.offset;
				expect(
					bpmInternals._param._getNativeParam() === bpmNative
				).to.equal(true);
				const bpmSpy = offsetSpies.get(bpmNative)!;
				expect(bpmSpy.callCount).to.be.greaterThan(0);
				expect(bpmSpy.lastCall.args[0]).to.be.closeTo(384, 1e-6);

				const modInternals = modulated as unknown as {
					_constantSource: { _source?: ConstantSourceNode };
					_param: { _getNativeParam(): AudioParam };
				};
				const modNative = modInternals._constantSource._source!.offset;
				expect(
					modInternals._param._getNativeParam() === modNative
				).to.equal(true);
				expect(modulated.overridden).to.equal(true);
				const modSpy = offsetSpies.get(modNative)!;
				expect(modSpy.lastCall.args[0]).to.equal(0);
				modulator.disconnect(modulated);
				expect(modulated.overridden).to.equal(false);
				expect(modSpy.lastCall.args[0]).to.be.closeTo(20, 1e-6);
			} finally {
				createStub.restore();
				offsetSpies.forEach((spy) => spy.restore());
				modulator?.dispose();
				modulated?.dispose();
				signal?.dispose();
				await context.close();
				context.dispose();
			}
		});

		it("forwards minValue and maxValue and disposes internal ConstantSource on constructor error", async () => {
			const bounded = new TickSignal({
				maxValue: 200,
				minValue: 40,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				expect(bounded.minValue).to.equal(40);
				expect(bounded.maxValue).to.equal(200);
				expect(() => bounded.setValueAtTime(300, 0)).to.throw(
					RangeError
				);
			} finally {
				bounded.dispose();
			}

			const context = new Context();
			const startSpy = sinon.spy(ConstantSourceNode.prototype, "start");
			const disposeSpy = sinon.spy(
				ToneConstantSource.prototype,
				"dispose"
			);
			try {
				expect(
					() =>
						new TickSignal({
							context,
							multiplier: Infinity,
							units: "bpm",
							value: 120,
						})
				).to.throw();
				expect(disposeSpy.callCount).to.equal(1);
				await context.resume();
				expect(startSpy.callCount).to.equal(0);
			} finally {
				startSpy.restore();
				disposeSpy.restore();
				await context.close();
				context.dispose();
			}
		});

		it("ignores scheduled values on an overridden bpm TickSignal", async () => {
			const buffer = await Offline((context) => {
				const bpmSignal = new TickSignal({
					context,
					multiplier: 10,
					units: "bpm",
					value: 120,
				}).toDestination();
				const mod = new Signal({ context, value: 5 });
				mod.connect(bpmSignal);
				bpmSignal.setValueAtTime(180, 0);
			}, 0.05);
			expect(buffer.getValueAtTime(0.02)).to.be.closeTo(5, 0.01);
		});

		it("ramps to and from exact boundary BPM values without RangeError", () => {
			const toMaxExp = new TickSignal({
				maxValue: 220,
				minValue: 40,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				expect(() =>
					toMaxExp.exponentialRampToValueAtTime(220, 1)
				).to.not.throw();
				expect(toMaxExp.getValueAtTime(1)).to.be.closeTo(220, 1e-6);
			} finally {
				toMaxExp.dispose();
			}

			const toMaxTarget = new TickSignal({
				maxValue: 220,
				minValue: 40,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				expect(() =>
					toMaxTarget.setTargetAtTime(220, 0, 0.02)
				).to.not.throw();
				expect(toMaxTarget.getValueAtTime(1)).to.be.closeTo(220, 1e-6);
			} finally {
				toMaxTarget.dispose();
			}

			const fromMinExp = new TickSignal({
				maxValue: 200,
				minValue: 48,
				multiplier: 192,
				units: "bpm",
				value: 48,
			});
			try {
				expect(() =>
					fromMinExp.exponentialRampToValueAtTime(120, 1)
				).to.not.throw();
				expect(fromMinExp.getValueAtTime(0)).to.be.closeTo(48, 1e-6);
				expect(fromMinExp.getValueAtTime(1)).to.be.closeTo(120, 1e-6);
			} finally {
				fromMinExp.dispose();
			}
		});

		it("supports setValueCurveAtTime at exact boundary BPM values and rejects out-of-range curves", () => {
			const bpm = new TickSignal({
				maxValue: 220,
				minValue: 48,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				expect(() =>
					bpm.setValueCurveAtTime([120, 220], 0, 1)
				).to.not.throw();
				expect(bpm.getValueAtTime(0)).to.be.closeTo(120, 1e-6);
				expect(bpm.getValueAtTime(1)).to.be.closeTo(220, 1e-6);

				expect(() =>
					bpm.setValueCurveAtTime([48, 120], 2, 1)
				).to.not.throw();
				expect(bpm.getValueAtTime(2)).to.be.closeTo(48, 1e-6);
				expect(bpm.getValueAtTime(3)).to.be.closeTo(120, 1e-6);

				expect(() =>
					bpm.setValueCurveAtTime([120, 220.0001], 4, 1)
				).to.throw(RangeError);
				expect(() =>
					bpm.setValueCurveAtTime([47.9999, 120], 4, 1)
				).to.throw(RangeError);
			} finally {
				bpm.dispose();
			}
		});

		it("preserves exact boundary BPM values across multiplier changes without throwing or clearing ticks", () => {
			const multipliers = [384, 24, 48, 96, 480, 960, 192];

			const atMax = new TickSignal({
				maxValue: 220,
				minValue: 48,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				atMax.setValueAtTime(220, 0);
				for (const mult of multipliers) {
					expect(() => {
						atMax.multiplier = mult;
					}).to.not.throw();
					expect(atMax.multiplier).to.equal(mult);
					expect(atMax.getValueAtTime(0)).to.be.closeTo(220, 1e-6);
					expect(atMax.getTicksAtTime(1)).to.be.closeTo(
						(220 / 60) * mult,
						1e-6
					);
				}
			} finally {
				atMax.dispose();
			}

			const atMin = new TickSignal({
				maxValue: 220,
				minValue: 48,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				atMin.setValueAtTime(48, 0);
				for (const mult of multipliers) {
					expect(() => {
						atMin.multiplier = mult;
					}).to.not.throw();
					expect(atMin.multiplier).to.equal(mult);
					expect(atMin.getValueAtTime(0)).to.be.closeTo(48, 1e-6);
					expect(atMin.getTicksAtTime(1)).to.be.closeTo(
						(48 / 60) * mult,
						1e-6
					);
				}
			} finally {
				atMin.dispose();
			}
		});

		it("supports targetRampTo, exponentialApproachValueAtTime, and cancelAndHoldAtTime at exact boundary BPM values", () => {
			const atMax = new TickSignal({
				maxValue: 220,
				minValue: 48,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				atMax.setValueAtTime(220, 0);
				expect(() => atMax.targetRampTo(220, 1, 0)).to.not.throw();
				expect(atMax.getValueAtTime(0.9)).to.be.closeTo(220, 1e-6);
				expect(atMax.getValueAtTime(1)).to.be.closeTo(220, 1e-6);

				expect(() =>
					atMax.exponentialApproachValueAtTime(220, 1, 1)
				).to.not.throw();
				expect(atMax.getValueAtTime(2)).to.be.closeTo(220, 1e-6);

				atMax.linearRampToValueAtTime(220, 3);
				expect(() => atMax.cancelAndHoldAtTime(2.5)).to.not.throw();
				expect(atMax.getValueAtTime(2.5)).to.be.closeTo(220, 1e-6);

				expect(() => atMax.targetRampTo(220.0001, 1, 3)).to.throw(
					RangeError
				);
			} finally {
				atMax.dispose();
			}

			const atMin = new TickSignal({
				maxValue: 220,
				minValue: 48,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				atMin.setValueAtTime(48, 0);
				expect(() => atMin.targetRampTo(48, 1, 0)).to.not.throw();
				expect(atMin.getValueAtTime(0.9)).to.be.closeTo(48, 1e-6);
				expect(atMin.getValueAtTime(1)).to.be.closeTo(48, 1e-6);

				expect(() =>
					atMin.exponentialApproachValueAtTime(48, 1, 1)
				).to.not.throw();
				expect(atMin.getValueAtTime(2)).to.be.closeTo(48, 1e-6);

				atMin.linearRampToValueAtTime(48, 3);
				expect(() => atMin.cancelAndHoldAtTime(2.5)).to.not.throw();
				expect(atMin.getValueAtTime(2.5)).to.be.closeTo(48, 1e-6);

				expect(() => atMin.targetRampTo(47.9999, 1, 3)).to.throw(
					RangeError
				);
			} finally {
				atMin.dispose();
			}
		});

		it("supports get/set round-trips at exact boundary BPM values and rejects out-of-range or NaN values", () => {
			const atMax = new TickSignal({
				maxValue: 220,
				minValue: 48,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				atMax.setValueAtTime(220, 0);
				const savedMax = atMax.get();
				atMax.value = 120;
				expect(() => atMax.set(savedMax)).to.not.throw();
				expect(atMax.value).to.be.closeTo(220, 1e-6);
				for (let i = 0; i < 10; i++) {
					atMax.value = atMax.value;
				}
				expect(atMax.value).to.be.closeTo(220, 1e-6);

				expect(() => atMax.setValueAtTime(220.0001, 0)).to.throw(
					RangeError
				);
				expect(() => atMax.setValueAtTime(47.9999, 0)).to.throw(
					RangeError
				);
				expect(() => atMax.setTargetAtTime(NaN, 0, 0.1)).to.throw(
					RangeError
				);
			} finally {
				atMax.dispose();
			}

			const atMin = new TickSignal({
				maxValue: 220,
				minValue: 48,
				multiplier: 192,
				units: "bpm",
				value: 120,
			});
			try {
				atMin.setValueAtTime(48, 0);
				const savedMin = atMin.get();
				atMin.value = 120;
				expect(() => atMin.set(savedMin)).to.not.throw();
				expect(atMin.value).to.be.closeTo(48, 1e-6);
				for (let i = 0; i < 10; i++) {
					atMin.value = atMin.value;
				}
				expect(atMin.value).to.be.closeTo(48, 1e-6);
			} finally {
				atMin.dispose();
			}
		});

		it("disposes ToneConstantSource and does not create a ConstantSourceNode on resume when initial value is out of range", async () => {
			const context = new Context();
			const createSpy = sinon.spy(context, "createConstantSource");
			const disposeSpy = sinon.spy(
				ToneConstantSource.prototype,
				"dispose"
			);
			try {
				expect(context.state).to.equal("suspended");
				expect(
					() =>
						new TickSignal({
							context,
							maxValue: 200,
							minValue: 40,
							multiplier: 192,
							units: "bpm",
							value: 300,
						})
				).to.throw(RangeError);
				expect(disposeSpy.callCount).to.equal(1);
				await context.resume();
				expect(createSpy.callCount).to.equal(0);
			} finally {
				createSpy.restore();
				disposeSpy.restore();
				await context.close();
				context.dispose();
			}
		});
	});
});
