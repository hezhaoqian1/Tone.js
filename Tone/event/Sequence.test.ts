import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { Time } from "../core/type/Time.js";
import { noOp } from "../core/util/Interface.js";
import { Sequence } from "./Sequence.js";

describe("Sequence", () => {
	BasicTests(Sequence);

	context("Constructor", () => {
		it("takes a callback and a sequence of values", async () => {
			await Offline(() => {
				const callback = noOp;
				const seq = new Sequence(callback, [0, 1, 2]);
				expect(seq.callback).to.equal(callback);
				expect(seq.length).to.equal(3);
				seq.dispose();
			});
		});

		it("takes a callback and a sequence of values and a subdivision", async () => {
			await Offline(() => {
				const callback = noOp;
				const seq = new Sequence(callback, [0, 1, 2], "2n");
				expect(seq.callback).to.equal(callback);
				expect(seq.subdivision).to.equal(Time("2n").valueOf());
				expect(seq.length).to.equal(3);
				seq.dispose();
			});
		});

		it("can be constructed with no arguments", async () => {
			await Offline(() => {
				const seq = new Sequence();
				expect(seq.length).to.equal(0);
				seq.dispose();
			});
		});

		it("can pass in arguments in options object", async () => {
			await Offline(() => {
				const callback = noOp;
				const seq = new Sequence({
					callback,
					events: [0, 1, 2],
					humanize: true,
					loop: true,
					loopEnd: 2,
					probability: 0.3,
				});
				expect(seq.callback).to.equal(callback);
				expect(seq.length).to.equal(3);
				expect(seq.loop).to.be.true;
				expect(seq.loopEnd).to.equal(2);
				expect(seq.probability).to.equal(0.3);
				expect(seq.humanize).to.be.true;
				seq.dispose();
			});
		});

		it("loops by default with the loopEnd as the duration of the loop", async () => {
			const values: number[] = [];
			await Offline(({ transport }) => {
				const seq = new Sequence(
					(_, value) => {
						values.push(value);
					},
					[0, 1, 2, 3],
					"8n"
				).start(0);
				expect(seq.loop).to.be.true;
				expect(seq.length).to.equal(4);
				transport.start(0);
			}, 2);
			expect(values).to.deep.equal([0, 1, 2, 3, 0, 1, 2, 3]);
		});
	});

	context("Adding / Removing / Getting Events", () => {
		it("can add an event using the index", async () => {
			await Offline(() => {
				const seq = new Sequence();
				seq.events[0] = 0;
				expect(seq.length).to.equal(1);
				seq.events[1] = 1;
				expect(seq.length).to.equal(2);
				seq.dispose();
			});
		});

		it("can add a subsequence", async () => {
			await Offline(() => {
				const seq = new Sequence();
				seq.events = [[0, 1, 2]];
				expect(seq.length).to.equal(3);
				seq.dispose();
			});
		});

		it("can retrieve an event using the index", async () => {
			await Offline(() => {
				const seq = new Sequence(noOp, [0, 1, 2]);
				expect(seq.length).to.equal(3);
				expect(seq.events[0]).to.equal(0);
				expect(seq.events[1]).to.equal(1);
				expect(seq.events[2]).to.equal(2);
				expect(seq.events[3]).to.be.undefined;
				seq.dispose();
			});
		});

		it("can set the value of an existing event with an index", async () => {
			await Offline(() => {
				const seq = new Sequence(noOp, [0, 1, 2]);
				expect(seq.length).to.equal(3);
				expect(seq.events[0]).to.equal(0);
				seq.events[0] = 1;
				expect(seq.events[0]).to.equal(1);
				seq.dispose();
			});
		});

		it("can remove an event by index", async () => {
			await Offline(() => {
				const seq = new Sequence(noOp, [0, 1, 2]);
				expect(seq.length).to.equal(3);
				seq.events.splice(0, 1);
				expect(seq.length).to.equal(2);
				seq.dispose();
			});
		});

		it("can add a subsequence and remove the entire subsequence", async () => {
			await Offline(() => {
				const seq = new Sequence(noOp, [0, 1, 2]);
				expect(seq.length).to.equal(3);
				seq.events.shift();
				seq.events[0] = [1, 2];
				expect(seq.length).to.equal(3);
				expect(seq.events[0][0]).to.equal(1);
				expect(seq.events[0][1]).to.equal(2);
				seq.events.shift();
				expect(seq.length).to.equal(1);
				expect(seq.events[0]).to.equal(2);
				seq.events[0] = 4;
				expect(seq.events[0]).to.equal(4);
				seq.dispose();
			});
		});

		it("can remove all of the events", async () => {
			await Offline(() => {
				const seq = new Sequence(noOp, [0, 1, 2, 3, 4, 5]);
				expect(seq.length).to.equal(6);
				seq.clear();
				expect(seq.length).to.equal(0);
				seq.dispose();
			});
		});

		it("clears events array and prevents callbacks from firing", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const seq = new Sequence<string>(
					(time, value) => {
						calls.push([time, value]);
					},
					["C4", "E4", "G4"],
					"8n"
				).start(0);
				seq.clear();
				expect(seq.events).to.deep.equal([]);
				expect(seq.events.length).to.equal(0);
				expect(seq.length).to.equal(0);
				transport.start(0);
			}, 0.8);
			expect(calls).to.deep.equal([]);
		});

		it("does not resurrect cleared notes on index assignment after clear", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const seq = new Sequence<string>(
					(time, value) => {
						calls.push([time, value]);
					},
					["C4", "E4", "G4"],
					"8n"
				).start(0);
				seq.clear();
				seq.events[0] = "A4";
				expect(seq.events).to.deep.equal(["A4"]);
				expect(seq.length).to.equal(1);
				transport.start(0);
			}, 0.65);

			const expected: Array<[number, string]> = [
				[0, "A4"],
				[0.25, "A4"],
				[0.5, "A4"],
			];
			expect(calls.length).to.equal(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(calls[i][1]).to.equal(expected[i][1]);
				expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
			}
		});

		it("does not resurrect cleared notes on push after clear", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const seq = new Sequence<string>(
					(time, value) => {
						calls.push([time, value]);
					},
					["C4", "E4", "G4"],
					"8n"
				).start(0);
				seq.clear();
				seq.events.push("A4");
				expect(seq.events).to.deep.equal(["A4"]);
				expect(seq.length).to.equal(1);
				transport.start(0);
			}, 0.65);

			const expected: Array<[number, string]> = [
				[0, "A4"],
				[0.25, "A4"],
				[0.5, "A4"],
			];
			expect(calls.length).to.equal(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(calls[i][1]).to.equal(expected[i][1]);
				expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
			}
		});

		it("clears nested sub-array events without resurrecting nested notes", async () => {
			const source = ["C4", ["E4", "G4"], "B4"];
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const seq = new Sequence<string>(
					(time, value) => {
						calls.push([time, value]);
					},
					source,
					"8n"
				).start(0);
				expect(seq.length).to.equal(4);
				seq.clear();
				expect(seq.events).to.deep.equal([]);
				expect(seq.length).to.equal(0);
				seq.events.push(["D4", "F4"]);
				expect(seq.events).to.deep.equal([["D4", "F4"]]);
				expect(seq.length).to.equal(2);
				seq.loop = false;
				transport.start(0);
			}, 0.65);

			expect(source).to.deep.equal(["C4", ["E4", "G4"], "B4"]);
			const expected: Array<[number, string]> = [
				[0, "D4"],
				[0.125, "F4"],
			];
			expect(calls.length).to.equal(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(calls[i][1]).to.equal(expected[i][1]);
				expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
			}
		});

		it("preserves explicit loopEnd across clear and subsequent mutations", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const seq = new Sequence<string>({
					callback(time, value): void {
						calls.push([time, value]);
					},
					events: ["C4", "E4", "G4"],
					loop: true,
					loopEnd: 4,
					subdivision: "8n",
				}).start(0);
				seq.clear();
				expect(seq.loopEnd).to.equal(4);
				expect(seq.events).to.deep.equal([]);
				expect(seq.length).to.equal(0);
				seq.events[0] = "A4";
				expect(seq.loopEnd).to.equal(4);
				expect(seq.events).to.deep.equal(["A4"]);
				expect(seq.length).to.equal(1);
				transport.start(0);
			}, 1.35);

			const expected: Array<[number, string]> = [
				[0, "A4"],
				[1, "A4"],
			];
			expect(calls.length).to.equal(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(calls[i][1]).to.equal(expected[i][1]);
				expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
			}
		});

		it("replaces events via setter and disposes cleanly after clear", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const seq = new Sequence<string>(
					(time, value) => {
						calls.push([time, value]);
					},
					["C4", "E4", "G4"],
					"8n"
				).start(0);
				seq.events = ["D4", "F4"];
				expect(seq.events).to.deep.equal(["D4", "F4"]);
				expect(seq.length).to.equal(2);
				transport.start(0);
			}, 0.9);

			const expected: Array<[number, string]> = [
				[0, "D4"],
				[0.25, "F4"],
				[0.5, "D4"],
				[0.75, "F4"],
			];
			expect(calls.length).to.equal(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(calls[i][1]).to.equal(expected[i][1]);
				expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
			}

			await Offline(() => {
				const seq = new Sequence<string>(
					noOp,
					["C4", ["E4", "G4"], "B4"],
					"8n"
				);
				seq.clear();
				expect(seq.events).to.deep.equal([]);
				expect(seq.length).to.equal(0);
				seq.dispose();
				expect(seq.disposed).to.be.true;
			});
		});
	});
	context("Sequence callback", () => {
		it("invokes the callback after it's started", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const seq = new Sequence(() => {
					seq.dispose();
					invoked = true;
				}, [0, 1]).start(0);
				transport.start();
			}, 0.1);
			expect(invoked).to.be.true;
		});

		it("can be scheduled to stop", async () => {
			let invoked = 0;
			await Offline(({ transport }) => {
				const seq = new Sequence(
					() => {
						invoked++;
					},
					[0, 1],
					0.1
				)
					.start(0)
					.stop(0.5);
				transport.start();
			}, 1);
			expect(invoked).to.equal(6);
		});

		it("passes in the scheduled time to the callback", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const now = 0.1;
				const seq = new Sequence(
					(time) => {
						expect(time).to.be.a("number");
						expect(time - now).to.be.closeTo(0.3, 0.01);
						seq.dispose();
						invoked = true;
					},
					[0.5]
				);
				seq.start(0.3);
				transport.start(now);
			}, 0.5);
			expect(invoked).to.be.true;
		});

		it("passes in the value to the callback", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const seq = new Sequence(
					(time, thing) => {
						expect(time).to.be.a("number");
						expect(thing).to.equal("thing");
						seq.dispose();
						invoked = true;
					},
					["thing"]
				).start();
				transport.start();
			}, 0.1);
			expect(invoked).to.be.true;
		});

		it("invokes the scheduled events in the right order", async () => {
			let count = 0;
			await Offline(({ transport }) => {
				const seq = new Sequence(
					(time, value) => {
						expect(value).to.equal(count);
						count++;
					},
					[0, [1, 2], [3, 4]],
					"16n"
				).start();
				seq.loop = false;
				transport.start(0);
			}, 0.5);
			expect(count).to.equal(5);
		});

		it("invokes the scheduled events at the correct times", async () => {
			let count = 0;
			await Offline(({ transport }) => {
				const eighth = transport.toSeconds("8n");
				const times = [
					0,
					eighth,
					eighth * 1.5,
					eighth * 2,
					eighth * (2 + 1 / 3),
					eighth * (2 + 2 / 3),
				];
				const seq = new Sequence(
					(time) => {
						expect(time).to.be.closeTo(times[count], 0.01);
						count++;
					},
					[0, [1, 2], [3, 4, 5]],
					"8n"
				).start(0);
				seq.loop = false;
				transport.start(0);
			}, 0.8);
			expect(count).to.equal(6);
		});

		it("can schedule rests using 'null'", async () => {
			let count = 0;
			await Offline(({ transport }) => {
				const eighth = transport.toSeconds("8n");
				const times = [0, eighth * 2.5];
				const seq = new Sequence(
					(time, value) => {
						expect(time).to.be.closeTo(times[count], 0.01);
						count++;
					},
					[0, null, [null, 1]],
					"8n"
				).start(0);
				seq.loop = false;
				transport.start(0);
			}, 0.8);
			expect(count).to.equal(2);
		});

		it("can schedule triple nested arrays", async () => {
			let count = 0;
			await Offline(({ transport }) => {
				const eighth = transport.toSeconds("8n");
				const times = [0, eighth, eighth * 1.5, eighth * 1.75];
				const seq = new Sequence(
					(time) => {
						expect(time).to.be.closeTo(times[count], 0.01);
						count++;
					},
					[0, [1, [2, 3]]],
					"8n"
				).start(0);
				seq.loop = false;
				transport.start(0);
			}, 0.7);
			expect(count).to.equal(4);
		});

		it("starts an event added after the seq was started", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const seq = new Sequence({
					callback(time, value): void {
						if (value === 1) {
							seq.dispose();
							invoked = true;
						}
					},
					events: [[0, 2]],
				}).start(0);
				transport.start();

				return atTime(0.1, () => {
					seq.events[1] = 1;
				});
			}, 0.5);
			expect(invoked).to.be.true;
		});

		it("can mute the callback", async () => {
			await Offline(({ transport }) => {
				const seq = new Sequence(() => {
					throw new Error("shouldn't call this callback");
				}, [0, 0.1, 0.2, 0.3]).start();
				seq.mute = true;
				expect(seq.mute).to.be.true;
				transport.start();
			}, 0.5);
		});

		it("schedules fractional-tick quintuplet subdivisions without parseInt truncation", async () => {
			const cases = [
				{
					ppq: 192,
					subdivision: "8n" as const,
					subdivTicks: 96,
					duration: 0.35,
				},
				{
					ppq: 24,
					subdivision: "4n" as const,
					subdivTicks: 24,
					duration: 0.6,
				},
			];
			for (const { ppq, subdivision, subdivTicks, duration } of cases) {
				const hits: Array<{ time: number; value: number }> = [];
				await Offline(({ transport }) => {
					transport.PPQ = ppq;
					transport.bpm.value = 120;
					const seq = new Sequence(
						(time, value) => {
							hits.push({ time, value });
						},
						[[0, 1, 2, 3, 4]],
						subdivision
					).start(0);
					seq.loop = false;
					transport.start(0);
				}, duration);
				const ticksPerSecond = 2 * ppq;
				expect(hits.length).to.equal(5);
				for (let i = 0; i < 5; i++) {
					expect(hits[i].value).to.equal(i);
					const expectedTick = Math.round((i * subdivTicks) / 5);
					expect(hits[i].time).to.be.closeTo(
						expectedTick / ticksPerSecond,
						1e-6
					);
				}
			}
		});
	});

	context("Looping", () => {
		it("can be set to loop", async () => {
			let callCount = 0;
			await Offline(({ transport }) => {
				const seq = new Sequence({
					events: [0, 1],
					loop: true,
					loopEnd: 0.2,
					callback(): void {
						callCount++;
						if (callCount > 2) {
							seq.dispose();
						}
					},
				}).start(0);
				transport.start();
			}, 0.5);
			expect(callCount).to.equal(3);
		});

		it("can loop between loopStart and loopEnd", async () => {
			let invocations = 0;
			await Offline(({ transport }) => {
				const seq = new Sequence({
					events: [0, [1, 2, 3], [4, 5]],
					loopEnd: 2,
					loopStart: 1,
					subdivision: "8n",
					callback(time, value): void {
						expect(value).to.be.at.least(1);
						expect(value).to.be.at.most(3);
						invocations++;
					},
				}).start(0);
				transport.start();
			}, 0.7);
			expect(invocations).to.equal(9);
		});

		it("can set the loop points after starting", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				let switched = false;
				const seq = new Sequence({
					callback(time, value): void {
						if (value === 4) {
							seq.loopStart = 2;
							switched = true;
						}
						if (switched) {
							expect(value).to.be.at.least(4);
							expect(value).to.be.at.most(5);
							invoked = true;
						}
					},
					events: [0, [1, 2, 3], [4, 5]],
					subdivision: "16n",
				}).start(0);
				transport.start();
			}, 0.7);
			expect(invoked).to.be.true;
		});

		it("plays and loops flat sequences created at 0 BPM once tempo resumes", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(0, 0);
				transport.bpm.setValueAtTime(120, 0.2);
				new Sequence<string>(
					(time, value) => {
						calls.push([time, value]);
					},
					["C4", "E4", "G4", "B4"],
					"8n"
				).start(0);
				transport.start(0);
			}, 1.8);

			const expected: Array<[number, string]> = [
				[0.2, "C4"],
				[0.45, "E4"],
				[0.7, "G4"],
				[0.95, "B4"],
				[1.2, "C4"],
				[1.45, "E4"],
				[1.7, "G4"],
			];
			expect(calls.length).to.equal(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(calls[i][1]).to.equal(expected[i][1]);
				expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
			}
		});

		it("plays and loops nested sub-array sequences created at 0 BPM", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 0;
				new Sequence<string>(
					(time, value) => {
						calls.push([time, value]);
					},
					["C4", ["E4", "G4"], "B4"],
					"4n"
				).start(0);
				transport.bpm.value = 120;
				transport.start(0);
			}, 2.4);

			const expected: Array<[number, string]> = [
				[0, "C4"],
				[0.5, "E4"],
				[0.75, "G4"],
				[1.0, "B4"],
				[1.5, "C4"],
				[2.0, "E4"],
				[2.25, "G4"],
			];
			expect(calls.length).to.equal(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(calls[i][1]).to.equal(expected[i][1]);
				expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
			}
		});

		it("supports event mutations, loop bounds, and start offset while at 0 BPM", async () => {
			const mutatedCalls: Array<[number, string]> = [];
			const offsetCalls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 0;
				const seq = new Sequence<string>(
					(time, value) => {
						mutatedCalls.push([time, value]);
					},
					["C4", "E4"],
					"8n"
				).start(0);
				seq.events[2] = "G4";

				new Sequence<string>({
					callback(time, value): void {
						offsetCalls.push([time, value]);
					},
					events: ["C4", "E4", "G4", "B4"],
					loop: true,
					loopStart: 1,
					loopEnd: 3,
					subdivision: "8n",
				}).start(0, 2);

				transport.bpm.value = 120;
				transport.start(0);
			}, 1.15);

			const expectedMutated: Array<[number, string]> = [
				[0, "C4"],
				[0.25, "E4"],
				[0.5, "G4"],
				[0.75, "C4"],
				[1.0, "E4"],
			];
			expect(mutatedCalls.length).to.equal(expectedMutated.length);
			for (let i = 0; i < expectedMutated.length; i++) {
				expect(mutatedCalls[i][1]).to.equal(expectedMutated[i][1]);
				expect(mutatedCalls[i][0]).to.be.closeTo(
					expectedMutated[i][0],
					0.01
				);
			}

			const expectedOffset: Array<[number, string]> = [
				[0, "G4"],
				[0.25, "E4"],
				[0.5, "G4"],
				[0.75, "E4"],
				[1.0, "G4"],
			];
			expect(offsetCalls.length).to.equal(expectedOffset.length);
			for (let i = 0; i < expectedOffset.length; i++) {
				expect(offsetCalls[i][1]).to.equal(expectedOffset[i][1]);
				expect(offsetCalls[i][0]).to.be.closeTo(
					expectedOffset[i][0],
					0.01
				);
			}
		});

		it("preserves musical timing when mutated at 0 BPM between tempo changes", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const seq = new Sequence<string>(
					(time, value) => {
						calls.push([time, value]);
					},
					["C4", "E4", "G4", "B4"],
					"8n"
				).start(0);
				transport.bpm.value = 0;
				seq.events[1] = ["E4", "F4"];
				transport.bpm.value = 90;
				transport.start(0);
			}, 1.5);

			const expected: Array<[number, string]> = [
				[0, "C4"],
				[1 / 3, "E4"],
				[0.5, "F4"],
				[2 / 3, "G4"],
				[1, "B4"],
				[4 / 3, "C4"],
			];
			expect(calls.length).to.equal(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(calls[i][1]).to.equal(expected[i][1]);
				expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
			}
		});
	});

	context("playbackRate", () => {
		it("can adjust the playbackRate", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				let lastCall;
				new Sequence({
					events: [0, 1],
					playbackRate: 2,
					subdivision: "4n",
					callback(time): void {
						if (lastCall) {
							invoked = true;
							expect(time - lastCall).to.be.closeTo(0.25, 0.01);
						}
						lastCall = time;
					},
				}).start(0);
				transport.start();
			}, 0.7);
			expect(invoked).to.be.true;
		});

		it("adjusts speed of subsequences", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				let lastCall;
				new Sequence({
					events: [
						[0, 1],
						[2, 3],
					],
					playbackRate: 0.5,
					subdivision: "8n",
					callback(time): void {
						if (lastCall) {
							expect(time - lastCall).to.be.closeTo(0.25, 0.01);
							invoked = true;
						}
						lastCall = time;
					},
				}).start(0);
				transport.start();
			}, 0.7);
			expect(invoked).to.be.true;
		});

		it("can adjust the playbackRate after starting", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				let lastCall;
				const seq = new Sequence({
					events: [0, 1],
					playbackRate: 1,
					subdivision: "8n",
					callback(time): void {
						if (lastCall) {
							expect(time - lastCall).to.be.closeTo(0.5, 0.01);
							invoked = true;
						} else {
							seq.playbackRate = 0.5;
						}
						lastCall = time;
					},
				}).start(0);
				transport.start();
			}, 2);
			expect(invoked).to.be.true;
		});

		it("reports state from internal part and cancels scheduled events", async () => {
			const hits: number[] = [];
			let midState = "";
			let afterCancelState = "";
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const seq = new Sequence(
					(_, value) => {
						hits.push(value);
					},
					[0, 1, 2, 3],
					"8n"
				).start(0);
				transport.start(0);
				return (time) => {
					if (!midState && time >= 0.1) {
						midState = seq.state;
					}
					if (!afterCancelState && time >= 0.3) {
						seq.cancel(0);
						afterCancelState = seq.state;
					}
				};
			}, 0.9);
			expect(midState).to.equal("started");
			expect(afterCancelState).to.equal("stopped");
			expect(hits).to.deep.equal([0, 1]);
		});

		it("reschedules when mutating nested initial sub-arrays in place", async () => {
			const hits: string[] = [];
			const source = ["C4", ["E4", "G4"]];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const seq = new Sequence(
					(_, value) => {
						hits.push(value);
					},
					source,
					"8n"
				).start(0);
				seq.loop = false;
				seq.events[1][0] = "F4";
				transport.start(0);
			}, 0.6);
			expect(source[1][0]).to.equal("E4");
			expect(hits).to.deep.equal(["C4", "F4", "G4"]);
		});
	});
});
