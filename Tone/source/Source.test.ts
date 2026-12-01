import { expect } from "chai";

import { atTime, holdClock, Offline } from "../../test/helper/Offline.js";
import { ToneAudioBuffer } from "../core/context/ToneAudioBuffer.js";
import { getContext } from "../core/Global.js";
import { Seconds, Time } from "../core/type/Units.js";
import { noOp } from "../core/util/Interface.js";
import { Player } from "./buffer/Player.js";
import { OmniOscillator } from "./oscillator/OmniOscillator.js";
import { Oscillator } from "./oscillator/Oscillator.js";
import { Source, SourceOptions } from "./Source.js";

class RecordingSource extends Source<SourceOptions> {
	readonly name = "RecordingSource";
	starts: Array<{ time: Seconds; offset?: Seconds; duration?: Seconds }> = [];
	stops: Seconds[] = [];

	constructor() {
		super(Source.getDefaults());
	}

	protected _start(time: Time, offset?: Time, duration?: Time): void {
		this.starts.push({
			time: typeof time === "number" ? time : this.toSeconds(time),
			offset:
				offset !== undefined
					? typeof offset === "number"
						? offset
						: this.toSeconds(offset)
					: undefined,
			duration:
				duration !== undefined
					? typeof duration === "number"
						? duration
						: this.toSeconds(duration)
					: undefined,
		});
	}

	protected _stop(time: Time): void {
		this.stops.push(typeof time === "number" ? time : this.toSeconds(time));
	}

	protected _restart(time: Seconds, offset?: Time, duration?: Time): void {
		this._start(time, offset, duration);
	}
}

