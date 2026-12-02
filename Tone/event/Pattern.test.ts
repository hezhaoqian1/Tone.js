import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { atTime, Offline, whenBetween } from "../../test/helper/Offline.js";
import { Time } from "../core/type/Time.js";
import { Pattern } from "./Pattern.js";

describe("Pattern", () => {
	BasicTests(Pattern);

	context("Constructor", () => {
		it("takes a callback, an array of values and a pattern name", () => {
			return Offline(() => {
				const callback = function () {};
				const pattern = new Pattern(callback, [0, 1, 2, 3], "down");
				expect(pattern.callback).to.equal(callback);
				expect(pattern.values).to.deep.equal([0, 1, 2, 3]);
				expect(pattern.pattern).to.equal("down");
				pattern.dispose();
			});
		});

		it("can be constructed with no arguments", () => {
			return Offline(() => {
				const pattern = new Pattern();
				pattern.dispose();
			});
		});

		it("can pass in arguments in options object", () => {
			return Offline(() => {
				const callback = function () {};
				const pattern = new Pattern({
					callback: callback,
					iterations: 4,
					probability: 0.3,
					interval: "8t",
					values: [1, 2, 3],
					pattern: "upDown",
				});
				expect(pattern.callback).to.equal(callback);
				expect(pattern.interval.valueOf()).to.equal(
					Time("8t").valueOf()
				);
				expect(pattern.iterations).to.equal(4);
				expect(pattern.values).to.deep.equal([1, 2, 3]);
				expect(pattern.probability).to.equal(0.3);
				expect(pattern.pattern).to.equal("upDown");
				pattern.dispose();
			});
		});
	});

	context("Get/Set", () => {
		it("can set values with object", () => {
			return Offline(() => {
				const callback = function () {};
				const pattern = new Pattern();
				pattern.set({
					callback: callback,
					values: ["a", "b", "c"],
				});
				expect(pattern.callback).to.equal(callback);
				expect(pattern.values).to.deep.equal(["a", "b", "c"]);
				pattern.dispose();
			});
		});

		it("can set get a the values as an object", () => {
			return Offline(() => {
				const callback = function () {};
				const pattern = new Pattern({
					callback: callback,
					pattern: "random",
					probability: 0.3,
				});
				const values = pattern.get();
				expect(values.pattern).to.equal("random");
				values.pattern = "upDown";
				expect(values.pattern).to.equal("upDown");
				expect(values.probability).to.equal(0.3);
				pattern.dispose();
			});
		});
	});

	context("Callback", () => {
		it("is invoked after it's started", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const values = ["a", "b", "c"];
				let index = 0;
				const pattern = new Pattern(() => {
					invoked = true;
					expect(pattern.value).to.equal(values[index]);
					expect(pattern.index).to.equal(index);
					index++;
				}, values).start(0);
				transport.start();
			}, 0.2);
			expect(invoked).to.be.true;
		});

		it("passes in the scheduled time and pattern note to the callback", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const startTime = 0.05;
				const pattern = new Pattern(
					(time, note) => {
						expect(time).to.be.a("number");
						expect(time - startTime).to.be.closeTo(0.3, 0.01);
						expect(note).to.be.equal("a");
						expect(pattern.value).to.equal("a");
						expect(pattern.index).to.be.equal(0);
						invoked = true;
					},
					["a"],
					"up"
				);
				transport.start(startTime);
				pattern.start(0.3);
			}, 0.4);
			expect(invoked).to.be.true;
		});

		it("passes in the next note of the pattern", async () => {
			let counter = 0;
			await Offline(({ transport }) => {
				const values = ["a", "b", "c"];
				const pattern = new Pattern(
					(time, note) => {
						expect(note).to.equal(values[counter % 3]);
						expect(pattern.value).to.equal(values[counter % 3]);
						expect(pattern.index).to.be.equal(counter % 3);
						counter++;
					},
					values,
					"up"
				).start(0);
				pattern.interval = "16n";
				transport.start(0);
			}, 0.7);
			expect(counter).to.equal(6);
		});

		it("can modify the pattern type and values", async () => {
			let counter = 0;
			await Offline(({ transport }) => {
				const values = ["a", "b", "c"];
				const pattern = new Pattern(
					(time, note) => {
						expect(note).to.equal(values[counter % 3]);
						expect(pattern.value).to.equal(values[counter % 3]);
						expect(pattern.index).to.be.equal(counter % 3);
						counter++;
					},
					["a"],
					"down"
				).start(0);
				pattern.interval = "16n";
				pattern.pattern = "up";
				pattern.values = values;
				transport.start(0);
			}, 0.7);
			expect(counter).to.equal(6);
		});

		it("does not invoke the callback or advance index when iterations is 0", async () => {
			const received: Array<string | undefined> = [];
			let checkedProgress = false;
			let pattern!: Pattern<string>;
			await Offline(({ transport }) => {
				pattern = new Pattern({
					callback: (_time, note) => {
						received.push(note);
					},
					values: ["C4", "E4", "G4"],
					interval: 0.1,
					iterations: 0,
				}).start(0);
				expect(pattern.iterations).to.equal(0);
				expect(pattern.mute).to.be.false;
				transport.start(0);
				return () => {
					checkedProgress = true;
					expect(pattern.progress).to.equal(0);
				};
			}, 0.4);
			expect(checkedProgress).to.be.true;
			expect(received).to.deep.equal([]);
			expect(pattern.index).to.be.undefined;
			expect(pattern.value).to.be.undefined;
			pattern.dispose();
			expect(pattern.disposed).to.be.true;
		});

		it("starts from the first value when iterations changes from 0 to a positive count", async () => {
			const received: Array<string | undefined> = [];
			let checkedBeforeEnable = false;
			let pattern!: Pattern<string>;
			await Offline(({ transport }) => {
				pattern = new Pattern({
					callback: (_time, note) => {
						received.push(note);
					},
					values: ["C4", "E4", "G4"],
					interval: 0.1,
					iterations: 0,
				}).start(0);
				transport.start(0);
				return atTime(0.05, () => {
					checkedBeforeEnable = true;
					expect(pattern.index).to.be.undefined;
					expect(pattern.value).to.be.undefined;
					pattern.iterations = 3;
				});
			}, 0.4);
			expect(checkedBeforeEnable).to.be.true;
			expect(received).to.deep.equal(["C4", "E4"]);
			expect(pattern.index).to.equal(1);
			expect(pattern.value).to.equal("E4");
		});

		it("stops invoking callbacks and advancing index when iterations is set to 0", async () => {
			const beforeStartReceived: Array<string | undefined> = [];
			const midRunReceived: Array<string | undefined> = [];
			let sawZeroProgress = false;
			let beforeStart!: Pattern<string>;
			let midRun!: Pattern<string>;
			await Offline(({ transport }) => {
				beforeStart = new Pattern({
					callback: (_time, note) => {
						beforeStartReceived.push(note);
					},
					values: ["C4", "E4", "G4"],
					interval: 0.1,
					iterations: 2,
				}).start(0);
				beforeStart.iterations = 0;

				midRun = new Pattern({
					callback: (_time, note) => {
						midRunReceived.push(note);
					},
					values: ["C4", "E4", "G4"],
					interval: 0.1,
					iterations: 3,
				}).start(0);

				transport.start(0);
				return [
					atTime(0.05, () => {
						midRun.iterations = 0;
					}),
					(time) => {
						expect(beforeStart.progress).to.equal(0);
						whenBetween(time, 0.06, 0.4, () => {
							sawZeroProgress = true;
							expect(midRun.progress).to.equal(0);
						});
					},
				];
			}, 0.4);
			expect(beforeStartReceived).to.deep.equal([]);
			expect(beforeStart.index).to.be.undefined;
			expect(beforeStart.value).to.be.undefined;
			expect(midRunReceived).to.deep.equal(["C4"]);
			expect(midRun.index).to.equal(0);
			expect(midRun.value).to.equal("C4");
			expect(sawZeroProgress).to.be.true;
		});
	});
});
