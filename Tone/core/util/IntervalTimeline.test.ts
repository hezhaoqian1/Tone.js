import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { IntervalTimeline, IntervalTimelineEvent } from "./IntervalTimeline.js";

describe("IntervalTimeline", () => {
	BasicTests(IntervalTimeline);

	context("inserting/deleting events", () => {
		it("accepts events into the timeline", () => {
			const sched = new IntervalTimeline();
			sched.add({
				duration: 0.2,
				state: "A",
				time: 0,
			});
			sched.add({
				duration: 0.4,
				state: "B",
				time: 1,
			});
			sched.add({
				duration: 12,
				state: "C",
				time: 2,
			});
			sched.dispose();
		});

		it("computes the length of the timeline correctly after adding events", () => {
			const sched = new IntervalTimeline();
			sched.add({
				duration: 0.2,
				state: "A",
				time: 0,
			});
			sched.add({
				duration: 0.4,
				state: "B",
				time: 1,
			});
			sched.add({
				duration: 12,
				state: "C",
				time: 2,
			});
			expect(sched.length).to.equal(3);
			sched.dispose();
		});

		it("can remove events from the timeline", () => {
			const sched = new IntervalTimeline();

			const ev0 = {
				duration: 0.2,
				time: 0,
			};
			const ev1 = {
				duration: 0.2,
				time: 0.2,
			};
			const ev2 = {
				duration: 0.2,
				time: 0.1,
			};
			sched.add(ev0);
			sched.add(ev1);
			sched.add(ev2);
			expect(sched.length).to.equal(3);
			sched.remove(ev0);
			sched.remove(ev1);
			expect(sched.length).to.equal(1);
			sched.remove(ev2);
			expect(sched.length).to.equal(0);
			sched.dispose();
		});

		it("removing on a null set does nothing", () => {
			const sched = new IntervalTimeline();
			expect(sched.length).to.equal(0);
			// @ts-ignore
			sched.remove({});
			expect(sched.length).to.equal(0);
			sched.dispose();
		});

		it("can add and remove and add again events from the timeline", () => {
			const sched = new IntervalTimeline();

			const ev0 = {
				duration: 0.2,
				time: 0,
			};
			const ev1 = {
				duration: 0.2,
				time: 0.2,
			};
			const ev2 = {
				duration: 0.2,
				time: 0.1,
			};
			sched.add(ev0);
			sched.add(ev1);
			sched.add(ev2);
			expect(sched.length).to.equal(3);
			sched.remove(ev0);
			sched.remove(ev1);
			expect(sched.length).to.equal(1);
			sched.add(ev0);
			sched.add(ev1);
			expect(sched.length).to.equal(3);
			sched.dispose();
		});

		it("throws an error if events do not have both time and duration attributes", () => {
			const sched = new IntervalTimeline();
			expect(() => {
				// @ts-ignore
				sched.add({
					time: 0,
				});
			}).to.throw(Error);
			expect(() => {
				// @ts-ignore
				sched.add({
					duration: 0,
				});
			}).to.throw(Error);
			sched.dispose();
		});
	});

	context("getting events", () => {
		it("returns null when no events are in the timeline", () => {
			const sched = new IntervalTimeline();
			expect(sched.get(3)).to.equal(null);
			sched.dispose();
		});

		it("returns the event which overlaps the given time", () => {
			const sched = new IntervalTimeline();
			sched.add({
				duration: Infinity,
				state: "A",
				time: 0,
			});
			sched.add({
				duration: 0.4,
				state: "B",
				time: 1,
			});
			sched.add({
				duration: 12,
				state: "C",
				time: 2,
			});
			expect(sched.get(0.2)?.state).to.equal("A");
			sched.dispose();
		});

		it("returns events exclusive of the end time", () => {
			const sched = new IntervalTimeline();
			sched.add({
				duration: 1,
				state: "A",
				time: 0,
			});
			expect(sched.get(0.99)?.state).to.equal("A");
			expect(sched.get(1)).to.equal(null);
			sched.dispose();
		});

		it("factors in start position and duration when checking for overlaps", () => {
			const sched = new IntervalTimeline();
			sched.add({
				duration: 0.4,
				time: 0,
			});
			expect(sched.get(0.5)).to.equal(null);
			expect(sched.get(-1)).to.equal(null);
			expect(sched.get(0)).to.not.equal(null);
			expect(sched.get(0.39)).to.not.equal(null);
			sched.dispose();
		});

		it("returns the event whose start is closest to the given time", () => {
			const sched = new IntervalTimeline();
			sched.add({
				duration: Infinity,
				state: "A",
				time: 0,
			});
			sched.add({
				duration: 0.4,
				state: "B",
				time: 0.2,
			});
			sched.add({
				duration: 12,
				state: "C",
				time: 2,
			});
			expect(sched.get(0.2)?.state).to.equal("B");
			sched.dispose();
		});

		it("returns the events correctly after some events are removed", () => {
			const sched = new IntervalTimeline();
			const ev0 = {
				duration: 0.2,
				state: "A",
				time: 0.1,
			};
			const ev1 = {
				duration: 0.3,
				state: "B",
				time: 0.2,
			};
			const ev2 = {
				duration: Infinity,
				state: "C",
				time: 0,
			};
			sched.add(ev0);
			sched.add(ev1);
			sched.add(ev2);
			sched.remove(ev0);
			sched.remove(ev1);
			expect(sched.get(0.2)).to.not.equal(null);
			expect(sched.get(0.2)?.state).to.equal("C");
			sched.dispose();
		});

		it("can handle many items", () => {
			const sched = new IntervalTimeline();
			const len = 5000;
			const events: IntervalTimelineEvent[] = [];
			let duration = 1;
			let time = 0;
			for (let i = 0; i < len; i++) {
				const event = {
					duration,
					time,
				};
				time = (time + 3.1) % 109;
				duration = (duration + 5.7) % 19;
				sched.add(event);
				events.push(event);
			}
			for (let j = 0; j < events.length; j++) {
				const event = events[j];
				const eventVal = sched.get(event.time);
				if (eventVal) {
					expect(eventVal.time).to.equal(event.time);
				}
			}

			for (let k = 0; k < events.length; k++) {
				sched.remove(events[k]);
				expect(sched.length).to.equal(events.length - k - 1);
			}
			sched.dispose();
		});
	});

	context("cancelling", () => {
		it("can cancel items after the given time", () => {
			const sched = new IntervalTimeline();
			for (let i = 5; i < 100; i++) {
				sched.add({
					duration: 10,
					time: i,
				});
			}
			sched.cancel(10);
			expect(sched.length).to.equal(5);
			sched.cancel(0);
			expect(sched.length).to.equal(0);
			sched.dispose();
		});

		it("can cancel items at the given time", () => {
			const sched = new IntervalTimeline();
			sched.add({
				duration: 10,
				time: 0,
			});
			sched.cancel(1);
			expect(sched.length).to.equal(1);
			sched.cancel(0);
			expect(sched.length).to.equal(0);
			sched.dispose();
		});
	});

	context("Iterators", () => {
		it("iterates over all items and returns and item", () => {
			const sched = new IntervalTimeline();
			sched.add({ time: 0, duration: 5 });
			sched.add({ time: 0.1, duration: 5 });
			sched.add({ time: 0.2, duration: 5 });
			sched.add({ time: 0.3, duration: 5 });
			sched.add({ time: 0.4, duration: 5 });
			let count = 0;
			sched.forEach((event) => {
				expect(event).to.be.an("object");
				count++;
			});
			expect(count).to.equal(5);
			sched.dispose();
		});

		it("iterate over null set", () => {
			const sched = new IntervalTimeline();
			let count = 0;
			sched.forEach(() => {
				count++;
			});
			expect(count).to.equal(0);
			sched.dispose();
		});

		it("iterates over all items overlapping the given time", () => {
			const sched = new IntervalTimeline();
			sched.add({ time: 0, duration: 5 });
			sched.add({ time: 0.1, duration: 5 });
			sched.add({ time: 0.2, duration: 5 });
			sched.add({ time: 0.3, duration: 5 });
			sched.add({ time: 0.4, duration: 5 });
			let count = 0;
			sched.forEachAtTime(0.3, (event) => {
				expect(event).to.be.an("object");
				expect(event.time).to.be.at.most(0.3);
				count++;
			});
			expect(count).to.equal(4);
			sched.dispose();
		});

		it("handles time ranges before the available objects", () => {
			const sched = new IntervalTimeline();
			sched.add({ time: 0.1, duration: 5 });
			sched.add({ time: 0.2, duration: 5 });
			sched.add({ time: 0.3, duration: 5 });
			sched.add({ time: 0.4, duration: 5 });
			let count = 0;
			sched.forEachAtTime(0, () => {
				count++;
			});
			expect(count).to.equal(0);
			sched.dispose();
		});

		it("handles time ranges after the available objects", () => {
			const sched = new IntervalTimeline();
			sched.add({ time: 0.1, duration: 5 });
			sched.add({ time: 0.2, duration: 5 });
			sched.add({ time: 0.3, duration: 5 });
			sched.add({ time: 0.4, duration: 5 });
			let count = 0;
			sched.forEachAtTime(5.5, () => {
				count++;
			});
			expect(count).to.equal(0);
			sched.dispose();
		});

		it("iterates over all items after the given time", () => {
			const sched = new IntervalTimeline();
			sched.add({ time: 0.1, duration: 5 });
			sched.add({ time: 0.2, duration: 5 });
			sched.add({ time: 0.3, duration: 5 });
			sched.add({ time: 0.4, duration: 5 });
			let count = 0;
			sched.forEachFrom(0.2, (event) => {
				expect(event).to.be.an("object");
				expect(event.time).to.be.gte(0.2);
				count++;
			});
			expect(count).to.equal(3);
			count = 0;
			sched.forEachFrom(0.35, (event) => {
				expect(event.time).to.be.gte(0.35);
				count++;
			});
			expect(count).to.equal(1);
			sched.dispose();
		});

		it("handles time ranges after the available objects", () => {
			const sched = new IntervalTimeline();
			sched.add({ time: 0.1, duration: 5 });
			sched.add({ time: 0.2, duration: 5 });
			sched.add({ time: 0.3, duration: 5 });
			sched.add({ time: 0.4, duration: 5 });
			let count = 0;
			sched.forEachFrom(0.5, () => {
				count++;
			});
			expect(count).to.equal(0);
			sched.dispose();
		});

		it("iterates over all items", () => {
			const sched = new IntervalTimeline();
			sched.add({ time: 0.1, duration: 5 });
			sched.add({ time: 0.2, duration: 5 });
			sched.add({ time: 0.3, duration: 5 });
			sched.add({ time: 0.4, duration: 5 });
			let count = 0;
			sched.forEach(() => {
				count++;
			});
			expect(count).to.equal(4);
			sched.dispose();
		});

		it("can remove items during forEach iterations", () => {
			const sched = new IntervalTimeline();
			for (let i = 0; i < 1000; i++) {
				sched.add({ time: i, duration: 0.01 });
			}
			sched.forEach((event) => {
				sched.cancel(event.time);
			});
			expect(sched.length).to.equal(0);
			sched.dispose();
		});

		it("can remove items during forEachAtTime iterations", () => {
			const sched = new IntervalTimeline();
			for (let i = 0; i < 1000; i++) {
				sched.add({ time: i, duration: Infinity });
			}
			sched.forEachAtTime(1000, (event) => {
				sched.cancel(event.time);
			});
			expect(sched.length).to.equal(0);
			sched.dispose();
		});

		it("can remove items during forEachFrom iterations", () => {
			const sched = new IntervalTimeline();
			for (let i = 0; i < 1000; i++) {
				sched.add({ time: i, duration: Infinity });
			}
			sched.forEachFrom(0, (event) => {
				sched.remove(event);
			});
			expect(sched.length).to.equal(0);
			sched.dispose();
		});
	});

	context("AVL invariants and edge cases", () => {
		interface IntervalNodeView {
			event: IntervalTimelineEvent | null;
			low: number;
			high: number;
			max: number;
			height: number;
			left: IntervalNodeView | null;
			right: IntervalNodeView | null;
			parent: IntervalNodeView | null;
			getBalance(): number;
		}

		function getRoot(
			timeline: IntervalTimeline
		): IntervalNodeView | null {
			return (
				timeline as unknown as {
					_root: IntervalNodeView | null;
				}
			)._root;
		}

		function assertValidTree(timeline: IntervalTimeline): void {
			const root = getRoot(timeline);
			if (root === null) {
				expect(timeline.length).to.equal(0);
				return;
			}
			expect(root.parent).to.equal(null);

			let count = 0;
			const visit = (
				node: IntervalNodeView,
				minLow: number,
				maxLow: number
			): { height: number; maxHigh: number } => {
				count++;
				expect(node.low).to.be.at.least(minLow);
				expect(node.low).to.be.at.most(maxLow);

				let leftHeight = -1;
				let leftMax = -Infinity;
				if (node.left !== null) {
					expect(node.left.parent).to.equal(node);
					const leftInfo = visit(node.left, minLow, node.low);
					leftHeight = leftInfo.height;
					leftMax = leftInfo.maxHigh;
				}

				let rightHeight = -1;
				let rightMax = -Infinity;
				if (node.right !== null) {
					expect(node.right.parent).to.equal(node);
					const rightInfo = visit(node.right, node.low, maxLow);
					rightHeight = rightInfo.height;
					rightMax = rightInfo.maxHigh;
				}

				const expectedHeight = Math.max(leftHeight, rightHeight) + 1;
				const expectedMax = Math.max(node.high, leftMax, rightMax);
				const expectedBalance = leftHeight - rightHeight;

				expect(node.height).to.equal(expectedHeight);
				expect(node.max).to.equal(expectedMax);
				expect(node.getBalance()).to.equal(expectedBalance);
				expect(Math.abs(expectedBalance)).to.be.at.most(1);

				return { height: expectedHeight, maxHigh: expectedMax };
			};

			visit(root, -Infinity, Infinity);
			expect(count).to.equal(timeline.length);
		}

		function assertMatchesReference(
			timeline: IntervalTimeline,
			reference: IntervalTimelineEvent[],
			queryPoints: number[]
		): void {
			expect(timeline.length).to.equal(reference.length);

			const allActual = new Set<IntervalTimelineEvent>();
			timeline.forEach((ev) => allActual.add(ev));
			expect(allActual.size).to.equal(reference.length);
			for (const ev of reference) {
				expect(allActual.has(ev)).to.equal(true);
			}

			for (const point of queryPoints) {
				const expectedAtTime = reference.filter(
					(ev) => ev.time <= point && ev.time + ev.duration > point
				);
				const actualAtTime = new Set<IntervalTimelineEvent>();
				timeline.forEachAtTime(point, (ev) => actualAtTime.add(ev));
				expect(actualAtTime.size).to.equal(expectedAtTime.length);
				for (const ev of expectedAtTime) {
					expect(actualAtTime.has(ev)).to.equal(true);
				}

				const actualGet = timeline.get(point);
				if (expectedAtTime.length === 0) {
					expect(actualGet).to.equal(null);
				} else {
					const maxLow = expectedAtTime.reduce(
						(acc, ev) => Math.max(acc, ev.time),
						-Infinity
					);
					expect(actualGet).to.not.equal(null);
					expect(actualGet?.time).to.equal(maxLow);
					expect(expectedAtTime.includes(actualGet!)).to.equal(true);
				}

				const expectedFrom = reference.filter((ev) => ev.time >= point);
				const actualFrom = new Set<IntervalTimelineEvent>();
				timeline.forEachFrom(point, (ev) => actualFrom.add(ev));
				expect(actualFrom.size).to.equal(expectedFrom.length);
				for (const ev of expectedFrom) {
					expect(actualFrom.has(ev)).to.equal(true);
				}
			}
		}

		it("can remove and cancel 0-duration events including duplicates at the same time", () => {
			const sched = new IntervalTimeline();
			const zeroA = { time: 2, duration: 0, label: "zeroA" };
			const zeroB = { time: 2, duration: 0, label: "zeroB" };
			const zeroC = { time: 5, duration: 0, label: "zeroC" };
			const positive = { time: 2, duration: 4, label: "pos" };

			sched.add(zeroA);
			sched.add(zeroB);
			sched.add(positive);
			sched.add(zeroC);
			assertValidTree(sched);

			// Half-open [low, high) semantics still exclude 0-duration events from get/forEachAtTime
			expect(sched.get(2)).to.equal(positive);
			const atTwo: IntervalTimelineEvent[] = [];
			sched.forEachAtTime(2, (ev) => atTwo.push(ev));
			expect(atTwo).to.deep.equal([positive]);

			// Removing individual 0-duration events decrements length and removes exact references
			sched.remove(zeroA);
			expect(sched.length).to.equal(3);
			assertValidTree(sched);

			sched.remove(zeroB);
			expect(sched.length).to.equal(2);
			assertValidTree(sched);

			// Removing an already-removed 0-duration event is a no-op
			sched.remove(zeroA);
			expect(sched.length).to.equal(2);
			assertValidTree(sched);

			// Cancelling removes remaining 0-duration events at or after the cutoff
			sched.cancel(5);
			expect(sched.length).to.equal(1);
			assertValidTree(sched);

			sched.cancel(0);
			expect(sched.length).to.equal(0);
			assertValidTree(sched);
			sched.dispose();
		});

		it("maintains AVL balance and max invariants on LR and RL double rotations", () => {
			// Classic LR case at root (30 -> 10 -> 20) plus deeper LR/RL subtrees
			const lrTimeline = new IntervalTimeline();
			const lrTimes = [30, 10, 20, 5, 8, 25, 22, 15, 18, 12, 14];
			lrTimes.forEach((time, idx) => {
				lrTimeline.add({ time, duration: (idx + 1) * 3 });
				assertValidTree(lrTimeline);
			});

			// Classic RL case at root (10 -> 30 -> 20) plus deeper RL/LR subtrees
			const rlTimeline = new IntervalTimeline();
			const rlTimes = [10, 30, 20, 35, 32, 15, 18, 25, 22, 28, 26];
			rlTimes.forEach((time, idx) => {
				rlTimeline.add({ time, duration: (idx + 1) * 4 });
				assertValidTree(rlTimeline);
			});

			lrTimeline.dispose();
			rlTimeline.dispose();
		});

		it("updates ancestor heights, max bounds, and balance across deletions and matches brute-force queries", () => {
			const sched = new IntervalTimeline();
			const reference: IntervalTimelineEvent[] = [];

			// Deterministic LCG for reproducible stress testing
			let seed = 1337;
			const nextRand = (): number => {
				seed = (seed * 1664525 + 1013904223) >>> 0;
				return seed / 0x100000000;
			};

			// Insert varied intervals: duplicates, 0-duration, long spans, and Infinity
			for (let i = 0; i < 160; i++) {
				const time = Math.floor(nextRand() * 40);
				let duration: number;
				if (i % 15 === 0) {
					duration = 0;
				} else if (i % 23 === 0) {
					duration = Infinity;
				} else if (i % 11 === 0) {
					duration = 100 + Math.floor(nextRand() * 50);
				} else {
					duration = 1 + Math.floor(nextRand() * 12);
				}
				const ev: IntervalTimelineEvent = { time, duration, id: i };
				sched.add(ev);
				reference.push(ev);
				assertValidTree(sched);
			}

			const queryPoints = [
				-5, 0, 1, 5, 10, 15, 20, 25, 30, 39, 40, 50, 120, 200,
			];
			assertMatchesReference(sched, reference, queryPoints);

			// Delete events holding the largest max endpoints first, then root nodes,
			// then remaining events in pseudo-random order to hit all 2-child & rebalance paths.
			const deleteEvent = (target: IntervalTimelineEvent): void => {
				sched.remove(target);
				const idx = reference.indexOf(target);
				expect(idx).to.not.equal(-1);
				reference.splice(idx, 1);
				assertValidTree(sched);
			};

			// 1. Delete all Infinity and very-long-duration max holders
			const maxHolders = reference
				.filter((ev) => ev.time + ev.duration >= 100)
				.slice();
			for (const ev of maxHolders) {
				deleteEvent(ev);
			}
			assertMatchesReference(sched, reference, queryPoints);

			// 2. Repeatedly delete the current root node (exercises 2-child root replacement)
			for (let i = 0; i < 25 && reference.length > 0; i++) {
				const rootEvent = getRoot(sched)?.event;
				expect(rootEvent).to.not.equal(null);
				deleteEvent(rootEvent!);
				if (i % 5 === 0) {
					assertMatchesReference(sched, reference, queryPoints);
				}
			}

			// 3. Delete all remaining events in shuffled order
			while (reference.length > 0) {
				const pick = Math.floor(nextRand() * reference.length);
				deleteEvent(reference[pick]);
				if (reference.length % 20 === 0) {
					assertMatchesReference(sched, reference, queryPoints);
				}
			}

			assertMatchesReference(sched, reference, queryPoints);
			expect(sched.length).to.equal(0);
			sched.dispose();
		});

		it("disposes every node in the tree and resets length", () => {
			const sched = new IntervalTimeline();
			for (let i = 0; i < 15; i++) {
				sched.add({ time: i, duration: 2 });
			}
			const nodes: IntervalNodeView[] = [];
			const collect = (node: IntervalNodeView | null): void => {
				if (node !== null) {
					nodes.push(node);
					collect(node.left);
					collect(node.right);
				}
			};
			collect(getRoot(sched));
			expect(nodes.length).to.equal(15);

			sched.dispose();
			expect(sched.length).to.equal(0);
			expect(getRoot(sched)).to.equal(null);
			for (const node of nodes) {
				expect(node.event).to.equal(null);
				expect(node.left).to.equal(null);
				expect(node.right).to.equal(null);
				expect(node.parent).to.equal(null);
			}
		});
	});
});
