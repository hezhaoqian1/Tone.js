import { expect } from "chai";

import { EQ, GT, GTE, LT } from "./Math.js";
import { Timeline } from "./Timeline.js";

interface StateTimelineEvent {
	state: string;
	time: number;
}

interface TimelineNameEvent {
	name: string;
	time: number;
}

interface TimelineValueEvent {
	time: number;
	value: any;
}

describe("Timeline", () => {
	it("can be created and disposed", () => {
		const sched = new Timeline();
		sched.dispose();
	});

	it("accepts events into the timeline", () => {
		const sched = new Timeline<StateTimelineEvent>();
		sched.add({
			state: "A",
			time: 0,
		});
		sched.add({
			state: "B",
			time: 1,
		});
		sched.add({
			state: "C",
			time: 2,
		});
		sched.dispose();
	});

	it("can insert events in the timeline in the right order", () => {
		const sched = new Timeline();
		sched.add({
			time: 0,
		});
		sched.add({
			time: 2,
		});
		sched.add({
			time: 1,
		});
		let index = 0;
		const eventTimes = [0, 1, 2];
		sched.forEach((event) => {
			expect(event.time).to.equal(eventTimes[index++]);
		});
		sched.dispose();
	});

	it("can get the length of the timeline", () => {
		const sched = new Timeline();
		expect(sched.length).to.equal(0);
		sched.add({
			time: 0,
		});
		expect(sched.length).to.equal(1);
		sched.dispose();
	});

	it("can remove items from the timeline", () => {
		const sched = new Timeline();
		const obj = { time: 0 };
		sched.add(obj);
		sched.add({
			time: 2,
		});
		expect(sched.length).to.equal(2);
		sched.remove(obj);
		expect(sched.length).to.equal(1);
		sched.dispose();
	});

	it("has no effect to remove an object which is not there", () => {
		const sched = new Timeline();
		sched.add({
			time: 2,
		});
		sched.remove({ time: 1 });
		expect(sched.length).to.equal(1);
		sched.forEach((event) => {
			sched.remove({ time: 4 });
		});
		expect(sched.length).to.equal(1);
		sched.add({ time: 1 });
		sched.add({ time: 3 });
		sched.remove({ time: 2 });
		expect(sched.length).to.equal(3);
		sched.dispose();
	});

	it("can search for events in the timeline by time", () => {
		const sched = new Timeline();
		sched.add({
			time: 0,
		});
		sched.add({
			time: 2,
		});
		sched.add({
			time: 1,
		});
		// expect(sched._search(0)).to.equal(0);
		// expect(sched._search(0.01)).to.equal(0);
		// expect(sched._search(1)).to.equal(1);
		// expect(sched._search(1.01)).to.equal(1);
		// expect(sched._search(2)).to.equal(2);
		// expect(sched._search(20000)).to.equal(2);
		// expect(sched._search(-1)).to.equal(-1);
		sched.dispose();
	});

	it("can get a previous event", () => {
		const sched = new Timeline();
		const event0 = {
			time: 0,
		};
		const event1 = {
			time: 1,
		};
		sched.add(event0);
		sched.add(event1);
		expect(sched.previousEvent(event1)).to.equal(event0);
		expect(sched.previousEvent(event0)).to.equal(null);
		sched.dispose();
	});

	it("can get the scheduled event at the given time", () => {
		const sched = new Timeline<StateTimelineEvent>();
		sched.add({
			state: "A",
			time: 2,
		});
		sched.add({
			state: "C",
			time: 9.4,
		});
		sched.add({
			state: "B",
			time: 6,
		});
		expect(sched.get(0)).is.null;
		const e1 = sched.get(2);
		const e2 = sched.get(5.9);
		const e3 = sched.get(6.1);
		const e4 = sched.get(12);
		if (e1 && e2 && e3 && e4) {
			expect(e1.state).is.equal("A");
			expect(e2.state).is.equal("A");
			expect(e3.state).is.equal("B");
			expect(e4.state).is.equal("C");
		} else {
			throw new Error("expected 4 events");
		}
		sched.dispose();
	});

	it("puts the second scheduled event after if two events are scheduled at the same time", () => {
		const sched = new Timeline<TimelineNameEvent>();
		sched.add({
			name: "A",
			time: 0,
		});
		sched.add({
			name: "B",
			time: 0,
		});
		const firstEvent0 = sched.get(0);
		if (firstEvent0) {
			expect(firstEvent0.name).is.equal("B");
		}
		sched.add({
			name: "C",
			time: 0,
		});
		const firstEvent1 = sched.get(0);
		if (firstEvent1) {
			expect(firstEvent1.name).is.equal("C");
		}
		sched.dispose();
	});

	it("can the next event after the given time", () => {
		const sched = new Timeline<StateTimelineEvent>();
		expect(sched.getAfter(0)).is.null;
		sched.add({
			state: "A",
			time: 0.1,
		});
		sched.add({
			state: "B",
			time: 1.1,
		});
		sched.add({
			state: "C",
			time: 2.1,
		});
		const firstEvent = sched.getAfter(0);
		const secondEvent = sched.getAfter(1);
		if (firstEvent && secondEvent) {
			expect(firstEvent.state).is.equal("A");
			expect(secondEvent.state).is.equal("B");
		} else {
			throw new Error("should have 2 events");
		}
		expect(sched.getAfter(3)).is.null;
		sched.dispose();
	});

	it("can the event before the event before the given time", () => {
		const sched = new Timeline<StateTimelineEvent>();
		expect(sched.getBefore(0)).is.null;
		sched.add({
			state: "A",
			time: 0.1,
		});
		sched.add({
			state: "B",
			time: 1.1,
		});
		sched.add({
			state: "C",
			time: 2.1,
		});
		expect(sched.getBefore(0)).is.null;
		const firstEvent = sched.getBefore(1.1);
		const secondEvent = sched.getBefore(2.1);
		const thirdEvent = sched.getBefore(3);
		if (firstEvent && secondEvent && thirdEvent) {
			expect(firstEvent.state).is.equal("A");
			expect(secondEvent.state).is.equal("B");
			expect(thirdEvent.state).is.equal("C");
		} else {
			throw new Error("should have 3 events");
		}
		sched.dispose();
	});

	it("can cancel an item", () => {
		const sched = new Timeline();
		sched.add({ time: 3 });
		sched.add({ time: 5 });
		sched.add({ time: 4 });
		sched.add({ time: 8 });
		sched.add({ time: 5 });
		expect(sched.length).to.equal(5);
		sched.cancel(10);
		expect(sched.length).to.equal(5);
		sched.cancel(5);
		expect(sched.length).to.equal(2);
		sched.cancel(3);
		expect(sched.length).to.equal(0);
		sched.dispose();
	});

	it("can cancel items after the given time", () => {
		const sched = new Timeline();
		for (let i = 0; i < 100; i++) {
			sched.add({ time: 100 - i });
		}
		sched.cancel(10);
		expect(sched.length).to.equal(9);
		sched.cancel(5);
		expect(sched.length).to.equal(4);
		sched.cancel(0);
		expect(sched.length).to.equal(0);
		sched.dispose();
	});

	it("can cancel items before the given time", () => {
		const sched = new Timeline();
		for (let i = 0; i < 100; i++) {
			sched.add({ time: i });
		}
		sched.cancelBefore(9);
		expect(sched.length).to.equal(90);
		sched.cancelBefore(10.1);
		expect(sched.length).to.equal(89);
		sched.cancelBefore(100);
		expect(sched.length).to.equal(0);
		sched.dispose();
	});

	it("has no problem with many items", () => {
		const sched = new Timeline();
		for (let i = 0; i < 10000; i++) {
			sched.add({
				time: i,
			});
		}
		for (let j = 0; j < 1000; j++) {
			const val = sched.get(j);
			if (val) {
				expect(val.time).to.equal(j);
			}
		}
		sched.dispose();
	});

	it("enforces increasing time", () => {
		const sched = new Timeline({
			increasing: true,
		});
		expect(() => {
			sched.add({ time: 1 });
			sched.add({ time: 0 });
		}).to.throw(Error);
		sched.dispose();
	});

	it("the same time value is allowed to be added", () => {
		const sched = new Timeline({
			increasing: true,
		});
		sched.add({ time: 1 });
		sched.add({ time: 1 });
		sched.add({ time: 1 });
		sched.dispose();
	});

	it("can constrain the length of the timeline", () => {
		const sched = new Timeline(4);
		for (let i = 0; i < 10000; i++) {
			sched.add({
				time: i,
			});
		}
		expect(sched.length).to.equal(4);
		sched.dispose();
	});

	it("can peek and shift off the first element", () => {
		const timeline = new Timeline<TimelineValueEvent>();
		timeline.add({
			time: 0,
			value: "a",
		});
		timeline.add({
			time: 1,
			value: "b",
		});
		timeline.add({
			time: 2,
			value: "c",
		});
		expect(timeline.length).to.equal(3);
		const peekValue = timeline.peek();
		if (peekValue) {
			expect(peekValue.value).to.equal("a");
		} else {
			throw new Error("should have value");
		}
		expect(timeline.length).to.equal(3);

		const shiftValue = timeline.shift();
		if (shiftValue) {
			expect(shiftValue.value).to.equal("a");
		} else {
			throw new Error("should have value");
		}
		expect(timeline.length).to.equal(2);
		const peekValue2 = timeline.peek();
		if (peekValue2) {
			expect(peekValue2.value).to.equal("b");
		} else {
			throw new Error("should have value");
		}
		const shiftValue2 = timeline.shift();
		if (shiftValue2) {
			expect(shiftValue2.value).to.equal("b");
		} else {
			throw new Error("should have value");
		}
		expect(timeline.length).to.equal(1);
		timeline.dispose();
	});

	context("Iterators", () => {
		it("iterates over all items and returns and item", () => {
			const sched = new Timeline();
			sched.add({ time: 0 });
			sched.add({ time: 0.1 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.3 });
			sched.add({ time: 0.4 });
			let count = 0;
			sched.forEach((event) => {
				expect(event).to.be.an("object");
				count++;
			});
			expect(count).to.equal(5);
			sched.dispose();
		});

		it("iterates over all items before the given time", () => {
			const sched = new Timeline();
			sched.add({ time: 0 });
			sched.add({ time: 0.1 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.3 });
			sched.add({ time: 0.4 });
			let count = 0;
			sched.forEachBefore(0.3, (event) => {
				expect(event).to.be.an("object");
				expect(event.time).to.be.at.most(0.3);
				count++;
			});
			expect(count).to.equal(4);
			sched.dispose();
		});

		it("handles time ranges before the available objects", () => {
			const sched = new Timeline();
			sched.add({ time: 0.1 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.3 });
			sched.add({ time: 0.4 });
			let count = 0;
			sched.forEachBefore(0, () => {
				count++;
			});
			expect(count).to.equal(0);
			sched.dispose();
		});

		it("iterates over all items after the given time", () => {
			const sched = new Timeline();
			sched.add({ time: 0 });
			sched.add({ time: 0.1 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.3 });
			sched.add({ time: 0.4 });
			let count = 0;
			sched.forEachAfter(0.1, (event) => {
				expect(event).to.be.an("object");
				expect(event.time).to.be.above(0.1);
				count++;
			});
			expect(count).to.equal(3);
			sched.dispose();
		});

		it("handles time ranges after the available objects", () => {
			const sched = new Timeline();
			sched.add({ time: 0.1 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.3 });
			sched.add({ time: 0.4 });
			let count = 0;
			sched.forEachAfter(0.5, () => {
				count++;
			});
			expect(count).to.equal(0);
			sched.dispose();
		});

		it("handles time ranges before the first object", () => {
			const sched = new Timeline();
			sched.add({ time: 0.1 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.3 });
			sched.add({ time: 0.4 });
			let count = 0;
			sched.forEachAfter(-Infinity, () => {
				count++;
			});
			expect(count).to.equal(4);
			sched.dispose();
		});

		it("can iterate after inclusive of the item at the given time", () => {
			const sched = new Timeline();
			sched.add({ time: 0.1 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.3 });
			sched.add({ time: 0.4 });
			let count = 0;
			sched.forEachFrom(0.2, () => {
				count++;
			});
			expect(count).to.equal(4);
			count = 0;
			sched.forEachFrom(0.21, () => {
				count++;
			});
			expect(count).to.equal(2);
			count = 0;
			sched.forEachFrom(0, () => {
				count++;
			});
			expect(count).to.equal(5);
			sched.dispose();
		});

		it("iterates over all items at the given time", () => {
			const sched = new Timeline();
			sched.add({ time: 0 });
			sched.add({ time: 0 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.4 });
			let count = 0;
			sched.forEachAtTime(0.1, (event) => {
				count++;
			});
			expect(count).to.equal(0);
			// and with an actual time
			sched.forEachAtTime(0.2, (event) => {
				expect(event.time).to.equal(0.2);
				count++;
			});
			expect(count).to.equal(2);
			sched.dispose();
		});

		it("can remove items during iterations", () => {
			const sched = new Timeline();
			for (let i = 0; i < 1000; i++) {
				sched.add({ time: i });
			}
			sched.forEach((event) => {
				sched.remove(event);
			});
			expect(sched.length).to.equal(0);
			sched.dispose();
		});

		it("can add items during iteration", () => {
			interface AddedInterface {
				time: number;
				added?: boolean;
			}
			const sched = new Timeline<AddedInterface>();
			for (let i = 0; i < 1000; i++) {
				sched.add({ time: i });
			}
			let added = false;
			sched.forEach((event) => {
				if (!added) {
					added = true;
					sched.add({
						added: true,
						time: 10,
					});
				}
			});
			expect(sched.length).to.equal(1001);
			sched.dispose();
		});

		it("can iterate between a time range", () => {
			const sched = new Timeline();
			sched.add({ time: 0.1 });
			sched.add({ time: 0.2 });
			sched.add({ time: 0.3 });
			sched.add({ time: 0.4 });
			let count = 0;
			sched.forEachBetween(0.2, 0.4, (event) => {
				count++;
				expect(event.time).to.be.within(0.2, 0.3);
			});
			expect(count).to.equal(2);
			count = 0;
			sched.forEachBetween(0.21, 0.4, (event) => {
				count++;
				expect(event.time).to.be.within(0.21, 0.3);
			});
			expect(count).to.equal(1);
			count = 0;
			sched.forEachBetween(0.21, 0.39, (event) => {
				count++;
				expect(event.time).to.be.within(0.21, 0.39);
			});
			expect(count).to.equal(1);
			count = 0;
			sched.forEachBetween(0, 0.11, (event) => {
				count++;
				expect(event.time).to.be.within(0, 0.11);
			});
			expect(count).to.equal(1);
			count = 0;
			sched.forEachBetween(0, 0.09, (event) => {
				count++;
				expect(event.time).to.be.within(0, 0.09);
			});
			expect(count).to.equal(0);
			count = 0;
			sched.forEachBetween(0.41, 0.5, (event) => {
				count++;
				expect(event.time).to.be.within(0.41, 0.5);
			});
			expect(count).to.equal(0);
			sched.dispose();
		});

		it("includes every event at the start time and excludes every event at the end time", () => {
			const sched = new Timeline<{ time: number; id: string }>();
			sched.add({ time: 0.1, id: "a" });
			sched.add({ time: 0.2, id: "b" });
			sched.add({ time: 0.2, id: "c" });
			sched.add({ time: 0.3, id: "d" });
			sched.add({ time: 0.3, id: "e" });
			const visited = (start: number, end: number): string[] => {
				const ids: string[] = [];
				sched.forEachBetween(start, end, (event) => ids.push(event.id));
				return ids;
			};
			expect(visited(0.1, 0.2)).to.deep.equal(["a"]);
			expect(visited(0.2, 0.3)).to.deep.equal(["b", "c"]);
			expect(visited(0.3, 0.4)).to.deep.equal(["d", "e"]);
			expect(visited(0.15, 0.25)).to.deep.equal(["b", "c"]);
			sched.dispose();
		});

		it("visits an event added at the boundary after the previous range was iterated", () => {
			// two consecutive ranges [0.1, 0.2) and [0.2, 0.4); an event at 0.2
			// is added between the two iterations, after another event at 0.2
			const sched = new Timeline<{ time: number; id: string }>();
			sched.add({ time: 0.1, id: "a" });
			sched.add({ time: 0.2, id: "b" });
			const ids: string[] = [];
			sched.forEachBetween(0.1, 0.2, (event) => ids.push(event.id));
			sched.add({ time: 0.2, id: "c" });
			sched.forEachBetween(0.2, 0.4, (event) => ids.push(event.id));
			expect(ids).to.deep.equal(["a", "b", "c"]);
			sched.dispose();
		});

		it("includes events within rounding error of the start time", () => {
			// _search compares times with an epsilon; the range bounds must too
			const sched = new Timeline<{ time: number; id: string }>();
			sched.add({ time: 0.1, id: "a" });
			sched.add({ time: 0.2, id: "b" });
			sched.add({ time: 0.2 + 1e-12, id: "c" });
			const ids: string[] = [];
			sched.forEachBetween(0.2, 0.3, (event) => ids.push(event.id));
			expect(ids).to.deep.equal(["b", "c"]);
			sched.dispose();
		});

		it("excludes the end time when the start time is before the first event", () => {
			const sched = new Timeline<{ time: number; id: string }>();
			sched.add({ time: 0.1, id: "a" });
			sched.add({ time: 0.2, id: "b" });
			sched.add({ time: 0.2, id: "c" });
			const ids: string[] = [];
			sched.forEachBetween(0, 0.2, (event) => ids.push(event.id));
			expect(ids).to.deep.equal(["a"]);
			sched.dispose();
		});
	});

	context("Epsilon boundaries and clustered events", () => {
		it("maintains strict trichotomy and symmetry across exact epsilon and IEEE-754 boundaries", () => {
			const pairs: Array<[number, number]> = [
				[0, 1e-6],
				[1e-6, 0],
				[1, 1 + 1e-6],
				[2, 2 + 1e-6],
				[2 + 1e-6, 2],
				[100, 100 + 1e-6],
				[-2, -2 - 1e-6],
				[Infinity, 10],
				[10, Infinity],
				[Infinity, Infinity],
				[-Infinity, -Infinity],
				[Infinity, -Infinity],
				[-Infinity, Infinity],
			];
			for (const [a, b] of pairs) {
				const lt = LT(a, b);
				const eq = EQ(a, b);
				const gt = GT(a, b);
				// Exactly one of LT, EQ, GT must hold
				expect(Number(lt) + Number(eq) + Number(gt)).to.equal(1);
				// Symmetry
				expect(gt).to.equal(LT(b, a));
				expect(eq).to.equal(EQ(b, a));
				expect(GTE(a, b)).to.equal(!lt);
			}
			expect(EQ(Infinity, Infinity)).to.equal(true);
			expect(EQ(-Infinity, -Infinity)).to.equal(true);
			expect(EQ(NaN, NaN)).to.equal(false);
			expect(LT(NaN, 0)).to.equal(false);
			expect(GT(NaN, 0)).to.equal(false);
			expect(GTE(NaN, 0)).to.equal(false);
		});

		it("handles get and add at exact epsilon and 1-ULP boundaries without dropping or reordering events", () => {
			const sched = new Timeline<{ time: number; id: string }>();
			const e0 = { time: 0, id: "zero" };
			const e1 = { time: 1, id: "one" };
			sched.add(e0);
			sched.add(e1);
			expect(sched.get(1e-6)).to.equal(e0);

			const eEps = { time: 1e-6, id: "eps" };
			sched.add(eEps);
			const times: number[] = [];
			sched.forEach((event) => times.push(event.time));
			expect(times).to.deep.equal([0, 1e-6, 1]);

			const e2 = { time: 2, id: "two" };
			const e3 = { time: 3, id: "three" };
			sched.add(e2);
			sched.add(e3);
			expect(sched.get(2 + 1e-6)).to.equal(e2);
			const e2Eps = { time: 2 + 1e-6, id: "two-eps" };
			sched.add(e2Eps);
			const allIds: string[] = [];
			sched.forEach((event) => allIds.push(event.id));
			expect(allIds).to.deep.equal([
				"zero",
				"eps",
				"one",
				"two",
				"two-eps",
				"three",
			]);
			sched.dispose();
		});

		it("removes and finds previousEvent for clustered events within epsilon", () => {
			const sched = new Timeline<{ time: number; id: string }>();
			const e0 = { time: 1.0, id: "e0" };
			const e1 = { time: 1.0 + 4e-7, id: "e1" };
			const e2 = { time: 1.0 + 8e-7, id: "e2" };
			sched.add(e0);
			sched.add(e1);
			sched.add(e2);

			expect(sched.previousEvent(e2)).to.equal(e1);
			expect(sched.previousEvent(e1)).to.equal(e0);
			expect(sched.previousEvent(e0)).to.equal(null);

			sched.remove(e0);
			expect(sched.length).to.equal(2);
			expect(sched.previousEvent(e1)).to.equal(null);
			expect(sched.previousEvent(e2)).to.equal(e1);

			sched.remove(e1);
			expect(sched.length).to.equal(1);
			sched.remove(e2);
			expect(sched.length).to.equal(0);
			sched.dispose();
		});

		it("removes events from chained reverse-order epsilon clusters spanning more than epsilon", () => {
			const sched = new Timeline<{ time: number; id: string }>();
			const e0 = { time: 1.0 + 3.0e-6, id: "e0" };
			const e1 = { time: 1.0 + 2.2e-6, id: "e1" };
			const e2 = { time: 1.0 + 1.5e-6, id: "e2" };
			const e3 = { time: 1.0 + 0.8e-6, id: "e3" };
			const e4 = { time: 1.0, id: "e4" };
			sched.add(e0);
			sched.add(e1);
			sched.add(e2);
			sched.add(e3);
			sched.add(e4);
			// Add trailing events so binary search for e4's time can miss the chain
			for (let t = 2; t <= 6; t++) {
				sched.add({ time: t, id: `t${t}` });
			}
			expect(sched.length).to.equal(10);

			sched.remove(e4);
			expect(sched.length).to.equal(9);
			sched.remove(e0);
			expect(sched.length).to.equal(8);
			sched.remove(e2);
			expect(sched.length).to.equal(7);
			sched.remove(e1);
			expect(sched.length).to.equal(6);
			sched.remove(e3);
			expect(sched.length).to.equal(5);
			sched.dispose();
		});

		it("matches cancel and forEachBetween in forEachFrom within epsilon", () => {
			const sched = new Timeline<{ time: number; id: string }>();
			sched.add({ time: 0.5, id: "before" });
			sched.add({ time: 1.0, id: "at" });
			sched.add({ time: 1.0 - 5e-7, id: "near" });
			sched.add({ time: 2.0, id: "after" });

			const fromIds: string[] = [];
			sched.forEachFrom(1.0 + 1e-12, (event) => fromIds.push(event.id));
			expect(fromIds).to.deep.equal(["at", "near", "after"]);

			sched.cancel(1.0 + 1e-12);
			const remaining: string[] = [];
			sched.forEach((event) => remaining.push(event.id));
			expect(remaining).to.deep.equal(["before"]);
			sched.dispose();
		});
	});
});