describe("Source", () => {
	it("can be started and stopped", () => {
		const source = new Oscillator();
		source.start(0);
		source.stop(1);
		source.dispose();
	});

	it("can be constructed with an options object", () => {
		const source = new Oscillator({
			volume: -20,
		});
		expect(source.volume.value).to.be.closeTo(-20, 0.1);
		source.dispose();
	});

	it("can be muted in the constructor options", () => {
		const source = new Oscillator({
			mute: true,
		});
		expect(source.mute).to.be.true;
		source.dispose();
	});

	it("can set the volume", () => {
		const source = new Oscillator();
		source.volume.value = -8;
		expect(source.volume.value).to.be.closeTo(-8, 0.1);
		source.dispose();
	});

	it("can mute and unmute the source", () => {
		const source = new Oscillator();
		source.volume.value = -8;
		source.mute = true;
		expect(source.mute).to.be.true;
		expect(source.volume.value).to.equal(-Infinity);
		source.mute = false;
		// returns the volume to what it was
		expect(source.volume.value).to.be.closeTo(-8, 0.1);
		source.dispose();
	});

	it("can get and set values with an object", () => {
		const source = new Oscillator();
		source.set({ volume: -10 });
		expect(source.get().volume).to.be.closeTo(-10, 0.1);
		source.dispose();
	});

	it("applies mute and volume atomically in set() regardless of key order and preserves mute on sibling errors", async () => {
		const silentOscBuffer = await Offline(() => {
			const osc = new Oscillator().toDestination().start(0);
			osc.set({ mute: true, volume: -12, frequency: 330 });
			expect(osc.mute).to.be.true;
			expect(osc.frequency.value).to.be.closeTo(330, 0.1);
		}, 0.05);
		expect(silentOscBuffer.isSilent()).to.be.true;

		const osc = new Oscillator({ volume: -6 });
		osc.set({ mute: true, volume: -12 });
		expect(osc.mute).to.be.true;
		osc.set({ volume: -18, mute: true });
		expect(osc.mute).to.be.true;
		expect(() =>
			osc.set({ mute: false, volume: 0, frequency: NaN })
		).to.throw(Error);
		expect(osc.mute).to.be.true;
		osc.set(osc.get());
		expect(osc.mute).to.be.true;
		osc.mute = false;
		expect(osc.volume.value).to.be.closeTo(-18, 0.01);
		osc.mute = true;
		osc.set({ mute: false, volume: -9 });
		expect(osc.mute).to.be.false;
		expect(osc.volume.value).to.be.closeTo(-9, 0.01);
		osc.dispose();
	});

	it("keeps OmniOscillator muted when constructed with mute: true", async () => {
		const silentOmniBuffer = await Offline(() => {
			const omni = new OmniOscillator({ mute: true, volume: -6 })
				.toDestination()
				.start(0);
			expect(omni.mute).to.be.true;
		}, 0.05);
		expect(silentOmniBuffer.isSilent()).to.be.true;

		const omni = new OmniOscillator({ mute: true, volume: -6 });
		expect(omni.mute).to.be.true;
		omni.mute = false;
		expect(omni.volume.value).to.be.closeTo(-6, 0.01);
		omni.dispose();
	});

	it("is initially stopped", () => {
		const source = new Oscillator();
		expect(source.state).to.equal("stopped");
		source.dispose();
	});

	it("cannot be scheduled to stop/start twice in a row", () => {
		return Offline(() => {
			const source = new Oscillator();
			source.start(0).start(1);
			source.stop(2).stop(3);
			source.dispose();
		});
	});

	it("can be scheduled with multiple starts/stops", () => {
		return Offline(() => {
			const source = new Oscillator();
			source.start(0).stop(0.5).start(0.75).stop(1).start(1.25).stop(1.5);
			return [
				atTime(0.1, () => {
					expect(source.state).to.equal("started");
				}),
				atTime(0.5, () => {
					expect(source.state).to.equal("stopped");
				}),
				atTime(0.8, () => {
					expect(source.state).to.equal("started");
				}),
				atTime(1, () => {
					expect(source.state).to.equal("stopped");
				}),
				atTime(1.25, () => {
					expect(source.state).to.equal("started");
				}),
				atTime(1.6, () => {
					expect(source.state).to.equal("stopped");
				}),
			];
		}, 2);
	});

	it("clamps start time to the currentTime", (done) => {
		const source = new Oscillator();
		expect(source.state).to.equal("stopped");
		source.start(0);
		setTimeout(() => {
			expect(source.state).to.equal("started");
			source.dispose();
			done();
		}, 10);
	});

	it("clamps stop time to the currentTime", (done) => {
		const source = new Oscillator();
		expect(source.state).to.equal("stopped");
		source.start(0);
		setTimeout(() => {
			expect(source.state).to.equal("started");
			source.stop(0);
			setTimeout(() => {
				expect(source.state).to.equal("stopped");
				source.dispose();
				done();
			}, 10);
		}, 10);
	});

	it("correctly returns the scheduled play state", () => {
		return Offline(() => {
			const source = new Oscillator();
			expect(source.state).to.equal("stopped");
			source.start(0).stop(0.5);

			return (time) => {
				if (time >= 0 && time < 0.5) {
					expect(source.state).to.equal("started");
				} else if (time > 0.5) {
					expect(source.state).to.equal("stopped");
				}
			};
		}, 0.6);
	});

	it("start needs to be greater than the previous start time", () => {
		return Offline(() => {
			const source = new Oscillator();
			source.start(0);
			expect(() => {
				source.start(0);
			}).to.throw(Error);
			source.dispose();
		});
	});

	context("sync", () => {
		const ramp = new Float32Array(getContext().sampleRate);
		ramp.forEach((val, index) => {
			ramp[index] = index / getContext().sampleRate;
		});
		const rampBuffer = ToneAudioBuffer.fromArray(ramp);

		it("can sync its start to the transport", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().start(0);
				expect(source.state).to.equal("stopped");
				transport.start(source.now());
				expect(source.state).to.equal("started");
				source.dispose();
				transport.stop();
			});
		});

		it("calling sync multiple times has no affect", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().sync().start(0);
				expect(source.state).to.equal("stopped");
				transport.start(source.now());
				expect(source.state).to.equal("started");
				source.dispose();
				transport.stop();
			});
		});

		it("can unsync after it was synced", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().start(0);
				source.unsync();
				transport.start();
				expect(source.state).to.equal("stopped");
			});
		});

		it("calling unsync multiple times has no affect", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().start(0);
				source.unsync().unsync();
				transport.start();
				expect(source.state).to.equal("stopped");
			});
		});

		it("can sync its stop to the transport", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().start(0);
				expect(source.state).to.equal("stopped");
				transport.start(0).stop(0.4);
				expect(source.state).to.equal("started");

				return (time) => {
					if (time > 0.4) {
						expect(source.state).to.equal("stopped");
					}
				};
			}, 0.5);
		});

		it("can schedule multiple starts/stops", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().start(0.1).stop(0.2).start(0.3);
				transport.start(0).stop(0.4);
				expect(source.state).to.equal("stopped");

				return (time) => {
					if (time > 0.1 && time < 0.19) {
						expect(source.state).to.equal("started");
					} else if (time > 0.2 && time < 0.29) {
						expect(source.state).to.equal("stopped");
					} else if (time > 0.3 && time < 0.39) {
						expect(source.state).to.equal("started");
					} else if (time > 0.4) {
						expect(source.state).to.equal("stopped");
					}
				};
			}, 0.6);
		});

		it.skip("can sync schedule multiple starts", () => {
			return Offline(({ transport }) => {
				const buff = ToneAudioBuffer.fromArray(
					new Float32Array(1024).map((v) => 1)
				);
				const source = new Player(buff);
				source.sync().start(0.1).start(0.3);
				transport.start(0);
				expect(source.state).to.equal("stopped");

				return [
					atTime(0.11, () => {
						expect(source.state).to.equal("started");
					}),
					atTime(0.31, () => {
						expect(source.state).to.equal("started");
					}),
				];
			}, 0.6);
		});

		it("has correct offset when the transport is started with an offset", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().start(0.3).stop(0.4);
				transport.start(0, 0.1);
				expect(source.state).to.equal("stopped");

				return (time) => {
					if (time > 0.21 && time < 0.29) {
						expect(source.state).to.equal("started");
					} else if (time > 0.31) {
						expect(source.state).to.equal("stopped");
					}
				};
			}, 0.5);
		});

		it("can start with an offset after the start time of the source", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().start(0);
				transport.start(0, 0.1);
				expect(source.state).to.equal("started");
				source.dispose();
			}, 0.1);
		});

		it("can sync its start to the transport after a delay", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().start(0.3);
				transport.start(0).stop(0.4);
				expect(source.state).to.equal("stopped");

				return (time) => {
					if (time > 0.3 && time < 0.39) {
						expect(source.state).to.equal("started");
					} else if (time > 0.4) {
						expect(source.state).to.equal("stopped");
					}
				};
			}, 0.6);
		});

		it("correct state when the transport position is changed", () => {
			return Offline(({ transport }) => {
				const source = new Oscillator();
				source.sync().start(0.3).stop(0.4);
				transport.start(0).stop(0.4);
				expect(source.state).to.equal("stopped");
				transport.seconds = 0.305;
				expect(source.state).to.equal("started");
				transport.seconds = 0.405;
				return atTime(0.01, () => {
					expect(source.state).to.equal("stopped");
				});
			}, 0.1);
		});

		it("gives the correct offset on time on start/stop events", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0.2, 0.1).stop(0.3);
				transport.start(0.2);
			}, 0.7);
			expect(output.getValueAtTime(0.41)).to.be.closeTo(0.1, 0.01);
			expect(output.getValueAtTime(0.45)).to.be.closeTo(0.15, 0.001);
			expect(output.getValueAtTime(0.5)).to.be.equal(0);
		});

		it("stops the playing source when the transport is stopped and restarted at the same time", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0);
				transport.start(0);
				return atTime(
					0.2,
					holdClock(transport, (time) => {
						transport.stop(time);
						transport.start(time, 0.5);
					})
				);
			}, 0.5);
			// before the restart the ramp plays from 0
			expect(output.getValueAtTime(0.1)).to.be.closeTo(0.1, 0.01);
			// after the restart only the source started at offset 0.5 plays;
			// if the first source were orphaned the two ramps would sum
			expect(output.getValueAtTime(0.3)).to.be.closeTo(0.6, 0.01);
			expect(output.getValueAtTime(0.4)).to.be.closeTo(0.7, 0.01);
		});

		it("stops a source whose start was pending in the same clock update as a pause (#1289)", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0.5);
				transport.start(0);
				// the clip's start tick at 0.5 and the pause at ~0.52 are
				// processed in the same clock update
				return atTime(
					0.52,
					holdClock(transport, (time) => {
						transport.pause(time);
					})
				);
			}, 1);
			expect(output.getValueAtTime(0.7)).to.equal(0);
			expect(output.getValueAtTime(0.9)).to.equal(0);
		});

		it("stops a source whose start was pending in the same clock update as a stop (#1289)", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0.5);
				transport.start(0);
				return atTime(
					0.52,
					holdClock(transport, (time) => {
						transport.stop(time);
					})
				);
			}, 1);
			expect(output.getValueAtTime(0.7)).to.equal(0);
			expect(output.getValueAtTime(0.9)).to.equal(0);
		});

		it("stops a source whose start was pending in the same clock update as a stop scheduled ahead of time", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0.5);
				transport.start(0);
				// stop scheduled in advance; the start tick at 0.5 and the
				// stop at 0.52 are both pending when the clock catches up
				transport.stop(0.52);
				return atTime(0.55, holdClock(transport, noOp));
			}, 1);
			expect(output.getValueAtTime(0.51)).to.be.closeTo(0.01, 0.005);
			expect(output.getValueAtTime(0.7)).to.equal(0);
			expect(output.getValueAtTime(0.9)).to.equal(0);
		});

		it("gives the correct offset on time on start/stop events when started with an offset", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0.2, 0.1).stop(0.4);
				transport.start(0.2, 0.1);
			}, 0.7);
			expect(output.getValueAtTime(0.21)).to.be.closeTo(0.0, 0.01);
			expect(output.getValueAtTime(0.31)).to.be.closeTo(0.1, 0.01);
			expect(output.getValueAtTime(0.41)).to.be.closeTo(0.2, 0.01);
			expect(output.getValueAtTime(0.45)).to.be.closeTo(0.25, 0.01);
			expect(output.getValueAtTime(0.51)).to.be.equal(0);
		});

		it("gives the correct offset on time on start/stop events invoked with a transport offset that's in the middle of the event", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0.2, 0.1).stop(0.4);
				transport.start(0, 0.3);
			}, 0.7);
			expect(output.getValueAtTime(0.01)).to.be.closeTo(0.2, 0.01);
			expect(output.getValueAtTime(0.05)).to.be.closeTo(0.25, 0.01);
			expect(output.getValueAtTime(0.11)).to.be.equal(0);
		});

		it("gives the correct duration when invoked with a transport offset that's in the middle of the event", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0.2, 0.1, 0.3);
				transport.start(0, 0.3);
			}, 0.7);
			expect(output.getValueAtTime(0.01)).to.be.closeTo(0.2, 0.01);
			expect(output.getValueAtTime(0.1)).to.be.closeTo(0.3, 0.01);
			expect(output.getValueAtTime(0.199)).to.be.closeTo(0.4, 0.01);
			expect(output.getValueAtTime(0.31)).to.be.equal(0);
		});

		it("stops at the right time when transport.stop is invoked before the scheduled stop", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0.2).stop(0.4);
				transport.start(0).stop(0.3);
			}, 0.7);
			expect(output.getValueAtTime(0.2)).to.be.closeTo(0.0, 0.01);
			expect(output.getValueAtTime(0.25)).to.be.closeTo(0.05, 0.01);
			expect(output.getValueAtTime(0.31)).to.be.equal(0);
		});

		it("invokes the right methods and offsets when the transport is seeked", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.sync().start(0.2);
				transport.start(0, 0.3);

				return atTime(0.1, () => {
					// seek forward in time
					transport.seconds = 0.1;
				});
			}, 0.7);
			expect(output.getValueAtTime(0.01)).to.be.closeTo(0.1, 0.01);
			expect(output.getValueAtTime(0.05)).to.be.closeTo(0.15, 0.01);
			expect(output.getValueAtTime(0.11)).to.be.closeTo(0.0, 0.01);
			expect(output.getValueAtTime(0.21)).to.be.closeTo(0.0, 0.01);
			expect(output.getValueAtTime(0.25)).to.be.closeTo(0.05, 0.01);
			expect(output.getValueAtTime(0.3)).to.be.closeTo(0.1, 0.01);
		});

		it("does not replay a clip synced at time 0 after stopping and restarting at a later offset (#1417)", async () => {
			let onStopCount = 0;
			await Offline(({ transport }) => {
				const source = new Player(rampBuffer).toDestination();
				source.onstop = () => {
					onStopCount++;
				};
				// rampBuffer duration is 1s. Sync at time 0 with duration 0.2s.
				// This clip only spans [0, 0.2]. At transport time 0.4, it is over.
				source.sync().start(0, 0, 0.2);
				transport.start(0, 0);

				return [
					atTime(0.25, () => {
						transport.stop();
					}),
					atTime(0.3, () => {
						// restart past the clip duration at offset 0.4
						transport.start(0.3, 0.4);
					}),
				];
			}, 0.5);

			expect(onStopCount).to.equal(1);
		});

		it("clears superseded future stop events when stopped earlier and restarted", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Oscillator(440).toDestination();
				source.sync().start(0).stop(1.0).stop(0.5).start(0.75);
				transport.start(0);
			}, 1.3);
			expect(output.getRmsAtTime(0.25)).to.be.greaterThan(0.1);
			expect(output.getRmsAtTime(0.6)).to.equal(0);
			expect(output.getRmsAtTime(0.85)).to.be.greaterThan(0.1);
			// Must remain audible past the canceled 1.0s stop
			expect(output.getRmsAtTime(1.15)).to.be.greaterThan(0.1);
		});

		it("clears a superseded future start event when stopped before it", async () => {
			const output = await Offline(({ transport }) => {
				const source = new Oscillator(440).toDestination();
				source.sync().start(0.5).stop(0.2);
				transport.start(0);
			}, 0.8);
			expect(output.isSilent()).to.be.true;
		});

		it("does not pass a negative offset on fractional-tick transport start at 0.7", async () => {
			let recorded: Array<{
				time: Seconds;
				offset?: Seconds;
				duration?: Seconds;
			}> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const source = new RecordingSource();
				recorded = source.starts;
				source.sync().start(0.7);
				const player = new Player(rampBuffer).toDestination();
				player.sync().start(0.7);
				transport.start(0, 0.7);
			}, 0.2);
			for (const call of recorded) {
				if (call.offset !== undefined) {
					expect(call.offset).to.be.at.least(0);
				}
			}
			expect(recorded.length).to.be.at.most(1);
		});

		it("does not pass a negative offset when transport starts sub-epsilon before source start", async () => {
			let recorded: Array<{
				time: Seconds;
				offset?: Seconds;
				duration?: Seconds;
			}> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const source = new RecordingSource();
				recorded = source.starts;
				source.sync().start(0.7);
				transport.start(0, 0.6999995);
			}, 0.2);
			for (const call of recorded) {
				if (call.offset !== undefined) {
					expect(call.offset).to.be.at.least(0);
				}
			}
		});

		it("does not double-start on fractional-tick transport start at 0.1", async () => {
			let recorded: Array<{
				time: Seconds;
				offset?: Seconds;
				duration?: Seconds;
			}> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const source = new RecordingSource();
				recorded = source.starts;
				source.sync().start(0.1);
				transport.start(0, 0.1);
			}, 0.2);
			expect(recorded).to.have.lengthOf(1);
			if (recorded[0].offset !== undefined) {
				expect(recorded[0].offset).to.be.at.least(0);
			}
		});

		it("still starts mid-event with exact positive offset when transport offset exceeds start time", async () => {
			let recorded: Array<{
				time: Seconds;
				offset?: Seconds;
				duration?: Seconds;
			}> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const source = new RecordingSource();
				recorded = source.starts;
				source.sync().start(0.7, 0.05);
				transport.start(0, 0.8);
			}, 0.2);
			expect(recorded).to.have.lengthOf(1);
			expect(recorded[0].offset).to.be.closeTo(0.15, 1e-6);
		});

		it("does not drop a synced start when transport offset is sub-microsecond after source start", async () => {
			let recorded: Array<{
				time: Seconds;
				offset?: Seconds;
				duration?: Seconds;
			}> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const source = new RecordingSource();
				recorded = source.starts;
				source.sync().start(0.7);
				transport.start(0, 0.7000005);
			}, 0.2);
			expect(recorded).to.have.lengthOf(1);
			expect(recorded[0].offset).to.be.closeTo(0.0000005, 1e-9);
		});

		it("does not drop a synced start at 0 when transport offset is sub-microsecond after 0", async () => {
			let recorded: Array<{
				time: Seconds;
				offset?: Seconds;
				duration?: Seconds;
			}> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const source = new RecordingSource();
				recorded = source.starts;
				source.sync().start(0);
				transport.start(0, 0.0000005);
			}, 0.2);
			expect(recorded).to.have.lengthOf(1);
			expect(recorded[0].offset).to.be.closeTo(0.0000005, 1e-9);
		});

		it("does not spuriously restart on 1-ULP roundtrip when transport starts at a synced stop or second start boundary", async () => {
			let stopBoundaryStarts: Array<{
				time: Seconds;
				offset?: Seconds;
				duration?: Seconds;
			}> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const source = new RecordingSource();
				stopBoundaryStarts = source.starts;
				source.sync().start(0.1).stop(0.7);
				transport.start(0, 0.7);
			}, 0.2);
			expect(stopBoundaryStarts).to.have.lengthOf(0);

			let secondStartStarts: Array<{
				time: Seconds;
				offset?: Seconds;
				duration?: Seconds;
			}> = [];
			await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const source = new RecordingSource();
				secondStartStarts = source.starts;
				source.sync().start(0.1).start(0.7);
				transport.start(0, 0.7);
			}, 0.2);
			expect(secondStartStarts).to.have.lengthOf(1);
		});
	});
});
