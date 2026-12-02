import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { atTime, Offline, whenBetween } from "../../test/helper/Offline.js";
import { Time } from "../core/type/Time.js";
import { noOp } from "../core/util/Interface.js";
import { Part } from "./Part.js";
import { Sequence } from "./Sequence.js";
import { ToneEvent } from "./ToneEvent.js";

describe("Part", () => {
	BasicTests(Part);

	context("Constructor", () => {
		it("takes a callback and an array of values", async () => {
			await Offline(() => {
				const callback = noOp;
				const part = new Part(callback, [0, 1, 2]);
				expect(part.callback).to.equal(callback);
				expect(part.length).to.equal(3);
				part.dispose();
			});
		});

		it("can be constructed with no arguments", async () => {
			await Offline(() => {
				const part = new Part();
				expect(part.length).to.equal(0);
				part.dispose();
			});
		});

		it("can pass in arguments in options object", async () => {
			await Offline(() => {
				const callback = noOp;
				const part = new Part({
					callback,
					events: [0, 1, 2],
					humanize: true,
					loop: true,
					loopEnd: "4n",
					probability: 0.3,
				});
				expect(part.callback).to.equal(callback);
				expect(part.length).to.equal(3);
				expect(part.loop).to.be.true;
				expect(part.loopEnd).to.equal(Time("4n").valueOf());
				expect(part.probability).to.equal(0.3);
				expect(part.humanize).to.be.true;
				part.dispose();
			});
		});
	});

	context("Adding / Removing / Getting Events", () => {
		it("can take events in the constructor as an array of times", async () => {
			await Offline(() => {
				const part = new Part(noOp, ["0", "8n", "4n"]);
				expect(part.length).to.equal(3);
				part.dispose();
			});
		});

		it("can take events in the constructor as an array of times and values", async () => {
			await Offline(() => {
				const part = new Part(noOp, [
					["0", "C4"],
					["8n", "D3"],
					["4n", "E4"],
				]);
				expect(part.length).to.equal(3);
				part.dispose();
			});
		});

		it("can retrieve an event using 'at'", async () => {
			await Offline(() => {
				const part = new Part(noOp, [
					["0", 0],
					["8n", "C2"],
					["4n", 2],
				]);
				expect(part.length).to.equal(3);
				expect(part.at(0)).to.be.instanceof(ToneEvent);
				expect((part.at(0) as ToneEvent).value).to.equal(0);
				expect((part.at("8n") as ToneEvent).value).to.equal("C2");
				expect((part.at("4n") as ToneEvent).value).to.equal(2);
				expect(part.at("2n")).to.be.null;
				part.dispose();
			});
		});

		it("can set the value of an existing event with 'at'", async () => {
			await Offline(() => {
				const part = new Part({
					events: [[0, "C3"]],
				});
				expect(part.length).to.equal(1);
				expect((part.at(0) as ToneEvent).value).to.equal("C3");
				part.at(0, "C4");
				expect((part.at(0) as ToneEvent).value).to.equal("C4");
				part.dispose();
			});
		});

		it("can take events in the constructor as an array of objects", async () => {
			await Offline(() => {
				const part = new Part(noOp, [
					{
						note: "C3",
						time: 0.3,
					},
					{
						note: "D3",
						time: 1,
					},
				]);
				expect(part.length).to.equal(2);
				expect((part.at(0.3) as ToneEvent).value).to.be.an("object");
				expect((part.at(0.3) as ToneEvent).value.note).to.equal("C3");
				part.dispose();
			});
		});

		it("can cancel event changes", async () => {
			let count = 0;
			await Offline(({ transport }) => {
				const part = new Part(
					(time) => {
						count++;
					},
					[
						{
							note: "C3",
							time: 0,
						},
						{
							note: "D3",
							time: 0.2,
						},
					]
				)
					.start(0)
					.stop(0.1);
				part.cancel(0.1);
				transport.start(0);
			}, 0.3);
			expect(count).to.equal(2);
		});

		it("can add an event as a time and value", async () => {
			await Offline(() => {
				const part = new Part();
				expect(part.length).to.equal(0);
				part.add(1, "D3");
				expect(part.length).to.equal(1);
				expect((part.at(1) as ToneEvent).value).to.equal("D3");
				part.dispose();
			});
		});

		it("can add an event as an object", async () => {
			await Offline(() => {
				const part = new Part();
				expect(part.length).to.equal(0);
				part.add({
					duration: "8n",
					note: "D4",
					time: 0.5,
				});
				expect(part.length).to.equal(1);
				expect((part.at(0.5) as ToneEvent).value).to.be.an("object");
				expect(
					(part.at(0.5) as ToneEvent).value.duration
				).to.deep.equal("8n");
				expect((part.at(0.5) as ToneEvent).value.note).to.deep.equal(
					"D4"
				);
				part.dispose();
			});
		});

		it("can add another part", async () => {
			await Offline(() => {
				const part = new Part();
				expect(part.length).to.equal(0);
				const subPart = new Part({
					events: [0, 0.5],
				});
				part.add(0.2, subPart);
				expect(part.length).to.equal(1);
				expect(part.at(0.2)).to.equal(subPart);
				part.dispose();
			});
		});

		it("can add a sequence", async () => {
			await Offline(() => {
				const part = new Part();
				expect(part.length).to.equal(0);
				const subPart = new Sequence({
					events: [0, 1, 2, 3],
				});
				part.add(0.2, subPart);
				expect(part.length).to.equal(1);
				expect(part.at(0.2)).to.equal(subPart);
				part.dispose();
			});
		});

		it("can remove an event by time", async () => {
			await Offline(() => {
				const part = new Part({
					events: [
						[0.2, "C3"],
						[0.2, "C4"],
					],
				});
				expect(part.length).to.equal(2);
				part.remove(0.2);
				expect(part.length).to.equal(0);
				part.dispose();
			});
		});

		it("can remove an event by time and value", async () => {
			await Offline(() => {
				const secondEvent = {
					note: "C4",
					time: 0.2,
				};
				const part = new Part({
					events: [[0.2, "C2"], secondEvent],
				});
				expect(part.length).to.equal(2);
				part.remove(0.2, "C2");
				expect(part.length).to.equal(1);
				part.remove(secondEvent);
				expect(part.length).to.equal(0);
				part.dispose();
			});
		});

		it("added events have the same settings as the parent", async () => {
			await Offline(() => {
				const part = new Part({
					events: [
						[0.2, "C3"],
						[0.3, "C4"],
					],
					loopEnd: "1m",
					loopStart: "4n",
					probability: 0.2,
				});
				part.humanize = 0.1;
				const firstEvent = part.at(0.2) as ToneEvent;
				expect(firstEvent.humanize).to.equal(0.1);
				expect(firstEvent.probability).to.equal(0.2);
				// loop duration is the same
				expect(firstEvent.loopEnd).to.equal(Time("1m").valueOf());
				expect(firstEvent.loopStart).to.equal(Time("4n").valueOf());

				const secondEvent = part.at(0.3) as ToneEvent;
				expect(secondEvent.humanize).to.equal(0.1);
				expect(secondEvent.probability).to.equal(0.2);
				// loop duration is the same
				expect(secondEvent.loopEnd).to.equal(Time("1m").valueOf());
				expect(secondEvent.loopStart).to.equal(Time("4n").valueOf());
				part.dispose();
			});
		});

		it("will create an event using at if one wasn't there at that time", async () => {
			await Offline(() => {
				const part = new Part();
				expect(part.length).to.equal(0);
				expect((part.at(0.1, "C4") as ToneEvent).value).to.equal("C4");
				expect(part.length).to.equal(1);
				part.dispose();
			});
		});

		it("can remove all of the events", async () => {
			await Offline(() => {
				const part = new Part(noOp, [0, 1, 2, 3, 4, 5]);
				expect(part.length).to.equal(6);
				part.clear();
				expect(part.length).to.equal(0);
				part.dispose();
			});
		});
	});

	context("Part callback", () => {
		it("does not invoke get invoked until started", async () => {
			await Offline(({ transport }) => {
				const part = new Part(() => {
					throw new Error("shouldn't call this callback");
				}, [0, 0.4]);
				transport.start();
			}, 0.5);
		});

		it("is invoked after it's started", async () => {
			let invocations = 0;
			await Offline(({ transport }) => {
				const part = new Part(() => {
					invocations++;
				}, [0, 0.1]).start(0);
				transport.start();
			}, 0.2);
			expect(invocations).to.equal(2);
		});

		it("passes in the scheduled time to the callback", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const startTime = 0.1;
				const part = new Part(
					(time) => {
						expect(time).to.be.a("number");
						expect(time - startTime).to.be.closeTo(0.5, 0.01);
						invoked = true;
					},
					[0.3]
				);
				part.start(0.2);
				transport.start(startTime);
			}, 0.62);
			expect(invoked).to.be.true;
		});

		it("passes in the value to the callback", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const part = new Part(
					(time, thing) => {
						expect(time).to.be.a("number");
						expect(thing).to.equal("thing");
						part.dispose();
						invoked = true;
					},
					[[0, "thing"]]
				).start();
				transport.start();
			}, 0.6);
			expect(invoked).to.be.true;
		});

		it("can mute the callback", async () => {
			await Offline(({ transport }) => {
				const part = new Part(() => {
					throw new Error("shouldn't call this callback");
				}, [0, 0.1, 0.2, 0.3]).start();
				part.mute = true;
				expect(part.mute).to.be.true;
				transport.start();
			}, 0.5);
		});

		it("can trigger with some probability", async () => {
			await Offline(({ transport }) => {
				const part = new Part(() => {
					throw new Error("shouldn't call this callback");
				}, [0, 0.1, 0.2, 0.3]).start();
				part.probability = 0;
				expect(part.probability).to.equal(0);
				transport.start();
			}, 0.4);
		});

		it("invokes all of the scheduled events", async () => {
			let count = 0;
			await Offline(({ transport }) => {
				new Part(() => {
					count++;
				}, [0, 0.1, 0.2, 0.3]).start();
				transport.start();
			}, 0.4);
			expect(count).to.equal(4);
		});

		it("invokes all of the scheduled events at the correct times", async () => {
			let count = 0;
			await Offline(({ transport }) => {
				const now = transport.now() + 0.1;
				new Part(
					(time, value) => {
						count++;
						expect(time - now).to.be.closeTo(value, 0.01);
					},
					[
						[0, 0],
						[0.1, 0.1],
						[0.2, 0.2],
					]
				).start();
				transport.start(now);
			}, 0.4);
			expect(count).to.equal(3);
		});

		it("starts an event added after the part was started", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const part = new Part({
					events: [[0, 0]],
					loop: true,
					loopEnd: 0.2,
					callback(time, value): void {
						if (value === 1) {
							invoked = true;
						}
					},
				}).start(0);
				transport.start();
				return atTime(0.1, () => {
					part.add(0.1, 1);
				});
			}, 0.6);
			expect(invoked).to.be.true;
		});

		it("can schedule a subpart", async () => {
			let invocations = 0;
			await Offline(({ transport }) => {
				const startTime = 0.1;
				const subPart = new Part({
					events: [
						[0, 1],
						[0.3, 2],
					],
				});
				const part = new Part((time, value) => {
					invocations++;
					if (value === 0) {
						expect(time - startTime).to.be.closeTo(0, 0.01);
					} else if (value === 1) {
						expect(time - startTime).to.be.closeTo(0.2, 0.01);
					} else if (value === 2) {
						expect(time - startTime).to.be.closeTo(0.5, 0.01);
						part.dispose();
					}
				})
					.add(0.2, subPart)
					.add(0, 0)
					.start(0);
				transport.start(startTime);
			}, 0.7);
			expect(invocations).to.equal(3);
		});

		it("can start with an offset", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				const startTime = 0.1;
				const part = new Part(
					(time, number) => {
						expect(time - startTime).to.be.closeTo(0.1, 0.01);
						expect(number).to.equal(1);
						invoked = true;
					},
					[
						[0, 0],
						[1, 1],
					]
				).start(0, 0.9);
				transport.start(startTime);
			}, 0.3);
			expect(invoked).to.be.true;
		});
	});

	context("Looping", () => {
		it("can be set using a boolean as an argument when created", async () => {
			let callCount = 0;
			await Offline(({ transport }) => {
				new Part({
					events: [
						[0, 1],
						[0.1, 2],
					],
					loop: true,
					loopEnd: 0.2,
					callback(): void {
						callCount++;
					},
				}).start(0);
				transport.start();
			}, 0.55);
			expect(callCount).to.equal(6);
		});

		it("can be toggled off using a boolean", async () => {
			let callCount = 0;
			await Offline(({ transport }) => {
				const part = new Part({
					events: [
						[0, 1],
						[0.1, 2],
					],
					loop: true,
					loopEnd: 0.2,
					callback(): void {
						callCount++;
					},
				}).start(0);
				part.loop = false;
				transport.start();
			}, 0.55);
			expect(callCount).to.equal(2);
		});

		it("can be toggled on using a boolean", async () => {
			let callCount = 0;
			await Offline(({ transport }) => {
				const part = new Part({
					events: [
						[0, 1],
						[0.1, 2],
					],
					loop: false,
					loopEnd: 0.2,
					callback(): void {
						callCount++;
					},
				}).start(0);
				part.loop = true;
				transport.start();
			}, 0.55);
			expect(callCount).to.equal(6);
		});

		it("can be set to loop at a specific interval", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				let lastCall;
				const part = new Part({
					events: [0],
					loop: true,
					loopEnd: 0.25,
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

		it("a started part will be stopped if it is after the loopEnd", async () => {
			let invoked = true;
			await Offline(({ transport }) => {
				let switched = false;
				const part = new Part({
					events: [
						[0, 0],
						[0.25, 1],
					],
					loop: true,
					loopEnd: 0.5,
					callback(time, value): void {
						if (value === 1 && !switched) {
							switched = true;
							part.loopEnd = 0.2;
						} else if (switched) {
							expect(value).to.equal(0);
							invoked = true;
						}
					},
				}).start(0);
				transport.start();
			}, 0.7);
			expect(invoked).to.be.true;
		});

		it("a started part will be stopped if it is before the loopStart", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				let switched = false;
				const part = new Part({
					events: [
						[0, 0],
						[0.25, 1],
					],
					loop: true,
					loopEnd: 0.5,
					callback(time, value): void {
						if (value === 1 && !switched) {
							switched = true;
							part.loopStart = 0.2;
						} else if (switched) {
							expect(value).to.equal(1);
							invoked = true;
						}
					},
				}).start(0);
				transport.start();
			}, 0.7);
			expect(invoked).to.be.true;
		});

		it("can loop a specific number of times", async () => {
			let callCount = 0;
			await Offline(({ transport }) => {
				new Part({
					events: [0, 0.1],
					loop: 3,
					loopEnd: 0.125,
					callback(): void {
						callCount++;
					},
				}).start(0.1);
				transport.start();
			}, 0.8);
			expect(callCount).to.equal(6);
		});

		it("can loop a specific number of times (different set order)", async () => {
			let callCount = 0;
			const times = [0.1, 0.2, 0.4, 0.5];
			await Offline(({ transport }) => {
				const part = new Part({
					events: [0, 0.1],
					callback(time): void {
						expect(times[callCount]).to.be.closeTo(time, 0.01);
						callCount++;
					},
				}).start(0.1);
				part.loop = 2;
				part.loopEnd = 0.3;
				transport.start();
			}, 0.8);
			expect(callCount).to.equal(4);
		});

		it("plays once when loop is 1", async () => {
			let callCount = 0;
			await Offline(({ transport }) => {
				new Part({
					events: [0, 0.1],
					loop: 1,
					loopEnd: 0.125,
					callback(): void {
						callCount++;
					},
				}).start(0.1);
				transport.start();
			}, 0.8);
			expect(callCount).to.equal(2);
		});

		it("plays once when loop is 0", async () => {
			let callCount = 0;
			await Offline(({ transport }) => {
				new Part({
					events: [0, 0.1],
					loop: 0,
					loopEnd: 0.125,
					callback(): void {
						callCount++;
					},
				}).start(0.1);
				transport.start();
			}, 0.8);
			expect(callCount).to.equal(2);
		});

		it("plays once when loop is false", async () => {
			let callCount = 0;
			await Offline(({ transport }) => {
				new Part({
					events: [0, 0.1],
					loop: false,
					loopEnd: 0.125,
					callback(): void {
						callCount++;
					},
				}).start(0.1);
				transport.start();
			}, 0.8);
			expect(callCount).to.equal(2);
		});

		it("can loop between loopStart and loopEnd", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				new Part({
					events: [
						[0, 0],
						["8n", 1],
						["8n + 16n", 2],
						["4n", 3],
					],
					loop: true,
					loopEnd: "4n",
					loopStart: "8n",
					callback(time, value): void {
						expect(value).to.be.at.least(1);
						expect(value).to.be.at.most(2);
						invoked = true;
					},
				}).start(0);
				transport.start();
			}, 0.8);
			expect(invoked).to.be.true;
		});

		it("can be started and stopped multiple times", async () => {
			let eventTimeIndex = 0;
			await Offline(({ transport }) => {
				const eventTimes = [
					[0.5, 0],
					[0.6, 1],
					[1.1, 0],
					[1.2, 1],
					[1.3, 2],
					[1.4, 0],
					[1.5, 1],
					[1.6, 2],
				];
				new Part({
					events: [
						[0, 0],
						[0.1, 1],
						[0.2, 2],
					],
					loop: true,
					loopEnd: 0.3,
					loopStart: 0,
					callback(time, value): void {
						expect(eventTimes.length).to.be.gt(eventTimeIndex);
						expect(eventTimes[eventTimeIndex][0]).to.be.closeTo(
							time,
							0.05
						);
						expect(eventTimes[eventTimeIndex][1]).to.equal(value);
						eventTimeIndex++;
					},
				})
					.start(0.3)
					.stop(0.81);
				transport.start(0.2).stop(0.61).start(0.8);
			}, 2);
			expect(eventTimeIndex).to.equal(8);
		});

		it("can adjust the loopEnd times", async () => {
			let eventTimeIndex = 0;
			await Offline(({ transport }) => {
				const eventTimes = [
					[0.5, 0],
					[0.6, 1],
					[1.1, 0],
					[1.2, 1],
					[1.3, 2],
					[1.4, 0],
					[1.5, 1],
					[1.6, 2],
				];
				const part = new Part({
					events: [
						[0, 0],
						[0.1, 1],
						[0.2, 2],
					],
					loop: true,
					loopEnd: 0.2,
					loopStart: 0,
					callback(time, value): void {
						expect(eventTimes.length).to.be.gt(eventTimeIndex);
						expect(eventTimes[eventTimeIndex][0]).to.be.closeTo(
							time,
							0.05
						);
						expect(eventTimes[eventTimeIndex][1]).to.equal(value);
						eventTimeIndex++;
					},
				})
					.start(0.3)
					.stop(0.81);
				part.loopEnd = 0.4;
				part.loopEnd = 0.3;
				transport.start(0.2).stop(0.61).start(0.8);
			}, 2);
			expect(eventTimeIndex).to.equal(8);
		});

		it("reports the progress of the loop", async () => {
			let callCount = 0;
			await Offline(({ transport }) => {
				const part = new Part({
					events: [0],
					loop: true,
					loopEnd: 1,
					loopStart: 0,
					callback(): void {
						callCount++;
					},
				}).start(0);
				transport.start(0);
				return (time) => {
					expect(part.progress).to.be.closeTo(time, 0.01);
				};
			}, 0.8);
			expect(callCount).to.equal(1);
		});

		it("can start a loop with an offset", async () => {
			let iteration = 0;
			await Offline(({ transport }) => {
				const now = transport.now();
				const part = new Part(
					(time, number) => {
						if (iteration === 0) {
							expect(number).to.equal(1);
							expect(time - now).to.be.closeTo(0.2, 0.05);
						} else if (iteration === 1) {
							expect(number).to.equal(0);
						}
						iteration++;
					},
					[
						[0, 0],
						[0.25, 1],
					]
				);
				part.loop = true;
				part.loopEnd = 0.5;
				part.start(0, 1.05);
				transport.start(0);
			}, 0.6);
			expect(iteration).to.equal(2);
		});

		it("can start a loop with an offset before loop start", async () => {
			let iteration = 0;
			await Offline(({ transport }) => {
				const part = new Part(
					(time, number) => {
						if (iteration === 0) {
							expect(number).to.equal(0);
						} else if (iteration === 1) {
							expect(number).to.equal(1);
						} else if (iteration === 2) {
							expect(number).to.equal(2);
						} else if (iteration === 3) {
							expect(number).to.equal(1);
						} else if (iteration === 4) {
							expect(number).to.equal(2);
						}
						iteration++;
					},
					[
						[0, 0],
						[0.25, 1],
						[0.3, 2],
					]
				);
				part.loop = true;
				part.loopStart = 0.25;
				part.loopEnd = 0.5;
				part.start(0, 0);
				transport.start(part.now());
			}, 0.7);
			expect(iteration).to.equal(5);
		});

		it("plays all events at or after loopEnd once when loop is 1, matching loop = false and loop = 0", async () => {
			const callsLoop1: Array<[number, string]> = [];
			const callsLoop0: Array<[number, string]> = [];
			const callsLoopFalse: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const events: Array<[number | string, string]> = [
					[0, "A"],
					["1m", "B"],
					["2m", "C"],
				];
				new Part<[number | string, string]>({
					events,
					loop: 1,
					callback(time, value): void {
						callsLoop1.push([time, value]);
					},
				}).start(0);
				new Part<[number | string, string]>({
					events,
					loop: 0,
					callback(time, value): void {
						callsLoop0.push([time, value]);
					},
				}).start(0);
				new Part<[number | string, string]>({
					events,
					loop: false,
					callback(time, value): void {
						callsLoopFalse.push([time, value]);
					},
				}).start(0);
				transport.start(0);
			}, 4.5);

			const expected: Array<[number, string]> = [
				[0, "A"],
				[2, "B"],
				[4, "C"],
			];
			for (const calls of [callsLoop1, callsLoop0, callsLoopFalse]) {
				expect(calls.length).to.equal(expected.length);
				for (let i = 0; i < expected.length; i++) {
					expect(calls[i][1]).to.equal(expected[i][1]);
					expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
				}
			}
		});

		it("starts from offset 0 when loop is 1, loopStart is non-zero, and offset is omitted", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["2n", "B"],
						["1m", "C"],
					],
					loop: 1,
					loopStart: "2n",
					callback(time, value): void {
						calls.push([time, value]);
					},
				}).start(0);
				transport.start(0);
			}, 2.5);

			expect(calls.length).to.equal(3);
			expect(calls[0][1]).to.equal("A");
			expect(calls[0][0]).to.be.closeTo(0, 0.01);
			expect(calls[1][1]).to.equal("B");
			expect(calls[1][0]).to.be.closeTo(1, 0.01);
			expect(calls[2][1]).to.equal("C");
			expect(calls[2][0]).to.be.closeTo(2, 0.01);
		});

		it("restores events at or after loopEnd when transitioning loop from 2 to 1", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const part = new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["1m", "B"],
						["2m", "C"],
					],
					loop: 2,
					loopEnd: "1m",
					callback(time, value): void {
						calls.push([time, value]);
					},
				}).start(0);
				part.loop = 1;
				part.loopStart = "4n";
				part.loopEnd = "2n";
				transport.start(0);
			}, 4.5);

			expect(calls.length).to.equal(3);
			expect(calls[0][1]).to.equal("A");
			expect(calls[0][0]).to.be.closeTo(0, 0.01);
			expect(calls[1][1]).to.equal("B");
			expect(calls[1][0]).to.be.closeTo(2, 0.01);
			expect(calls[2][1]).to.equal("C");
			expect(calls[2][0]).to.be.closeTo(4, 0.01);
		});

		it("plays and loops parts created at 0 BPM once tempo resumes", async () => {
			const defaultLoopCalls: Array<[number, string]> = [];
			const boundedLoopCalls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.setValueAtTime(0, 0);
				transport.bpm.setValueAtTime(120, 0.2);
				new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["2n", "B"],
					],
					loop: true,
					callback(time, value): void {
						defaultLoopCalls.push([time, value]);
					},
				}).start(0);
				new Part<[number | string, string]>({
					events: [
						[0, "skip"],
						["4n", "X"],
						["2n", "Y"],
						["1m", "after"],
					],
					loop: true,
					loopStart: "4n",
					loopEnd: "1m",
					callback(time, value): void {
						boundedLoopCalls.push([time, value]);
					},
				}).start(0);
				transport.start(0);
			}, 3.5);

			const expectedDefault: Array<[number, string]> = [
				[0.2, "A"],
				[1.2, "B"],
				[2.2, "A"],
				[3.2, "B"],
			];
			expect(defaultLoopCalls.length).to.equal(expectedDefault.length);
			for (let i = 0; i < expectedDefault.length; i++) {
				expect(defaultLoopCalls[i][1]).to.equal(expectedDefault[i][1]);
				expect(defaultLoopCalls[i][0]).to.be.closeTo(
					expectedDefault[i][0],
					0.01
				);
			}

			const expectedBounded: Array<[number, string]> = [
				[0.2, "X"],
				[0.7, "Y"],
				[1.7, "X"],
				[2.2, "Y"],
				[3.2, "X"],
			];
			expect(boundedLoopCalls.length).to.equal(expectedBounded.length);
			for (let i = 0; i < expectedBounded.length; i++) {
				expect(boundedLoopCalls[i][1]).to.equal(expectedBounded[i][1]);
				expect(boundedLoopCalls[i][0]).to.be.closeTo(
					expectedBounded[i][0],
					0.01
				);
			}
		});

		it("preserves loop settings and event mutations configured at 0 BPM", async () => {
			const calls: Array<[number, string]> = [];
			const finiteCalls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 0;
				const part = new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
						["2n", "C"],
						["2n.", "D"],
					],
					loop: false,
					callback(time, value): void {
						calls.push([time, value]);
					},
				});
				part.remove("2n.");
				part.at("2n", "C2");
				expect((part.at("2n") as ToneEvent).value).to.equal("C2");
				part.add("2n.", "D2");
				part.start(0);
				part.loop = true;
				part.loopStart = "4n";
				part.loopEnd = "2n.";

				new Part<[number | string, string]>({
					events: [
						["4n", "X"],
						["2n", "Y"],
					],
					loop: 2,
					loopStart: "4n",
					loopEnd: "2n.",
					callback(time, value): void {
						finiteCalls.push([time, value]);
					},
				}).start(0);

				transport.bpm.value = 120;
				transport.start(0);
			}, 2.2);

			const expectedCalls: Array<[number, string]> = [
				[0.5, "B"],
				[1.0, "C2"],
				[1.5, "B"],
				[2.0, "C2"],
			];
			expect(calls.length).to.equal(expectedCalls.length);
			for (let i = 0; i < expectedCalls.length; i++) {
				expect(calls[i][1]).to.equal(expectedCalls[i][1]);
				expect(calls[i][0]).to.be.closeTo(expectedCalls[i][0], 0.01);
			}

			const expectedFinite: Array<[number, string]> = [
				[0, "X"],
				[0.5, "Y"],
				[1.0, "X"],
				[1.5, "Y"],
			];
			expect(finiteCalls.length).to.equal(expectedFinite.length);
			for (let i = 0; i < expectedFinite.length; i++) {
				expect(finiteCalls[i][1]).to.equal(expectedFinite[i][1]);
				expect(finiteCalls[i][0]).to.be.closeTo(
					expectedFinite[i][0],
					0.01
				);
			}
		});

		it("preserves nested part timing when configured at 0 BPM across tempo changes", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const subPart = new Part<[number | string, string]>({
					events: [
						[0, "S1"],
						["8n", "S2"],
					],
				});
				transport.bpm.value = 0;
				new Part<[number | string, string]>({
					loop: true,
					loopEnd: "2n",
					callback(time, value): void {
						calls.push([time, value]);
					},
				})
					.add(0, "P0")
					.add("4n", subPart)
					.start(0);
				transport.bpm.value = 90;
				transport.start(0);
			}, 2.2);

			const expected: Array<[number, string]> = [
				[0, "P0"],
				[2 / 3, "S1"],
				[1, "S2"],
				[4 / 3, "P0"],
				[2, "S1"],
			];
			expect(calls.length).to.equal(expected.length);
			for (let i = 0; i < expected.length; i++) {
				expect(calls[i][1]).to.equal(expected[i][1]);
				expect(calls[i][0]).to.be.closeTo(expected[i][0], 0.01);
			}
		});

		it("does not wrap events before a mid-loop offset into an extra loop for finite loop counts", async () => {
			const callsLoop2: Array<[number, string]> = [];
			const callsLoop3: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;

				new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["2n", "B"],
						["2n.", "C"],
					],
					loop: 2,
					loopStart: 0,
					loopEnd: "1m",
					callback(time, value): void {
						callsLoop2.push([time, value]);
					},
				}).start(0, "2n");

				new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
					],
					loop: 3,
					loopStart: 0,
					loopEnd: "2n",
					callback(time, value): void {
						callsLoop3.push([time, value]);
					},
				}).start(0, "4n");

				transport.start(0);
			}, 4.5);

			const expectedLoop2: Array<[number, string]> = [
				[0, "B"],
				[0.5, "C"],
				[1.0, "A"],
				[2.0, "B"],
				[2.5, "C"],
			];
			expect(callsLoop2.length).to.equal(expectedLoop2.length);
			for (let i = 0; i < expectedLoop2.length; i++) {
				expect(callsLoop2[i][1]).to.equal(expectedLoop2[i][1]);
				expect(callsLoop2[i][0]).to.be.closeTo(
					expectedLoop2[i][0],
					0.01
				);
			}

			const expectedLoop3: Array<[number, string]> = [
				[0, "B"],
				[0.5, "A"],
				[1.0, "B"],
				[1.5, "A"],
				[2.0, "B"],
			];
			expect(callsLoop3.length).to.equal(expectedLoop3.length);
			for (let i = 0; i < expectedLoop3.length; i++) {
				expect(callsLoop3[i][1]).to.equal(expectedLoop3[i][1]);
				expect(callsLoop3[i][0]).to.be.closeTo(
					expectedLoop3[i][0],
					0.01
				);
			}
		});

		it("respects finite loop counts with non-zero loopStart, playbackRate, and offsets at or past loopEnd", async () => {
			const callsLoopStartRate: Array<[number, string]> = [];
			const callsSecondLoopOffset: Array<[number, string]> = [];
			const callsPastAllLoops: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;

				new Part<[number | string, string]>({
					events: [
						[0, "P"],
						["4n", "A"],
						["2n", "B"],
						["2n.", "C"],
					],
					loop: 2,
					loopStart: "4n",
					loopEnd: "1m",
					playbackRate: 2,
					callback(time, value): void {
						callsLoopStartRate.push([time, value]);
					},
				}).start(0, "2n");

				new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
					],
					loop: 2,
					loopStart: 0,
					loopEnd: "2n",
					callback(time, value): void {
						callsSecondLoopOffset.push([time, value]);
					},
				}).start(0, "2n.");

				new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
					],
					loop: 2,
					loopStart: 0,
					loopEnd: "2n",
					callback(time, value): void {
						callsPastAllLoops.push([time, value]);
					},
				}).start(0, "1m");

				transport.start(0);
			}, 2.5);

			const expectedLoopStartRate: Array<[number, string]> = [
				[0, "B"],
				[0.25, "C"],
				[0.5, "A"],
				[0.75, "B"],
				[1.0, "C"],
			];
			expect(callsLoopStartRate.length).to.equal(
				expectedLoopStartRate.length
			);
			for (let i = 0; i < expectedLoopStartRate.length; i++) {
				expect(callsLoopStartRate[i][1]).to.equal(
					expectedLoopStartRate[i][1]
				);
				expect(callsLoopStartRate[i][0]).to.be.closeTo(
					expectedLoopStartRate[i][0],
					0.01
				);
			}

			expect(callsSecondLoopOffset.length).to.equal(1);
			expect(callsSecondLoopOffset[0][1]).to.equal("B");
			expect(callsSecondLoopOffset[0][0]).to.be.closeTo(0, 0.01);

			expect(callsPastAllLoops).to.deep.equal([]);
		});

		it("reports loop progress accurately and returns 0 after a finite offset-started loop finishes", async () => {
			let sawFirstLoop = false;
			let sawSecondLoop = false;
			let sawAfterFinished = false;
			let sawRatedLoop1 = false;
			let sawRatedLoop2 = false;
			let sawRatedFinished = false;
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const part = new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
					],
					loop: 2,
					loopStart: 0,
					loopEnd: "2n",
				}).start(0, "4n");
				const ratedPart = new Part<[number | string, string]>({
					events: [
						["4n", "A"],
						["2n", "B"],
					],
					loop: 2,
					loopStart: "4n",
					loopEnd: "1m",
					playbackRate: 2,
				}).start(0, "2n");
				transport.start(0);
				return (time) => {
					expect(part.progress).to.be.at.least(0);
					expect(part.progress).to.be.below(1);
					expect(ratedPart.progress).to.be.at.least(0);
					expect(ratedPart.progress).to.be.below(1);
					whenBetween(time, 0.05, 0.45, () => {
						sawFirstLoop = true;
						expect(part.progress).to.be.closeTo(time + 0.5, 0.02);
						sawRatedLoop1 = true;
						expect(ratedPart.progress).to.be.closeTo(
							(time + 0.25) / 0.75,
							0.02
						);
					});
					whenBetween(time, 0.55, 1.45, () => {
						sawSecondLoop = true;
						expect(part.progress).to.be.closeTo(time - 0.5, 0.02);
					});
					whenBetween(time, 1.55, 1.95, () => {
						sawAfterFinished = true;
						expect(part.progress).to.equal(0);
					});
					whenBetween(time, 0.55, 1.2, () => {
						sawRatedLoop2 = true;
						expect(ratedPart.progress).to.be.closeTo(
							(time - 0.5) / 0.75,
							0.02
						);
					});
					whenBetween(time, 1.3, 1.95, () => {
						sawRatedFinished = true;
						expect(ratedPart.progress).to.equal(0);
					});
				};
			}, 2.0);
			expect(sawFirstLoop).to.be.true;
			expect(sawSecondLoop).to.be.true;
			expect(sawAfterFinished).to.be.true;
			expect(sawRatedLoop1).to.be.true;
			expect(sawRatedLoop2).to.be.true;
			expect(sawRatedFinished).to.be.true;
		});

		it("computes remaining loops independently per start segment when mixing offset and zero-offset starts", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
					],
					loop: 2,
					loopStart: 0,
					loopEnd: "2n",
					callback(time, value): void {
						calls.push([time, value]);
					},
				})
					.start(0, "4n")
					.stop("1m")
					.start("1m", 0);
				transport.start(0);
			}, 4.5);

			const expected: Array<[number, string]> = [
				[0, "B"],
				[0.5, "A"],
				[1.0, "B"],
				[2.0, "A"],
				[2.5, "B"],
				[3.0, "A"],
				[3.5, "B"],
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
				new Part({
					events: [0, 0.5],
					loop: true,
					loopEnd: 1,
					playbackRate: 2,
					callback(time): void {
						if (lastCall) {
							invoked = true;
							expect(time - lastCall).to.be.closeTo(0.25, 0.01);
						}
						lastCall = time;
					},
				}).start(0);
				transport.start(0);
			}, 0.7);
			expect(invoked).to.be.true;
		});

		it("can adjust the playbackRate after starting", async () => {
			let invoked = false;
			await Offline(({ transport }) => {
				let lastCall;
				const part = new Part({
					events: [0, 0.25],
					loop: true,
					loopEnd: 0.5,
					playbackRate: 1,
					callback(time): void {
						if (lastCall) {
							expect(time - lastCall).to.be.closeTo(0.5, 0.01);
						} else {
							invoked = true;
							part.playbackRate = 0.5;
						}
						lastCall = time;
					},
				}).start(0);
				transport.start(0);
			}, 0.8);
			expect(invoked).to.be.true;
		});
	});

	context("scheduling", () => {
		it("throws an error if events are scheduling in the wrong order", () => {
			const part = new Part();
			part.start(1);
			expect(() => {
				part.start(0);
			}).to.throw(Error);
			part.dispose();
		});

		it("`toTicks()` with no argument matches the transport's actual current tick after a bpm change (#693)", async () => {
			let actualTicks = 0;
			let noArgTicks = 0;
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.start(0);
				return atTime(0.5, () => {
					transport.bpm.value = 40;
					actualTicks = transport.getTicksAtTime(transport.now());
					noArgTicks = transport.toTicks();
				});
			}, 0.6);
			expect(noArgTicks).to.be.closeTo(actualTicks, 1);
		});

		it("does not delay a part's note when it is (re)started with no time arg while the transport is running", async () => {
			let callTime: number | undefined;
			await Offline(({ transport }) => {
				const part = new Part(
					(time) => {
						callTime = time;
					},
					[0]
				);
				transport.bpm.value = 120;
				transport.start(0);
				return atTime(0.5, () => {
					part.start();
				});
			}, 1);
			expect(callTime).to.be.closeTo(0.5, 0.02);
		});

		it("does not leave an orphaned repeat after stopping a phase-shifted note before its first occurrence", async () => {
			// a note's own repeat is phase-shifted from the part's start tick;
			// stopping before a phase-shifted note's first occurrence used to miss
			// that boundary, leaving an orphaned repeat that could later collide
			// with a subsequent restart (#864)
			const calls: number[] = [];
			await Offline(({ transport }) => {
				const part = new Part((time) => calls.push(time), [0, 0.5]);
				part.loop = true;
				part.loopEnd = 1;
				transport.bpm.value = 120;
				transport.start(0);
				part.start(0);
				// stop before the note at 0.5s into the loop ever gets to fire
				part.stop(0.1);
				// restart partway through the next cycle
				part.start(200 / 384);
			}, 2);
			expect(calls.length).to.equal(4);
		});

		it("scales start offset by playbackRate and reschedules negative-tick starts", async () => {
			const calls: Array<[number, string]> = [];
			const loopedCalls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
						["2n", "C"],
					],
					playbackRate: 2,
					callback(time, value) {
						calls.push([time, value]);
					},
				}).start("4n", "4n");
				// Negative-tick start (0 - 192/2 = -96) followed by loopEnd update exercises _rescheduleEvents(-Infinity)
				const looped = new Part({
					events: [["4n", "X"]],
					loop: true,
					loopEnd: "2n",
					playbackRate: 2,
					callback(time, value) {
						loopedCalls.push([time, value]);
					},
				}).start(0, "4n");
				looped.loopEnd = "1m";
				transport.start(0);
			}, 0.9);
			expect(calls.length).to.equal(2);
			expect(calls[0][1]).to.equal("B");
			expect(calls[0][0]).to.be.closeTo(0.5, 0.005);
			expect(calls[1][1]).to.equal("C");
			expect(calls[1][0]).to.be.closeTo(0.75, 0.005);
			expect(loopedCalls.length).to.equal(1);
			expect(loopedCalls[0][1]).to.equal("X");
			expect(loopedCalls[0][0]).to.be.closeTo(0, 0.005);
		});

		it("starts at loopStart without converting ticks as seconds when offset is omitted", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				new Part<[number, string]>({
					events: [
						[0.1, "A"],
						[0.2, "B"],
					],
					loop: true,
					loopStart: 0.1,
					loopEnd: 0.35,
					callback(time, value) {
						calls.push([time, value]);
					},
				}).start(0);
				transport.start(0);
			}, 0.3);
			expect(calls.length).to.equal(3);
			expect(calls[0][1]).to.equal("A");
			expect(calls[0][0]).to.be.closeTo(0, 0.005);
			expect(calls[1][1]).to.equal("B");
			expect(calls[1][0]).to.be.closeTo(0.1, 0.005);
			expect(calls[2][1]).to.equal("A");
			expect(calls[2][0]).to.be.closeTo(0.25, 0.005);
		});

		it("matches events by tick equality in at() at low PPQ", async () => {
			await Offline(({ transport }) => {
				transport.bpm.value = 30;
				transport.PPQ = 1;
				const part = new Part(noOp, [
					["0i", "A"],
					["1i", "B"],
				]);
				expect(part.at("0i")?.value).to.equal("A");
				expect(part.at("1i")?.value).to.equal("B");
				expect(part.at("2i")).to.equal(null);
				part.dispose();
			});
		});

		it("cancels offset-started notes with cancel(0) and cancel(startTime)", async () => {
			const callsA: Array<[number, string]> = [];
			const callsB: Array<[number, string]> = [];
			let stateA = "";
			let stateB = "";
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const partA = new Part<[number | string, string]>(
					(time, value) => {
						callsA.push([time, value]);
					},
					[
						[0, "A"],
						["4n", "B"],
						["2n", "C"],
					]
				).start(0, "4n");
				partA.cancel(0);
				stateA = partA.state;

				const partB = new Part<[number | string, string]>({
					events: [
						[0, "X"],
						["4n", "Y"],
					],
					loop: true,
					loopEnd: "2n",
					callback(time, value) {
						callsB.push([time, value]);
					},
				}).start("4n", "2n");
				partB.cancel("4n");
				stateB = partB.state;

				transport.start(0);
			}, 1.2);
			expect(stateA).to.equal("stopped");
			expect(stateB).to.equal("stopped");
			expect(callsA).to.deep.equal([]);
			expect(callsB).to.deep.equal([]);
		});

		it("preserves start time when playbackRate is changed after starting with an offset", async () => {
			const oneShotCalls: Array<[number, string]> = [];
			const loopCalls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const part = new Part<[number | string, string]>(
					(time, value) => {
						oneShotCalls.push([time, value]);
					},
					[
						[0, "A"],
						["4n", "B"],
						["2n", "C"],
					]
				).start("4n", "4n");
				part.playbackRate = 2;

				const loopPart = new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
						["2n", "C"],
						["2n.", "D"],
					],
					loop: true,
					loopStart: 0,
					loopEnd: "1m",
					callback(time, value) {
						loopCalls.push([time, value]);
					},
				}).start("4n", "4n");
				loopPart.playbackRate = 2;

				transport.start(0);
			}, 1.6);

			expect(oneShotCalls.length).to.equal(2);
			expect(oneShotCalls[0][1]).to.equal("B");
			expect(oneShotCalls[0][0]).to.be.closeTo(0.5, 0.005);
			expect(oneShotCalls[1][1]).to.equal("C");
			expect(oneShotCalls[1][0]).to.be.closeTo(0.75, 0.005);

			const expectedLoop: Array<[number, string]> = [
				[0.5, "B"],
				[0.75, "C"],
				[1.0, "D"],
				[1.25, "A"],
				[1.5, "B"],
			];
			expect(loopCalls.length).to.equal(expectedLoop.length);
			for (let i = 0; i < expectedLoop.length; i++) {
				expect(loopCalls[i][1]).to.equal(expectedLoop[i][1]);
				expect(loopCalls[i][0]).to.be.closeTo(
					expectedLoop[i][0],
					0.005
				);
			}
		});

		it("cancels notes before loopStart when loopStart increases after an offset start", async () => {
			const calls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const part = new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
						["2n", "C"],
					],
					loop: true,
					loopStart: 0,
					loopEnd: "1m",
					callback(time, value) {
						calls.push([time, value]);
					},
				}).start(0, "4n");
				part.loopStart = "2n";
				transport.start(0);
			}, 1.8);

			expect(calls.length).to.equal(2);
			expect(calls[0][1]).to.equal("C");
			expect(calls[0][0]).to.be.closeTo(0.5, 0.005);
			expect(calls[1][1]).to.equal("C");
			expect(calls[1][0]).to.be.closeTo(1.5, 0.005);
		});

		it("supports stop() followed by start() with an offset without throwing or duplicating stopped notes", async () => {
			const oneShotCalls: Array<[number, string]> = [];
			const loopCalls: Array<[number, string]> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				new Part<[number | string, string]>(
					(time, value) => {
						oneShotCalls.push([time, value]);
					},
					[
						[0, "A"],
						["4n", "B"],
						["2n", "C"],
					]
				)
					.start(0)
					.stop("8n")
					.start("8n", "4n");

				new Part<[number | string, string]>({
					events: [
						[0, "A"],
						["4n", "B"],
						["2n", "C"],
					],
					loop: true,
					loopStart: 0,
					loopEnd: "1m",
					callback(time, value) {
						loopCalls.push([time, value]);
					},
				})
					.start(0)
					.stop("8n")
					.start("8n", "4n");

				transport.start(0);
			}, 2.4);

			const expectedOneShot: Array<[number, string]> = [
				[0, "A"],
				[0.25, "B"],
				[0.75, "C"],
			];
			expect(oneShotCalls.length).to.equal(expectedOneShot.length);
			for (let i = 0; i < expectedOneShot.length; i++) {
				expect(oneShotCalls[i][1]).to.equal(expectedOneShot[i][1]);
				expect(oneShotCalls[i][0]).to.be.closeTo(
					expectedOneShot[i][0],
					0.005
				);
			}

			const expectedLoop: Array<[number, string]> = [
				[0, "A"],
				[0.25, "B"],
				[0.75, "C"],
				[1.75, "A"],
				[2.25, "B"],
			];
			expect(loopCalls.length).to.equal(expectedLoop.length);
			for (let i = 0; i < expectedLoop.length; i++) {
				expect(loopCalls[i][1]).to.equal(expectedLoop[i][1]);
				expect(loopCalls[i][0]).to.be.closeTo(
					expectedLoop[i][0],
					0.005
				);
			}
		});
	});
});
