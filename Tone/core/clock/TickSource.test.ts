import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { TickSource } from "./TickSource.js";

describe("TickSource", () => {
	BasicTests(TickSource);

	context("Constructor", () => {
		it("can pass in the frequency", () => {
			const source = new TickSource(2);
			expect(source.frequency.value).to.equal(2);
			source.dispose();
		});

		it("initially returns stop", () => {
			const source = new TickSource(2);
			expect(source.state).to.equal("stopped");
			source.dispose();
		});
	});

	context("Ticks", () => {
		it("ticks are 0 before started", () => {
			const source = new TickSource();
			expect(source.ticks).to.equal(0);
			source.dispose();
		});

		it("can set ticks", () => {
			const source = new TickSource();
			expect(source.ticks).to.equal(0);
			source.ticks = 10;
			expect(source.ticks).to.equal(10);
			source.dispose();
		});

		it("ticks increment at the rate of the frequency after started", () => {
			return Offline(() => {
				const source = new TickSource();
				source.start(0);
				return (time) => {
					expect(source.ticks).to.be.closeTo(time, 0.1);
				};
			}, 0.5);
		});

		it("ticks return to 0 after stopped", () => {
			return Offline(() => {
				const source = new TickSource(2);
				source.start(0).stop(0.4);
				return (time) => {
					if (time < 0.399) {
						expect(source.ticks).to.be.closeTo(2 * time, 0.01);
					} else if (time > 0.4) {
						expect(source.ticks).to.be.equal(0);
					}
				};
			}, 0.5);
		});

		it("returns the paused ticks when paused", () => {
			return Offline(() => {
				const source = new TickSource(2);
				source.start(0).pause(0.4);
				let pausedTicks = -1;
				return (time) => {
					if (time < 0.4) {
						pausedTicks = source.ticks;
						expect(source.ticks).to.be.closeTo(2 * time, 0.01);
					} else {
						expect(source.ticks).to.be.closeTo(pausedTicks, 0.01);
					}
				};
			}, 0.5);
		});

		it("reports the restart offset just after a stop and start at the same time", () => {
			const source = new TickSource(3);
			source.start(0);
			source.stop(1);
			source.start(1, 10);
			expect(source.getTicksAtTime(1)).to.be.closeTo(10, 0.01);
			// the first tick time of the restarted period is computed from the
			// frequency integral and can land a rounding error after the start
			expect(source.getTicksAtTime(1 + 1e-12)).to.be.closeTo(10, 0.01);
			expect(source.getTicksAtTime(1.5)).to.be.closeTo(11.5, 0.01);
			source.dispose();
		});

		it("ticks restart at 0 when started after stop", () => {
			const source = new TickSource(3);
			source.start(0).stop(1).start(2);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.5)).to.be.closeTo(1.5, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(3, 0.01);
			source.dispose();
		});

		it("ticks remain the same after paused", () => {
			const source = new TickSource(3);
			source.start(0).pause(1);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.5)).to.be.closeTo(1.5, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(3, 0.01);
			source.dispose();
		});

		it("ticks resume where they were paused", () => {
			const source = new TickSource(2);
			source.start(0).pause(1).start(2);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.5)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(6, 0.01);
			source.dispose();
		});

		it("ticks return to 0 after pause then stopped", () => {
			const source = new TickSource(2);
			source.start(0).pause(1).start(2).stop(3);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.5)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(0, 0.01);
			source.dispose();
		});

		it("handles multiple starts/stops", () => {
			const source = new TickSource(1);
			source.start(0).stop(0.3).start(0.4).stop(0.5).start(0.6);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.1)).to.be.closeTo(0.1, 0.01);
			expect(source.getTicksAtTime(0.2)).to.be.closeTo(0.2, 0.01);
			expect(source.getTicksAtTime(0.3)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.4)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.5)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.6)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.7)).to.be.closeTo(0.1, 0.01);
			expect(source.getTicksAtTime(0.8)).to.be.closeTo(0.2, 0.01);
			source.dispose();
		});

		it("can get ticks when started with an offset", () => {
			const source = new TickSource(1);
			source.start(0, 2).stop(3).start(5, 1);
			expect(source.getTicksAtTime(0)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(6)).to.be.closeTo(2, 0.01);
			source.dispose();
		});

		it("can invoke stop multiple times, takes the last invocation", () => {
			const source = new TickSource(1);
			source.start(0).stop(3).stop(2).stop(4);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(6)).to.be.closeTo(0, 0.01);
			source.dispose();
		});

		it("stop() uses exact timestamp lookup without Timeline epsilon lookahead", () => {
			const source = new TickSource(1);
			source
				.start(0)
				.stop(0.5)
				.start(1 + 5e-7);
			source.stop(1);
			expect(source.getStateAtTime(0.75)).to.equal("started");
			expect(source.getTicksAtTime(0.75)).to.be.closeTo(0.75, 1e-6);
			expect(source.getStateAtTime(1)).to.equal("stopped");
			expect(source.getTicksAtTime(2)).to.equal(0);
			source.dispose();
		});

		it("can set multiple setTicksAtTime", () => {
			const source = new TickSource(1);
			source.start(0, 1).pause(3);
			source.setTicksAtTime(1, 4);
			source.stop(5).start(6);
			source.setTicksAtTime(2, 7);
			expect(source.getTicksAtTime(0)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(3.5)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(6)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(6.5)).to.be.closeTo(0.5, 0.01);
			expect(source.getTicksAtTime(7)).to.be.closeTo(2, 0.01);
			source.dispose();
		});

		it("can pass start offset", () => {
			const source = new TickSource(2);
			source.start(0, 2).pause(1).start(2, 1);
			expect(source.getTicksAtTime(0)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(5, 0.01);
			source.dispose();
		});

		it("can set ticks at any point", () => {
			const source = new TickSource(2);
			source.start(0, 2).pause(1).start(2);
			source.setTicksAtTime(10, 1.5);
			source.setTicksAtTime(2, 3.5);
			expect(source.getTicksAtTime(0)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(10, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(12, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(5, 0.01);
			source.dispose();
		});

		it("get the time of the ticks", () => {
			const source = new TickSource(2);
			source.start(0, 2).pause(1).start(2);
			source.setTicksAtTime(10, 1.5);
			source.setTicksAtTime(2, 3.5);
			expect(source.getTimeOfTick(2, 0.9)).to.be.closeTo(0, 0.01);
			expect(source.getTimeOfTick(4, 0.9)).to.be.closeTo(1, 0.01);
			expect(source.getTimeOfTick(10, 3)).to.be.closeTo(2, 0.01);
			expect(source.getTimeOfTick(12, 3)).to.be.closeTo(3, 0.01);
			expect(source.getTimeOfTick(3, 4)).to.be.closeTo(4, 0.01);
			expect(source.getTimeOfTick(5, 4)).to.be.closeTo(5, 0.01);
			source.dispose();
		});

		it("computes exact getTimeOfTick after pause and resume without pause-duration drift", () => {
			const source = new TickSource(2);
			source.start(0).pause(1).start(2);
			// [0, 1): ticks 0..2; paused [1, 2) at 2 ticks; resumes at t=2 with 2 ticks
			expect(source.getTimeOfTick(1, 0.25)).to.be.closeTo(0.5, 1e-6);
			expect(source.getTimeOfTick(2, 2.25)).to.be.closeTo(2.0, 1e-6);
			expect(source.getTimeOfTick(3, 2.25)).to.be.closeTo(2.5, 1e-6);
			expect(source.getTimeOfTick(4, 2.25)).to.be.closeTo(3.0, 1e-6);

			// Multiple pauses accumulate correctly
			source.pause(3).start(4);
			// At t=4, accumulated ticks = 2 + 2 = 4; tick 6 lands at t=5
			expect(source.getTimeOfTick(6, 4.25)).to.be.closeTo(5.0, 1e-6);
			source.dispose();
		});

		it("computes exact getTimeOfTick after pause and resume during a frequency ramp", () => {
			const source = new TickSource(2);
			source.frequency.setValueAtTime(2, 0);
			source.frequency.linearRampToValueAtTime(4, 4);
			source.start(0).pause(1).start(2);
			// [0, 1]: freq ramps 2 -> 2.5 Hz => ticksAt(1) = 0.5*(2+2.5)*1 = 2.25
			// Resumes at t=2 where freq=3 Hz; over [2, 4] freq ramps 3 -> 4 Hz (+7 ticks => 9.25 at t=4)
			expect(source.getTimeOfTick(2.25, 2.5)).to.be.closeTo(2.0, 1e-6);
			expect(source.getTimeOfTick(9.25, 2.5)).to.be.closeTo(4.0, 1e-6);
			// Mid-ramp at t=3: freq(3)=3.5 Hz, ticks = 2.25 + 0.5*(3+3.5)*1 = 5.5
			expect(source.getTimeOfTick(5.5, 2.5)).to.be.closeTo(3.0, 1e-6);
			source.dispose();
		});

		it("can cancel scheduled events", () => {
			const source = new TickSource(1);
			source.start(0).stop(3);
			source.setTicksAtTime(10, 2);
			source.cancel(1);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(5, 0.01);
			expect(source.getTicksAtTime(6)).to.be.closeTo(6, 0.01);
			source.dispose();
		});

		it("will recompute memoized values when events are modified", () => {
			const source = new TickSource(1);
			source.start(3).pause(4);
			expect(source.getTicksAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(1, 0.01);
			source.start(1).pause(2);
			expect(source.getTicksAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(1, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(2, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(2, 0.01);
			source.setTicksAtTime(3, 1);
			expect(source.getTicksAtTime(1)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(5, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(5, 0.01);
			source.cancel(4);
			expect(source.getTicksAtTime(1)).to.be.closeTo(3, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(5, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(6, 0.01);
			source.dispose();
		});

		it("invalidates memoized ticks when frequency schedule changes", () => {
			const source = new TickSource(1);
			source.start(0).pause(1).start(2);
			// Populate memo at pause t=1 with initial 1 Hz rate
			expect(source.getTicksAtTime(1.5)).to.be.closeTo(1, 1e-6);
			expect(source.getTicksAtTime(3)).to.be.closeTo(2, 1e-6);

			// Change frequency over [0, 1] after memo was populated
			source.frequency.setValueAtTime(3, 0);
			expect(source.getTicksAtTime(1.5)).to.be.closeTo(3, 1e-6);
			expect(source.getTicksAtTime(3)).to.be.closeTo(6, 1e-6);

			// Schedule a ramp, memoize, then cancelScheduledValues
			source.frequency.linearRampToValueAtTime(5, 1);
			expect(source.getTicksAtTime(1.5)).to.be.closeTo(4, 1e-6);
			source.frequency.cancelScheduledValues(0.5);
			expect(source.getTicksAtTime(1.5)).to.be.closeTo(3, 1e-6);
			source.dispose();
		});

		it("discards memoized ticks and seconds superseded by a later stop", () => {
			const source = new TickSource(2);
			source.start(0).pause(1).stop(2).start(3);
			// Populate memos at pause t=1
			expect(source.getTicksAtTime(1.5)).to.be.closeTo(2, 1e-6);
			expect(source.getSecondsAtTime(1.5)).to.be.closeTo(1, 1e-6);
			// Queries after stop(2) must reset to 0 rather than reusing pause@1 memo
			expect(source.getTicksAtTime(2)).to.be.closeTo(0, 1e-6);
			expect(source.getSecondsAtTime(2)).to.be.closeTo(0, 1e-6);
			expect(source.getTicksAtTime(3.5)).to.be.closeTo(1, 1e-6);
			expect(source.getSecondsAtTime(3.5)).to.be.closeTo(0.5, 1e-6);
			// Re-stopping later invalidates any memo from the replaced stop
			const source2 = new TickSource(1);
			source2.start(0).stop(3);
			expect(source2.getTicksAtTime(3.5)).to.be.closeTo(0, 1e-6);
			source2.stop(4);
			expect(source2.getTicksAtTime(3.5)).to.be.closeTo(3.5, 1e-6);
			expect(source2.getSecondsAtTime(3.5)).to.be.closeTo(3.5, 1e-6);
			source.dispose();
			source2.dispose();
		});

		it("handles sub-microsecond queries before stop and seeks while paused or stopped", () => {
			const source = new TickSource(2);
			source.start(0).pause(1).stop(2);
			// Populate memo at pause t=1
			expect(source.getTicksAtTime(1.2)).to.be.closeTo(2, 1e-6);
			// Sub-epsilon before stop(2) must still report paused value, not 0
			expect(source.getTicksAtTime(2 - 1e-7)).to.be.closeTo(2, 1e-6);
			expect(source.getSecondsAtTime(2 - 1e-7)).to.be.closeTo(1, 1e-6);
			// Seeking while paused after a populated memo applies the offset
			source.setTicksAtTime(10, 1.5);
			expect(source.getTicksAtTime(1.8)).to.be.closeTo(10, 1e-6);
			expect(source.getSecondsAtTime(1.8)).to.be.closeTo(5, 1e-6);
			// Seeking while stopped applies the offset
			source.setTicksAtTime(4, 2.5);
			expect(source.getTicksAtTime(3)).to.be.closeTo(4, 1e-6);
			expect(source.getSecondsAtTime(3)).to.be.closeTo(2, 1e-6);
			source.dispose();
		});
	});

	context("forEachTickBetween", () => {
		it("invokes a callback function when started", () => {
			const source = new TickSource(1);
			source.start(0);
			let wasCalled = false;
			source.forEachTickBetween(0, 2, () => {
				wasCalled = true;
			});
			expect(wasCalled).to.equal(true);
			source.dispose();
		});

		it("does not invoke callback when not overlapping with tick", () => {
			const source = new TickSource(1);
			source.start(0);
			let wasCalled = false;
			source.forEachTickBetween(1.1, 2, () => {
				wasCalled = true;
			});
			expect(wasCalled).to.equal(false);
			source.dispose();
		});

		it("iterates only at times when the state is 'started'", () => {
			const source = new TickSource(4);
			source.start(0.2).pause(2).start(3.5).stop(5);
			let iterations = 0;
			const expectedTimes = [
				1.2, 1.45, 1.7, 1.95, 3.5, 3.75, 4, 4.25, 4.5, 4.75,
			];
			const expectedTicks = [4, 5, 6, 7, 7, 8, 9, 10, 11, 12];
			source.forEachTickBetween(1, 7, (time, ticks) => {
				expect(time).to.be.closeTo(expectedTimes[iterations], 0.001);
				expect(ticks).to.equal(expectedTicks[iterations]);
				iterations++;
			});
			expect(iterations).to.equal(expectedTimes.length);
			source.dispose();
		});

		it("can start at time = 0", () => {
			const source = new TickSource(1);
			source.start(0);
			let iterations = 0;
			source.forEachTickBetween(0, 0.1, () => {
				iterations++;
			});
			expect(iterations).to.equal(1);
			source.dispose();
		});

		it("can throw an error in the callback but still invokes all loops", () => {
			const source = new TickSource(1);
			source.start(0);
			expect(() => {
				source.forEachTickBetween(0, 3, () => {
					throw new Error("should throw");
				});
			}).throws(Error);
			source.dispose();
		});

		it("iterates once per tick", () => {
			const source = new TickSource(1);
			source.start(0.5);
			let iterations = 0;
			source.forEachTickBetween(0, 2, () => {
				iterations++;
			});
			expect(iterations).to.equal(2);
			source.dispose();
		});

		it("passes time and tick into the callback", () => {
			const source = new TickSource(2);
			source.start(0.5);
			let iterations = 0;
			const times = [0.5, 1.0, 1.5];
			source.forEachTickBetween(0, 2, (time, ticks) => {
				expect(times[ticks]).to.be.closeTo(time, 0.001);
				iterations++;
			});
			expect(iterations).to.equal(3);
			source.dispose();
		});

		it("ticks = 0 when restarted", () => {
			const source = new TickSource(1);
			source.start(0.5).stop(1).start(2);
			let iterations = 0;
			const expectedTicks = [0, 0, 1];
			const expectedTimes = [0.5, 2, 3];
			source.forEachTickBetween(0, 3.1, (time, ticks) => {
				expect(time).to.be.closeTo(expectedTimes[iterations], 0.001);
				expect(ticks).to.equal(expectedTicks[iterations]);
				iterations++;
			});
			expect(iterations).to.equal(expectedTicks.length);
			source.dispose();
		});

		it("ticks resume after pause when restarted", () => {
			const source = new TickSource(1);
			source.start(0.5).pause(2).start(3);
			let iterations = 0;
			const expectedTicks = [0, 1, 2];
			const expectedTimes = [0.5, 1.5, 3];
			source.forEachTickBetween(0, 3.1, (time, ticks) => {
				expect(time).to.be.closeTo(expectedTimes[iterations], 0.001);
				expect(ticks).to.equal(expectedTicks[iterations]);
				iterations++;
			});
			expect(iterations).to.equal(expectedTicks.length);
			source.dispose();
		});

		it("handles start and stop", () => {
			const source = new TickSource(2);
			source.start(0.5).stop(2);
			let iterations = 0;
			const times = [0.5, 1.0, 1.5];
			source.forEachTickBetween(0, 3, (time, ticks) => {
				expect(times[ticks]).to.be.closeTo(time, 0.001);
				iterations++;
			});
			expect(iterations).to.equal(3);
			source.dispose();
		});

		it("handles multiple start and stop", () => {
			const source = new TickSource(2);
			source.start(0.5).stop(2).start(2.5).stop(4.1);
			let iterations = 0;
			const times = [0.5, 1.0, 1.5, 2.5, 3, 3.5, 4];
			source.forEachTickBetween(0, 10, (time) => {
				expect(times[iterations]).to.be.closeTo(time, 0.001);
				iterations++;
			});
			expect(iterations).to.equal(times.length);
			source.dispose();
		});

		it("works with a frequency ramp", () => {
			const source = new TickSource(1);
			source.frequency.setValueAtTime(1, 0);
			source.frequency.linearRampToValueAtTime(4, 1);
			source.start(0.5);
			let iterations = 0;
			const times = [0.5, 0.833, 1.094, 1.344, 1.594, 1.844];
			source.forEachTickBetween(0, 2, (time, ticks) => {
				expect(time).to.be.closeTo(times[ticks], 0.001);
				iterations++;
			});
			expect(iterations).to.equal(times.length);
			source.dispose();
		});

		it("can start with a tick offset", () => {
			const source = new TickSource(10);
			source.start(0.5, 5);
			let iterations = 0;
			source.forEachTickBetween(0, 2, (time, ticks) => {
				expect(ticks).to.be.gte(5);
				iterations++;
			});
			expect(iterations).to.equal(15);
			source.dispose();
		});

		it("can handle multiple starts with tick offsets", () => {
			const source = new TickSource(1);
			source.start(0.5, 10).stop(2).start(3, 1);
			let iterations = 0;
			const expectedTimes = [0.5, 1.5, 3];
			const expectedTicks = [10, 11, 1];
			source.forEachTickBetween(0, 4, (time, ticks) => {
				expect(time).to.be.closeTo(expectedTimes[iterations], 0.001);
				expect(ticks).to.equal(expectedTicks[iterations]);
				iterations++;
			});
			expect(iterations).to.equal(expectedTicks.length);
			source.dispose();
		});

		it("can set ticks after start", () => {
			const source = new TickSource(1);
			source.start(0.4, 3);
			source.setTicksAtTime(1, 1.4);
			source.setTicksAtTime(10, 3);
			let iterations = 0;
			const expectedTicks = [3, 1, 2, 10];
			source.forEachTickBetween(0, 4, (time, ticks) => {
				expect(ticks).to.equal(expectedTicks[iterations]);
				iterations++;
			});
			expect(iterations).to.equal(expectedTicks.length);
			source.dispose();
		});

		it("can pass in the frequency", () => {
			const source = new TickSource(20);
			source.start(0.5);
			let iterations = 0;
			let lastTime = 0.5;
			source.forEachTickBetween(0.51, 2.01, (time) => {
				expect(time - lastTime).to.be.closeTo(0.05, 0.001);
				lastTime = time;
				iterations++;
			});
			expect(iterations).to.equal(30);
			source.dispose();
		});

		it("can iterate from later in the timeline", () => {
			const source = new TickSource(1);
			source.start(0.2);
			let iterations = 0;
			source.forEachTickBetween(100, 101, (time, ticks) => {
				expect(ticks).to.equal(100);
				expect(time).to.be.closeTo(100.2, 0.001);
				iterations++;
			});
			expect(iterations).to.equal(1);
			source.dispose();
		});

		it("always increments by 1 at a fixed rate", () => {
			const source = new TickSource(960);
			source.start(0);
			let previousTick = -1;
			let previousTime = -1;
			source.forEachTickBetween(1000, 1010, (time, ticks) => {
				expect(time).to.be.gt(previousTime);
				if (previousTick !== -1) {
					expect(ticks - previousTick).to.equal(1);
				}
				previousTick = ticks;
				previousTime = time;
			});
			source.dispose();
		});

		it("always increments by 1 when linearly changing rate", () => {
			const source = new TickSource(200);
			source.frequency.setValueAtTime(200, 0);
			source.frequency.linearRampToValueAtTime(1000, 100);
			source.start(10);
			let previousTick = -1;
			let previousTime = -1;
			source.forEachTickBetween(10, 30, (time, ticks) => {
				expect(time).to.be.gt(previousTime);
				expect(ticks - previousTick).to.equal(1);
				previousTick = ticks;
				previousTime = time;
			});
			source.dispose();
		});

		it("always increments by 1 when setting values", () => {
			const source = new TickSource(200);
			source.frequency.setValueAtTime(300, 0);
			source.frequency.setValueAtTime(3, 0.1);
			source.frequency.setValueAtTime(100, 0.2);
			source.frequency.setValueAtTime(10, 0.3);
			source.frequency.setValueAtTime(1000, 0.4);
			source.frequency.setValueAtTime(1, 0.5);
			source.frequency.setValueAtTime(50, 0.6);
			source.start(0);
			let previousTick = -1;
			let previousTime = -1;
			source.forEachTickBetween(0, 10, (time, ticks) => {
				expect(time).to.be.gt(previousTime);
				expect(ticks - previousTick).to.equal(1);
				previousTick = ticks;
				previousTime = time;
			});
			source.dispose();
		});

		it("does not fire duplicate ticks across consecutive windows at a tick boundary", () => {
			// Reproduces the double-trigger bug from issues #1080/#1098/#1175.
			// At 400 ticks/sec (equivalent to BPM=125, PPQ=192), tick 7680 falls
			// at exactly t=19.2s.
			const source = new TickSource(400);
			source.start(0);

			const firedTicks: number[] = [];
			// Window 1 ends just above the tick-7680 boundary
			source.forEachTickBetween(
				19.19709750566994,
				19.20000000000101,
				(_, tick) => firedTicks.push(tick)
			);
			// Window 2 starts at exactly that same boundary
			source.forEachTickBetween(
				19.20000000000101,
				19.202902494332076,
				(_, tick) => firedTicks.push(tick)
			);

			const occurrences = firedTicks.filter((t) => t === 7680).length;
			expect(occurrences).to.equal(
				1,
				`tick 7680 should fire exactly once, but fired ${occurrences} times`
			);
			source.dispose();
		});

		it("fires every tick exactly once across many consecutive windows", () => {
			// At 2 Hz, ticks fall at 0, 0.5, 1.0, 1.5, 2.0.
			// Window boundaries are placed just above each tick time (tick + eps)
			// so every tick lands right at the end of one window and the start of the next.
			const source = new TickSource(2);
			source.start(0);

			const tickCount = new Map<number, number>();
			const record = (_: number, tick: number) => {
				tickCount.set(tick, (tickCount.get(tick) ?? 0) + 1);
			};

			// Non-overlapping consecutive windows whose boundaries sit just above
			// the tick times (0, 0.5, 1.0, 1.5, 2.0).
			const eps = 1e-10;
			source.forEachTickBetween(0, 0.5 + eps, record); // tick 0 (at 0.0) and tick 1 (at 0.5)
			source.forEachTickBetween(0.5 + eps, 1.0 + eps, record); // tick 2 (at 1.0)
			source.forEachTickBetween(1.0 + eps, 1.5 + eps, record); // tick 3 (at 1.5)
			source.forEachTickBetween(1.5 + eps, 2.0 + eps, record); // tick 4 (at 2.0)
			source.forEachTickBetween(2.0 + eps, 2.5, record); // tick 5 (at 2.5, not included)

			for (const [tick, count] of tickCount) {
				expect(count).to.equal(
					1,
					`tick ${tick} fired ${count} times instead of once`
				);
			}
			source.dispose();
		});

		it("does not skip the boundary tick when started between ticks (#1500)", () => {
			const block = 128 / 48000;
			const source = new TickSource(384);
			const start = 2 * block + 0.12;
			source.start(start);
			const fired: number[] = [];
			const boundary = (2 + 70) * block + 0.1;
			source.forEachTickBetween(start, boundary, (_, tick) =>
				fired.push(tick)
			);
			source.forEachTickBetween(boundary, boundary + 0.05, (_, tick) =>
				fired.push(tick)
			);
			expect(fired).to.include(
				64,
				"tick 64 at the window boundary was skipped"
			);
			source.dispose();
		});

		it("does not fire a tick twice when started more than half a tick past an integer tick (#1500)", () => {
			const source = new TickSource(2);
			const start = 0.35;
			source.start(start);
			const tickCount = new Map<number, number>();
			const record = (_: number, tick: number) => {
				tickCount.set(tick, (tickCount.get(tick) ?? 0) + 1);
			};
			const eps = 1e-10;
			let windowStart = start;
			for (let n = 1; n <= 8; n++) {
				const windowEnd = start + n * 0.5 + eps;
				source.forEachTickBetween(windowStart, windowEnd, record);
				windowStart = windowEnd;
			}
			for (const [tick, count] of tickCount) {
				expect(count).to.equal(
					1,
					`tick ${tick} fired ${count} times instead of once`
				);
			}
			source.dispose();
		});

		it("does not drop tick 0 when a window boundary overshoots start by sub-epsilon", () => {
			const source = new TickSource(384);
			source.start(2.0);
			const fired: Array<{ time: number; ticks: number }> = [];
			const overshoot = 2.0 + 1.33e-15;
			source.forEachTickBetween(1.984, overshoot, (time, ticks) => {
				fired.push({ time, ticks });
			});
			source.forEachTickBetween(overshoot, 2.016, (time, ticks) => {
				fired.push({ time, ticks });
			});
			const tick0Hits = fired.filter((e) => e.ticks === 0);
			expect(tick0Hits).to.have.lengthOf(1);
			expect(tick0Hits[0].time).to.equal(2.0);
			source.dispose();
		});

		it("does not emit a spurious tick at stop or pause when endTime overshoots by sub-epsilon", () => {
			const source = new TickSource(384);
			source.start(0).stop(2.0);
			const firedAtOrAfter2: Array<{ time: number; ticks: number }> = [];
			const overshoot = 2.0 + 1.33e-15;
			source.forEachTickBetween(1.984, overshoot, (time, ticks) => {
				if (time >= 2.0 - 1e-9) {
					firedAtOrAfter2.push({ time, ticks });
				}
			});
			source.forEachTickBetween(overshoot, 2.016, (time, ticks) => {
				firedAtOrAfter2.push({ time, ticks });
			});
			expect(firedAtOrAfter2).to.deep.equal([]);
			source.dispose();
		});

		it("fires tick 0 even when origin * freq / freq rounds down by 1 ULP", () => {
			// At 384 Hz (120 BPM, PPQ 192), (0.7 * 384) / 384 === 0.6999999999999998 < 0.7
			const source = new TickSource(384);
			source.start(0.7);
			const fired: Array<{ time: number; ticks: number }> = [];
			source.forEachTickBetween(0.7, 0.71, (time, ticks) => {
				fired.push({ time, ticks });
			});
			expect(fired.length).to.be.greaterThan(0);
			expect(fired[0].ticks).to.equal(0);
			expect(fired[0].time).to.equal(0.7);
			source.dispose();
		});

		it("does not fire a spurious tick at stop boundary for non-dyadic frequencies", () => {
			const source = new TickSource(3);
			source.start(0.1).stop(1.1);
			const fired: Array<{ time: number; ticks: number }> = [];
			source.forEachTickBetween(0, 2, (time, ticks) => {
				fired.push({ time, ticks });
			});
			// Ticks at 0.1 (0), 0.4333 (1), 0.7667 (2); must NOT fire tick 3 at stop time 1.1
			expect(fired.map((e) => e.ticks)).to.deep.equal([0, 1, 2]);
			source.dispose();
		});

		it("fires tick 0 exactly once across sub-epsilon micro-windows around start", () => {
			const source = new TickSource(2);
			source.start(0.5);
			const fired: number[] = [];
			const record = (_: number, tick: number) => fired.push(tick);
			source.forEachTickBetween(0.4, 0.5 - 5e-7, record);
			source.forEachTickBetween(0.5 - 5e-7, 0.5 + 5e-7, record);
			source.forEachTickBetween(0.5 + 5e-7, 0.9, record);
			expect(fired).to.deep.equal([0]);
			source.dispose();
		});

		it("halts immediately when stop(time) is called inside forEachTickBetween", () => {
			const source = new TickSource(384);
			source.start(0);
			const fired: Array<{ time: number; ticks: number }> = [];
			source.forEachTickBetween(0, 0.1, (time, ticks) => {
				fired.push({ time, ticks });
				source.stop(time);
			});
			expect(fired).to.deep.equal([{ time: 0, ticks: 0 }]);
			source.dispose();
		});

		it("halts immediately when pause(time) is called inside forEachTickBetween", () => {
			const source = new TickSource(10);
			source.start(0);
			const fired: Array<{ time: number; ticks: number }> = [];
			source.forEachTickBetween(0, 1, (time, ticks) => {
				fired.push({ time, ticks });
				if (ticks === 2) {
					source.pause(time);
				}
			});
			expect(fired.map((e) => e.ticks)).to.deep.equal([0, 1, 2]);
			expect(fired[2].time).to.be.closeTo(0.2, 1e-6);
			source.dispose();
		});

		it("delivers ticks for a re-entrant future start scheduled later in the same window", () => {
			const source = new TickSource(10);
			source.start(0);
			const fired: Array<{ time: number; ticks: number }> = [];
			source.forEachTickBetween(0, 0.5, (time, ticks) => {
				fired.push({ time, ticks });
				if (fired.length === 1) {
					source.pause(time);
					source.start(0.3);
				}
			});
			expect(fired).to.have.lengthOf(3);
			expect(fired.map((e) => e.ticks)).to.deep.equal([0, 0, 1]);
			expect(fired[0].time).to.be.closeTo(0, 1e-6);
			expect(fired[1].time).to.be.closeTo(0.3, 1e-6);
			expect(fired[2].time).to.be.closeTo(0.4, 1e-6);
			source.dispose();
		});

		it("advances strictly forward without infinite loop on re-entrant stop(time) and start(time)", () => {
			const source = new TickSource(10);
			source.start(0);
			const fired: Array<{ time: number; ticks: number }> = [];
			source.forEachTickBetween(0, 0.35, (time, ticks) => {
				fired.push({ time, ticks });
				source.stop(time);
				source.start(time);
			});
			expect(fired).to.have.lengthOf(4);
			expect(fired[0].time).to.be.closeTo(0, 1e-6);
			expect(fired[1].time).to.be.closeTo(0.1, 1e-6);
			expect(fired[2].time).to.be.closeTo(0.2, 1e-6);
			expect(fired[3].time).to.be.closeTo(0.3, 1e-6);
			source.dispose();
		});

		it("continues delivering ticks when a future stop is canceled inside the same window", () => {
			const source = new TickSource(10);
			source.start(0).stop(0.25);
			const fired: number[] = [];
			source.forEachTickBetween(0, 0.45, (_time, ticks) => {
				fired.push(ticks);
				if (ticks === 1) {
					source.cancel(0.2);
				}
			});
			expect(fired).to.deep.equal([0, 1, 2, 3, 4]);
			source.dispose();
		});

		it("continues seamlessly when setTicksAtTime wraps ticks inside a callback", () => {
			const source = new TickSource(10);
			source.start(0);
			const fired: number[] = [];
			source.forEachTickBetween(0, 0.55, (time, ticks) => {
				if (ticks >= 2) {
					source.setTicksAtTime(0, time);
					ticks = 0;
				}
				fired.push(ticks);
			});
			expect(fired).to.deep.equal([0, 1, 0, 1, 0, 1]);
			source.dispose();
		});

		it("emits an integer tick before a sub-microsecond pause while still suppressing stop-boundary rounding", () => {
			const source = new TickSource(384);
			source
				.start(0)
				.pause(0.5 + 5e-7)
				.start(1.0)
				.stop(1.5);
			const prePauseAtHalf: Array<{ time: number; ticks: number }> = [];
			source.forEachTickBetween(0.49, 0.6, (time, ticks) => {
				if (ticks === 192) {
					prePauseAtHalf.push({ time, ticks });
				}
			});
			expect(prePauseAtHalf).to.have.lengthOf(1);
			expect(prePauseAtHalf[0].time).to.be.closeTo(0.5, 1e-12);

			// Split across sub-microsecond micro-windows where nextStopTime is visible via lookahead
			const splitHits: Array<{ time: number; ticks: number }> = [];
			const record192 = (time: number, ticks: number) => {
				if (ticks === 192) {
					splitHits.push({ time, ticks });
				}
			};
			source.forEachTickBetween(0.49, 0.5 + 2e-7, record192);
			source.forEachTickBetween(0.5 + 2e-7, 0.6, record192);
			expect(splitHits).to.have.lengthOf(1);
			expect(splitHits[0].time).to.be.closeTo(0.5, 1e-12);
			source.dispose();

			// 44.1 kHz render-quantum boundary k=3256 lands ~0.7086us after tick 3629 at 384 ticks/s
			const quantumSource = new TickSource(384);
			const quantumPause = (3256 * 128) / 44100;
			quantumSource.start(0).pause(quantumPause);
			const quantumHits: Array<{ time: number; ticks: number }> = [];
			quantumSource.forEachTickBetween(9.44, 9.46, (time, ticks) => {
				if (ticks === 3629) {
					quantumHits.push({ time, ticks });
				}
			});
			expect(quantumHits).to.have.lengthOf(1);
			expect(quantumHits[0].time).to.be.closeTo(3629 / 384, 1e-12);
			quantumSource.dispose();

			// Exact stop and stops within relative 1e-12 tolerance remain suppressed
			const exactStop = new TickSource(384);
			exactStop.start(0).stop(0.5);
			const exactStopTicks: number[] = [];
			exactStop.forEachTickBetween(0.49, 0.6, (_time, ticks) => {
				exactStopTicks.push(ticks);
			});
			expect(exactStopTicks).to.not.include(192);
			exactStop.dispose();

			const tinyStop = new TickSource(384);
			tinyStop.start(0).stop(0.5 + 5e-13);
			const tinyStopTicks: number[] = [];
			tinyStop.forEachTickBetween(0.49, 0.6, (_time, ticks) => {
				tinyStopTicks.push(ticks);
			});
			expect(tinyStopTicks).to.not.include(192);
			tinyStop.dispose();

			const scaledStop = new TickSource(384);
			scaledStop.start(0).stop(10 + 5e-12);
			const scaledStopTicks: number[] = [];
			scaledStop.forEachTickBetween(9.99, 10.05, (_time, ticks) => {
				scaledStopTicks.push(ticks);
			});
			expect(scaledStopTicks).to.not.include(3840);
			scaledStop.dispose();
		});

		it("does not drop an integer-tick Transport event or its sub-tick event across a sub-microsecond pause", async () => {
			const beatHits: number[] = [];
			const prePauseSubTickHits: number[] = [];
			const postPauseSubTickHits: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.schedule((time) => beatHits.push(time), 0.5);
				transport.schedule(
					(time) => prePauseSubTickHits.push(time),
					"192.0001i"
				);
				transport.schedule(
					(time) => postPauseSubTickHits.push(time),
					"192.5i"
				);
				transport
					.start(0)
					.pause(0.5 + 5e-7)
					.start(1.0)
					.stop(1.5);
			}, 1.6);
			expect(beatHits).to.have.lengthOf(1);
			expect(beatHits[0]).to.be.closeTo(0.5, 1e-9);
			expect(prePauseSubTickHits).to.have.lengthOf(1);
			expect(prePauseSubTickHits[0]).to.be.closeTo(
				0.5 + 0.0001 / 384,
				1e-9
			);
			expect(postPauseSubTickHits).to.have.lengthOf(1);
			expect(postPauseSubTickHits[0]).to.be.closeTo(
				1.0 + 0.5 / 384 - 5e-7,
				1e-9
			);

			// Exact integer-tick pause still defers beat 192 to resume once
			const exactPauseHits: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.schedule((time) => exactPauseHits.push(time), 0.5);
				transport.start(0).pause(0.5).start(1.0).stop(1.5);
			}, 1.6);
			expect(exactPauseHits).to.have.lengthOf(1);
			expect(exactPauseHits[0]).to.be.closeTo(1.0, 1e-9);

			// Exact integer-tick stop still suppresses beat 192
			const exactStopHits: number[] = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				transport.schedule((time) => exactStopHits.push(time), 0.5);
				transport.start(0).stop(0.5);
			}, 0.6);
			expect(exactStopHits).to.deep.equal([]);
		});
	});

	context("Seconds", () => {
		it("get the elapsed time in seconds", () => {
			return Offline(() => {
				const source = new TickSource(1).start(0);
				return (time) => {
					expect(source.seconds).to.be.closeTo(time, 0.01);
				};
			}, 2);
		});

		it("seconds is 0 before starting", () => {
			const source = new TickSource(1);
			expect(source.seconds).to.be.closeTo(0, 0.001);
			source.dispose();
		});

		it("can set the seconds", () => {
			const source = new TickSource(1);
			expect(source.seconds).to.be.closeTo(0, 0.001);
			source.dispose();
		});

		it("seconds pauses at last second count", () => {
			const source = new TickSource(1);
			source.start(0).pause(1);
			expect(source.getSecondsAtTime(0)).to.be.closeTo(0, 0.001);
			expect(source.getSecondsAtTime(1)).to.be.closeTo(1, 0.001);
			expect(source.getSecondsAtTime(2)).to.be.closeTo(1, 0.001);
			source.dispose();
		});

		it("can handle multiple pauses", () => {
			const source = new TickSource(1);
			source.start(0).pause(1).start(2).pause(3).start(4).stop(6);
			expect(source.getSecondsAtTime(0)).to.be.closeTo(0, 0.001);
			expect(source.getSecondsAtTime(1)).to.be.closeTo(1, 0.001);
			expect(source.getSecondsAtTime(2)).to.be.closeTo(1, 0.001);
			expect(source.getSecondsAtTime(2.5)).to.be.closeTo(1.5, 0.001);
			expect(source.getSecondsAtTime(3)).to.be.closeTo(2, 0.001);
			expect(source.getSecondsAtTime(4.5)).to.be.closeTo(2.5, 0.001);
			expect(source.getSecondsAtTime(5)).to.be.closeTo(3, 0.001);
			expect(source.getSecondsAtTime(6)).to.be.closeTo(0, 0.001);
			source.dispose();
		});

		it("get the elapsed time in seconds when starting in the future", () => {
			return Offline(() => {
				const source = new TickSource(1).start(0.1);
				return (time) => {
					if (time < 0.1) {
						expect(source.seconds).to.be.closeTo(0, 0.001);
					} else {
						expect(source.seconds).to.be.closeTo(time - 0.1, 0.01);
					}
				};
			}, 2);
		});

		it("handles multiple starts and stops", () => {
			const source = new TickSource(1)
				.start(0)
				.stop(0.5)
				.start(1)
				.stop(1.5);
			expect(source.getSecondsAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getSecondsAtTime(0.4)).to.be.closeTo(0.4, 0.01);
			expect(source.getSecondsAtTime(0.5)).to.be.closeTo(0, 0.01);
			expect(source.getSecondsAtTime(0.9)).to.be.closeTo(0, 0.01);
			expect(source.getSecondsAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getSecondsAtTime(1.4)).to.be.closeTo(0.4, 0.01);
			expect(source.getSecondsAtTime(1.5)).to.be.closeTo(0, 0.01);
			source.dispose();
		});

		it("will recompute memoized values when events are modified", () => {
			const source = new TickSource(1);
			source.start(3).pause(4);
			expect(source.getSecondsAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getSecondsAtTime(2)).to.be.closeTo(0, 0.01);
			expect(source.getSecondsAtTime(3)).to.be.closeTo(0, 0.01);
			expect(source.getSecondsAtTime(4)).to.be.closeTo(1, 0.01);
			expect(source.getSecondsAtTime(5)).to.be.closeTo(1, 0.01);
			source.start(1).pause(2);
			expect(source.getSecondsAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getSecondsAtTime(2)).to.be.closeTo(1, 0.01);
			expect(source.getSecondsAtTime(3)).to.be.closeTo(1, 0.01);
			expect(source.getSecondsAtTime(4)).to.be.closeTo(2, 0.01);
			expect(source.getSecondsAtTime(5)).to.be.closeTo(2, 0.01);
			source.cancel(4);
			expect(source.getSecondsAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getSecondsAtTime(2)).to.be.closeTo(1, 0.01);
			expect(source.getSecondsAtTime(3)).to.be.closeTo(1, 0.01);
			expect(source.getSecondsAtTime(4)).to.be.closeTo(2, 0.01);
			expect(source.getSecondsAtTime(5)).to.be.closeTo(3, 0.01);
			source.dispose();
		});

		it("returns 0 seconds at stop when frequency drops to 0 before stop", () => {
			const source = new TickSource({
				frequency: 120,
				units: "bpm",
			});
			source.frequency.multiplier = 192;
			source.frequency.setValueAtTime(120, 0);
			source.frequency.setValueAtTime(0, 1);
			source.start(0).stop(5);
			expect(source.getSecondsAtTime(5)).to.equal(0);
			expect(source.getSecondsAtTime(6)).to.equal(0);
			expect(source.getTicksAtTime(5)).to.equal(0);
			source.dispose();
		});

		it("does not append duplicate memos when start and pause share a timestamp", () => {
			const source = new TickSource(10);
			const source2 = new TickSource(2);
			try {
				source.start(0).pause(0).start(1);
				for (let i = 0; i < 200; i++) {
					const t = 1 + i * 0.01;
					expect(source.getTicksAtTime(t)).to.be.closeTo(
						(t - 1) * 10,
						1e-6
					);
					expect(source.getSecondsAtTime(t)).to.be.closeTo(
						t - 1,
						1e-6
					);
				}
				const internal = source as unknown as {
					_ticksAtTime: { length: number };
					_secondsAtTime: { length: number };
				};
				expect(internal._ticksAtTime.length).to.equal(1);
				expect(internal._secondsAtTime.length).to.equal(1);

				source2.start(0).pause(1).start(1).pause(1).start(1);
				for (let i = 0; i < 20; i++) {
					expect(source2.getTicksAtTime(2)).to.be.closeTo(4, 1e-6);
					expect(source2.getSecondsAtTime(2)).to.be.closeTo(2, 1e-6);
				}
				const internal2 = source2 as unknown as {
					_ticksAtTime: { length: number };
					_secondsAtTime: { length: number };
				};
				expect(internal2._ticksAtTime.length).to.equal(1);
				expect(internal2._secondsAtTime.length).to.equal(1);
			} finally {
				source.dispose();
				source2.dispose();
			}
		});
	});

	context("Frequency", () => {
		it("can automate frequency with setValueAtTime", () => {
			const source = new TickSource(1);
			source.start(0).stop(0.3).start(0.4).stop(0.5).start(0.6);
			source.frequency.setValueAtTime(2, 0.3);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.1)).to.be.closeTo(0.1, 0.01);
			expect(source.getTicksAtTime(0.2)).to.be.closeTo(0.2, 0.01);
			expect(source.getTicksAtTime(0.3)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.4)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.45)).to.be.closeTo(0.1, 0.01);
			expect(source.getTicksAtTime(0.5)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.6)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.7)).to.be.closeTo(0.2, 0.01);
			expect(source.getTicksAtTime(0.8)).to.be.closeTo(0.4, 0.01);
			source.dispose();
		});

		it("can automate frequency with linearRampToValueAtTime", () => {
			const source = new TickSource(1);
			source.start(0).stop(1).start(2);
			source.frequency.linearRampToValueAtTime(2, 2);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.5)).to.be.closeTo(0.56, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(2, 0.01);
			source.dispose();
		});

		it("can automate frequency with exponentialRampToValueAtTime", () => {
			const source = new TickSource(1);
			source.start(0).stop(1).start(2).stop(5);
			source.frequency.exponentialRampToValueAtTime(4, 2);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.5)).to.be.closeTo(0.6, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(4, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(8, 0.01);
			source.dispose();
		});

		it("can automate frequency with setTargetAtTime", () => {
			const source = new TickSource(1);
			source.start(0).stop(1).start(2).stop(5);
			source.frequency.setTargetAtTime(2, 1, 0.5);
			expect(source.getTicksAtTime(0)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(0.5)).to.be.closeTo(0.5, 0.01);
			expect(source.getTicksAtTime(1)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(2)).to.be.closeTo(0, 0.01);
			expect(source.getTicksAtTime(3)).to.be.closeTo(1.86, 0.01);
			expect(source.getTicksAtTime(4)).to.be.closeTo(3.73, 0.01);
			expect(source.getTicksAtTime(5)).to.be.closeTo(0, 0.01);
			source.dispose();
		});
	});
});
