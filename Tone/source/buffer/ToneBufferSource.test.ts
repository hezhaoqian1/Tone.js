import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { atTime, Offline } from "../../../test/helper/Offline.js";
import { ToneAudioBuffer } from "../../core/context/ToneAudioBuffer.js";
import { getContext } from "../../core/Global.js";
import { ToneBufferSource } from "./ToneBufferSource.js";

const sampleRate = getContext().sampleRate;

describe("ToneBufferSource", () => {
	const buffer = new ToneAudioBuffer();

	const ones = new Float32Array(sampleRate * 0.5);
	ones.forEach((sample, index) => (ones[index] = 1));
	const onesBuffer = ToneAudioBuffer.fromArray(ones);

	beforeEach(() => {
		return buffer.load("./test/audio/sine.wav");
	});

	// run the common tests
	BasicTests(ToneBufferSource, buffer);

	it("matches a file", () => {
		return CompareToFile(() => {
			const source = new ToneBufferSource(buffer).toDestination();
			source.start(0).stop(0.2);
		}, "bufferSource.wav");
	});

	context("Constructor", () => {
		it("can be constructed with a Tone.Buffer", () => {
			const source = new ToneBufferSource(buffer);
			expect(source.buffer.get()).to.equal(buffer.get());
			source.dispose();
		});

		it("can be constructed with an AudioBuffer", () => {
			const source = new ToneBufferSource(buffer.get());
			expect(source.buffer.get()).to.equal(buffer.get());
			source.dispose();
		});

		it("can be created with an options object", () => {
			const source = new ToneBufferSource({
				url: buffer,
				loop: true,
				loopEnd: 0.2,
				loopStart: 0.1,
				playbackRate: 0.5,
			});
			expect(source.loop).to.equal(true);
			expect(source.loopEnd).to.equal(0.2);
			expect(source.loopStart).to.equal(0.1);
			expect(source.playbackRate.value).to.equal(0.5);
			source.dispose();
		});

		it("can be constructed with no arguments", () => {
			const source = new ToneBufferSource();
			source.dispose();
		});

		it("can set the buffer after construction", () => {
			const source = new ToneBufferSource();
			expect(source.buffer.loaded).is.equal(false);
			source.buffer = buffer;
			expect(source.buffer.loaded).is.equal(true);
			source.dispose();
		});

		it("can be constructed with a url and onload", (done) => {
			const source = new ToneBufferSource(
				"./test/audio/short_sine.wav",
				() => {
					expect(source.buffer.loaded).is.equal(true);
					source.dispose();
					done();
				}
			);
		});

		it("invokes onerror if no url", (done) => {
			const source = new ToneBufferSource({
				url: "./nosuchfile.wav",
				onerror() {
					source.dispose();
					done();
				},
			});
		});

		it("won't start or stop if there is no buffer", () => {
			const source = new ToneBufferSource();
			expect(() => {
				source.start();
			}).to.throw(Error);
			expect(() => {
				source.stop();
			}).to.throw(Error);
			source.dispose();
		});
	});

	context("Looping", () => {
		beforeEach(() => {
			return buffer.load("./test/audio/short_sine.wav");
		});

		it("can be set to loop", () => {
			const player = new ToneBufferSource();
			player.loop = true;
			expect(player.loop).is.equal(true);
			player.dispose();
		});

		it("loops the audio", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer);
				player.loop = true;
				player.toDestination();
				player.start(0);
			}, buffer.duration * 2);
			expect(buff.getRmsAtTime(0)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 0.5)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 1.5)).to.be.above(0);
		});

		it("loops the audio when loop is set after 'start'", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer);
				player.start(0);
				player.loop = true;
				player.toDestination();
			}, buffer.duration * 2);
			expect(buff.getRmsAtTime(0)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 0.5)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 1.5)).to.be.above(0);
		});

		it("unloops the audio when loop is set after 'start'", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer);
				player.loop = true;
				player.start(0);
				player.loop = false;
				player.toDestination();
			}, buffer.duration * 2);
			expect(buff.getRmsAtTime(0)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 0.5)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration)).to.be.closeTo(0, 0.001);
			expect(buff.getRmsAtTime(buffer.duration * 1.5)).to.be.closeTo(
				0,
				0.001
			);
		});

		it("does not cancel scheduled stop when setting loop = false after start", async () => {
			const buff = await Offline(() => {
				const source = new ToneBufferSource(onesBuffer).toDestination();
				source.loop = true;
				source.start(0).stop(0.1);
				source.loop = false;
			}, 0.25);
			expect(buff.getRmsAtTime(0.02)).to.be.above(0.05);
			expect(buff.getRmsAtTime(0.08)).to.be.above(0.05);
			expect(buff.getRmsAtTime(0.12)).to.be.below(1e-4);
			expect(buff.getRmsAtTime(0.2)).to.be.below(1e-4);
		});

		it("loops the audio for the specific duration", async () => {
			const playDur = buffer.duration * 1.5;
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer);
				player.loop = true;
				player.toDestination();
				player.start(0, 0, playDur);
			}, buffer.duration * 2);
			expect(buff.getRmsAtTime(0)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration)).to.be.above(0);
			expect(buff.getRmsAtTime(playDur - 0.01)).to.be.above(0);
			expect(buff.getRmsAtTime(playDur + 0.01)).to.equal(0);
		});

		it("starts at the loop start offset if looping", async () => {
			const offsetTime = 0.05;
			const offsetSample =
				buffer.toArray()[Math.floor(offsetTime * sampleRate)];
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.loop = true;
				player.loopStart = offsetTime;
				player.start(0);
			}, 0.1);
			expect(buff.getValueAtTime(0)).to.equal(offsetSample);
		});

		it("the offset is modulo the loopDuration", async () => {
			const testSample = buffer.toArray()[
				Math.floor(0.051 * sampleRate)
			] as number;
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.loop = true;
				player.loopStart = 0;
				player.loopEnd = 0.1;
				player.start(0, 0.351);
			}, 0.1);
			expect(buff.getValueAtTime(0)).to.be.closeTo(testSample, 1e-4);
		});

		it("smoothly recovers gain without snapping when loop = true is set mid-fadeOut", async () => {
			let loopTime = 0;
			let gainBefore = -1;
			let gainAfter = -1;
			const buff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeOut: 0.1,
				}).toDestination();
				source.start(0).stop(0.1);
				return atTime(0.16, (time) => {
					loopTime = time;
					gainBefore = source.output.gain.getValueAtTime(time);
					source.loop = true;
					gainAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.7);
			expect(gainBefore).to.be.within(0.25, 0.5);
			expect(gainAfter).to.be.closeTo(gainBefore, 1e-4);
			expect(buff.getValueAtTime(loopTime) as number).to.be.closeTo(
				gainBefore,
				0.01
			);
			expect(
				buff.getValueAtTime(loopTime + 0.12) as number
			).to.be.closeTo(1, 0.01);
			expect(buff.getValueAtTime(0.6) as number).to.be.closeTo(1, 0.01);
			let maxStep = 0;
			let prev: number | null = null;
			buff.forEachBetween(
				(sample) => {
					if (prev !== null) {
						maxStep = Math.max(maxStep, Math.abs(sample - prev));
					}
					prev = sample;
				},
				0.01,
				0.68
			);
			expect(maxStep).to.be.at.most(0.001);
		});
	});

	context("Get/Set", () => {
		it("can be set with an options object", () => {
			const player = new ToneBufferSource();
			expect(player.loop).is.equal(false);
			player.set({
				loop: true,
				loopEnd: 0.5,
				loopStart: 0.4,
			});
			expect(player.loop).is.equal(true);
			expect(player.loopStart).to.equal(0.4);
			expect(player.loopEnd).to.equal(0.5);
			player.dispose();
		});

		it("can get/set the playbackRate", () => {
			const player = new ToneBufferSource();
			player.playbackRate.value = 0.5;
			expect(player.playbackRate.value).to.equal(0.5);
			player.dispose();
		});
	});

	context("onended", () => {
		beforeEach(() => {
			return buffer.load("./test/audio/sine.wav");
		});

		it.skip("schedules the onended callback in online context", (done) => {
			const player = new ToneBufferSource(buffer);
			player.start().stop("+0.1");
			player.onended = () => {
				expect(player.state).to.equal("stopped");
				player.dispose();
				done();
			};
		});

		it("schedules the onended callback when offline", async () => {
			let wasInvoked = false;
			await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0.2).stop(0.4);
				player.onended = () => (wasInvoked = true);
			}, 0.5);
			expect(wasInvoked).to.equal(true);
		});

		it("invokes the onended callback when a looped buffer is scheduled to stop", async () => {
			let wasInvoked = false;
			await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.loop = true;
				player.start().stop(0.4);
				player.onended = () => {
					wasInvoked = true;
				};
			}, 0.5);
			expect(wasInvoked).to.equal(true);
		});

		it("schedules the onended callback when the buffer is done without scheduling stop", async () => {
			let wasInvoked = false;
			await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0);
				player.onended = () => {
					wasInvoked = true;
				};
			}, buffer.duration * 1.1);
			expect(wasInvoked).to.equal(true);
		});
	});

	context("state", () => {
		beforeEach(() => {
			return buffer.load("./test/audio/sine.wav");
		});

		it("reports the right state when scheduled to stop", async () => {
			await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0.2).stop(0.4);

				return (time) => {
					if (time >= 0.2 && time < 0.4) {
						expect(player.state).to.equal("started");
					} else {
						expect(player.state).to.equal("stopped");
					}
				};
			}, 0.5);
		});

		it("reports the right state when duration is passed into start method", async () => {
			await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0, 0, 0.1);

				return (time) => {
					if (time >= 0 && time < 0.1) {
						expect(player.state).to.equal("started");
					} else {
						expect(player.state).to.equal("stopped");
					}
				};
			}, 0.2);
		});
	});

	context("Start/Stop Scheduling", () => {
		beforeEach(() => {
			return buffer.load("./test/audio/sine.wav");
		});

		it("can play for a specific duration", async () => {
			const rms = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0).stop(0.1);

				return (time) => {
					if (time > 0.1) {
						expect(player.state).to.equal("stopped");
					}
				};
			}, 0.4);
			expect(rms.getRmsAtTime(0)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.09)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.11)).to.equal(0);
			expect(rms.getRmsAtTime(0.3)).to.equal(0);
		});

		it("can be scheduled to stop", async () => {
			const rms = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0).stop(0.1);
			}, 0.6);
			expect(rms.getRmsAtTime(0.01)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.08)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.11)).to.equal(0);
		});

		it("plays correctly when playbackRate is < 1", async () => {
			const rms = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0);
				player.playbackRate.value = 0.75;
			}, buffer.duration * 1.3);
			expect(rms.getRmsAtTime(0.01)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.1)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.2)).to.be.gt(0);
			expect(rms.getRmsAtTime(buffer.duration)).to.be.gt(0);
		});

		it("plays correctly when playbackRate is > 1", async () => {
			const rms = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0);
				player.playbackRate.value = 2;
			}, buffer.duration);
			expect(rms.getRmsAtTime(0.03)).to.be.gt(0);
			expect(rms.getRmsAtTime(buffer.duration * 0.45)).to.be.gt(0);
			expect(rms.getRmsAtTime(buffer.duration * 0.5)).to.closeTo(0, 0.01);
			expect(rms.getRmsAtTime(buffer.duration * 0.7)).to.closeTo(0, 0.01);
		});

		it("can play for a specific duration passed in the 'start' method", async () => {
			const rms = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0, 0, 0.1);

				return (time_1) => {
					if (time_1 > 0.1) {
						expect(player.state).to.equal("stopped");
					}
				};
			}, 0.4);
			expect(rms.getRmsAtTime(0)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.09)).to.be.gt(0);
			// after stop is scheduled
			expect(rms.getRmsAtTime(0.11)).to.equal(0);
			expect(rms.getRmsAtTime(0.3)).to.equal(0);
		});

		it("can start at an offset", async () => {
			const offsetTime = 0.1;
			const offsetSample =
				buffer.toArray()[Math.floor(offsetTime * sampleRate)];
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0, offsetTime);
			}, 0.05);
			expect(buff.getValueAtTime(0)).to.equal(offsetSample);
		});

		it("can end start ramp early", async () => {
			const rms = await Offline(() => {
				const player = new ToneBufferSource(buffer);
				player.fadeIn = 0.2;
				player.toDestination();
				player.start(0).stop(0.1);
			}, 0.2);
			expect(rms.getRmsAtTime(0.0)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.05)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.09)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.1)).to.equal(0);
			expect(rms.getRmsAtTime(0.15)).to.equal(0);
		});

		it("can end start ramp with a ramp", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(onesBuffer);
				player.fadeIn = 0.2;
				player.fadeOut = 0.1;
				player.loop = true;
				player.toDestination();
				player.start(0).stop(0.1);
			}, 0.3);
			// fade in
			expect(buff.getRmsAtTime(0.01)).to.be.gt(0);
			expect(buff.getRmsAtTime(0.05)).to.be.gt(0);
			// fade out
			expect(buff.getRmsAtTime(0.1)).to.be.gt(0);
			expect(buff.getRmsAtTime(0.15)).to.be.gt(0);
			expect(buff.getRmsAtTime(0.19)).to.be.gt(0);
			// end of ramp
			expect(buff.getRmsAtTime(0.21)).to.equal(0);
		});

		it("can be scheduled to stop with a ramp", async () => {
			const rms = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.fadeOut = 0.05;
				player.start(0).stop(0.1);
			}, 0.6);
			expect(rms.getRmsAtTime(0.01)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.05)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.08)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.1)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.14)).to.be.gt(0);
			expect(rms.getRmsAtTime(0.16)).to.equal(0);
			expect(rms.getRmsAtTime(0.2)).to.equal(0);
			expect(rms.getRmsAtTime(0.3)).to.equal(0);
			expect(rms.getRmsAtTime(0.4)).to.equal(0);
			expect(rms.getRmsAtTime(0.5)).to.equal(0);
		});

		it("fade is applied after the stop time", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(onesBuffer).toDestination();
				player.fadeOut = 0.1;
				player.start(0).stop(0.2);
			}, 0.32);
			expect(buff.getValueAtTime(0)).to.equal(1);
			expect(buff.getValueAtTime(0.1)).to.equal(1);
			expect(buff.getValueAtTime(0.2)).to.equal(1);
			expect(buff.getValueAtTime(0.25)).to.be.closeTo(0.5, 0.01);
			expect(buff.getValueAtTime(0.29)).to.be.closeTo(0.1, 0.01);
			expect(buff.getValueAtTime(0.3)).to.be.closeTo(0, 0.01);
			expect(buff.getValueAtTime(0.31)).to.equal(0);
		});

		it("can fade with an exponential curve", () => {
			const player = new ToneBufferSource(onesBuffer).toDestination();
			player.curve = "exponential";
			expect(player.curve).to.equal("exponential");
			player.dispose();
		});

		it("fades in and out exponentially", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(onesBuffer).toDestination();
				player.curve = "exponential";
				player.fadeIn = 0.1;
				player.fadeOut = 0.1;
				player.start(0).stop(0.4);
			}, 0.51);
			expect(buff.getValueAtTime(0)).to.equal(0);
			expect(buff.getValueAtTime(0.05)).to.be.closeTo(0.93, 0.01);
			expect(buff.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);
			expect(buff.getValueAtTime(0.4)).to.be.closeTo(1, 0.01);
			expect(buff.getValueAtTime(0.45)).to.be.closeTo(0.06, 0.01);
			expect(buff.getValueAtTime(0.5)).to.closeTo(0, 0.01);
		});

		it("can be scheduled to start at a lower gain", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer).toDestination();
				player.start(0, 0, undefined, 0.5);
			}, 0.5);
			expect(buff.getValueAtTime(0)).to.be.lte(0.5);
			expect(buff.getValueAtTime(0.1)).to.be.lte(0.5);
			expect(buff.getValueAtTime(0.2)).to.be.lte(0.5);
			expect(buff.getValueAtTime(0.3)).to.be.lte(0.5);
			expect(buff.getValueAtTime(0.4)).to.be.lte(0.5);
		});

		it("cannot be started more than once", () => {
			const player = new ToneBufferSource(buffer);
			player.start();
			expect(() => {
				player.start();
			}).to.throw(Error);
			player.dispose();
		});

		it("stops playing if invoked with 'stop' at a sooner time", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer);
				player.toDestination();
				player.start(0).stop(0.1).stop(0.05);
			}, 0.3);
			expect(buff.getTimeOfLastSound()).to.be.closeTo(0.05, 0.02);
		});

		it("does not play if the stop time is at the start time", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer);
				player.toDestination();
				player.start(0).stop(0);
			}, 0.3);
			expect(buff.isSilent()).is.equal(true);
		});

		it("does not play if the stop time is at before start time", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer);
				player.toDestination();
				player.start(0.1).stop(0);
			}, 0.3);
			expect(buff.isSilent()).is.equal(true);
		});

		it("stops playing at the last scheduled stop time", async () => {
			const buff = await Offline(() => {
				const player = new ToneBufferSource(buffer);
				player.toDestination();
				player.start(0).stop(0.1).stop(0.2);
			}, 0.3);
			expect(buff.getTimeOfLastSound()).to.be.closeTo(0.2, 0.02);
		});

		it("stops a started buffer source once on dispose without invoking onended", () => {
			try {
				const stopSpy = sinon.spy(
					AudioBufferSourceNode.prototype,
					"stop"
				);
				const idle = new ToneBufferSource(buffer);
				idle.dispose();
				expect(stopSpy.callCount).to.equal(0);

				const source = new ToneBufferSource(buffer);
				let ended = false;
				source.onended = () => {
					ended = true;
				};
				source.start();
				source.dispose();
				source.dispose();
				expect(stopSpy.callCount).to.equal(1);
				expect(ended).to.equal(false);
			} finally {
				sinon.restore();
			}
		});

		it("cancels pending stop timeouts on dispose so onended does not fire", async () => {
			let ended = false;
			await Offline(() => {
				const source = new ToneBufferSource(buffer);
				source.onended = () => {
					ended = true;
				};
				source.start(0).stop(0.05);
				source.dispose();
			}, 0.15);
			expect(ended).to.equal(false);
		});

		it("does not snap gain when stop(past) is called mid-fadeOut before or after the fade start", async () => {
			const measureMaxStep = (
				rendered: {
					forEachBetween(
						cb: (sample: number, time: number) => void,
						start: number,
						end: number
					): void;
				},
				start: number,
				end: number
			): number => {
				let maxStep = 0;
				let prev: number | null = null;
				rendered.forEachBetween(
					(sample) => {
						if (prev !== null) {
							maxStep = Math.max(
								maxStep,
								Math.abs(sample - prev)
							);
						}
						prev = sample;
					},
					start,
					end
				);
				return maxStep;
			};

			// 1. pastTime < stopStartTime while fadeOut is in progress
			let earlierTime = 0;
			let earlierBefore = -1;
			let earlierAfter = -1;
			const earlierBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeOut: 0.1,
				}).toDestination();
				source.start(0).stop(0.1);
				return atTime(0.15, (time) => {
					earlierTime = time;
					earlierBefore = source.output.gain.getValueAtTime(time);
					source.stop(0.05);
					earlierAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.3);
			expect(earlierBefore).to.be.within(0.4, 0.6);
			expect(earlierAfter).to.be.closeTo(earlierBefore, 1e-4);
			expect(earlierBuff.getValueAtTime(0.08) as number).to.be.closeTo(
				1,
				1e-3
			);
			expect(
				earlierBuff.getValueAtTime(earlierTime) as number
			).to.be.closeTo(earlierBefore, 0.01);
			expect(earlierBuff.getValueAtTime(0.22) as number).to.be.closeTo(
				0,
				1e-4
			);
			expect(measureMaxStep(earlierBuff, 0.01, 0.28)).to.be.at.most(
				0.001
			);
			let prevEarlier = Infinity;
			earlierBuff.forEachBetween(
				(sample) => {
					expect(sample).to.be.at.most(prevEarlier + 1e-5);
					prevEarlier = sample;
				},
				0.1,
				0.28
			);

			// 2. stopStartTime < pastTime < currentTime while fadeOut is in progress
			let betweenTime = 0;
			let betweenBefore = -1;
			let betweenAfter = -1;
			const betweenBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeOut: 0.1,
				}).toDestination();
				source.start(0).stop(0.1);
				return atTime(0.18, (time) => {
					betweenTime = time;
					betweenBefore = source.output.gain.getValueAtTime(time);
					source.stop(0.11);
					betweenAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.35);
			expect(betweenBefore).to.be.within(0.1, 0.25);
			expect(betweenAfter).to.be.closeTo(betweenBefore, 1e-4);
			expect(
				betweenBuff.getValueAtTime(betweenTime) as number
			).to.be.closeTo(betweenBefore, 0.01);
			expect(betweenBuff.getValueAtTime(0.3) as number).to.be.closeTo(
				0,
				1e-4
			);
			expect(measureMaxStep(betweenBuff, 0.01, 0.33)).to.be.at.most(
				0.001
			);
			let prevBetween = Infinity;
			betweenBuff.forEachBetween(
				(sample) => {
					expect(sample).to.be.at.most(prevBetween + 1e-5);
					prevBetween = sample;
				},
				0.1,
				0.33
			);

			// 3. stop(past) on playing source with fadeOut > 0 and no prior stop
			let playingTime = 0;
			let playingBefore = -1;
			let playingAfter = -1;
			const playingBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeOut: 0.1,
				}).toDestination();
				source.start(0);
				return atTime(0.15, (time) => {
					playingTime = time;
					playingBefore = source.output.gain.getValueAtTime(time);
					source.stop(0.05);
					playingAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.32);
			expect(playingBefore).to.be.closeTo(1, 1e-4);
			expect(playingAfter).to.be.closeTo(1, 1e-4);
			expect(
				playingBuff.getValueAtTime(playingTime) as number
			).to.be.closeTo(1, 0.01);
			expect(
				playingBuff.getValueAtTime(playingTime + 0.05) as number
			).to.be.closeTo(0.5, 0.02);
			expect(
				playingBuff.getValueAtTime(playingTime + 0.12) as number
			).to.be.closeTo(0, 1e-4);
			expect(measureMaxStep(playingBuff, 0.01, 0.3)).to.be.at.most(0.001);
		});

		it("smoothly recovers gain without snapping when cancelStop is called mid-fadeOut", async () => {
			const measureMaxStep = (
				rendered: {
					forEachBetween(
						cb: (sample: number, time: number) => void,
						start: number,
						end: number
					): void;
				},
				start: number,
				end: number
			): number => {
				let maxStep = 0;
				let prev: number | null = null;
				rendered.forEachBetween(
					(sample) => {
						if (prev !== null) {
							maxStep = Math.max(
								maxStep,
								Math.abs(sample - prev)
							);
						}
						prev = sample;
					},
					start,
					end
				);
				return maxStep;
			};

			// 1. linear curve with custom start gain (0.6)
			let linTime = 0;
			let linBefore = -1;
			let linAfter = -1;
			const linBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeOut: 0.1,
				}).toDestination();
				source.start(0, 0, undefined, 0.6).stop(0.1);
				return atTime(0.16, (time) => {
					linTime = time;
					linBefore = source.output.gain.getValueAtTime(time);
					source.cancelStop();
					linAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.35);
			expect(linBefore).to.be.within(0.15, 0.3);
			expect(linAfter).to.be.closeTo(linBefore, 1e-4);
			expect(linBuff.getValueAtTime(linTime) as number).to.be.closeTo(
				linBefore,
				0.01
			);
			expect(
				linBuff.getValueAtTime(linTime + 0.05) as number
			).to.be.within(linBefore + 0.08, 0.58);
			expect(
				linBuff.getValueAtTime(linTime + 0.12) as number
			).to.be.closeTo(0.6, 0.01);
			expect(measureMaxStep(linBuff, 0.01, 0.33)).to.be.at.most(0.001);

			// 2. exponential curve
			let expTime = 0;
			let expBefore = -1;
			let expAfter = -1;
			const expBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					curve: "exponential",
					fadeOut: 0.1,
				}).toDestination();
				source.start(0).stop(0.1);
				return atTime(0.15, (time) => {
					expTime = time;
					expBefore = source.output.gain.getValueAtTime(time);
					source.cancelStop();
					expAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.35);
			expect(expBefore).to.be.within(0.02, 0.15);
			expect(expAfter).to.be.closeTo(expBefore, 1e-4);
			expect(expBuff.getValueAtTime(expTime) as number).to.be.closeTo(
				expBefore,
				0.01
			);
			expect(
				expBuff.getValueAtTime(expTime + 0.12) as number
			).to.be.closeTo(1, 0.01);
			expect(measureMaxStep(expBuff, 0.01, 0.33)).to.be.at.most(0.005);

			// 3. re-stopping mid-recovery does not snap gain
			let secondStopTime = 0;
			let secondStopBefore = -1;
			let secondStopAfter = -1;
			const secondStopBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeOut: 0.1,
				}).toDestination();
				source.start(0).stop(0.1);
				return [
					atTime(0.16, () => {
						source.cancelStop();
					}),
					atTime(0.2, (time) => {
						secondStopTime = time;
						secondStopBefore =
							source.output.gain.getValueAtTime(time);
						source.stop(time);
						secondStopAfter =
							source.output.gain.getValueAtTime(time);
					}),
				];
			}, 0.35);
			expect(secondStopBefore).to.be.within(0.4, 0.85);
			expect(secondStopAfter).to.be.closeTo(secondStopBefore, 1e-4);
			expect(
				secondStopBuff.getValueAtTime(secondStopTime) as number
			).to.be.closeTo(secondStopBefore, 0.01);
			expect(
				secondStopBuff.getValueAtTime(secondStopTime + 0.12) as number
			).to.be.closeTo(0, 1e-4);
			expect(measureMaxStep(secondStopBuff, 0.01, 0.33)).to.be.at.most(
				0.001
			);
		});

		it("cancels a stop scheduled during fadeIn and restores the full fadeIn ramp", async () => {
			let gainBefore = -1;
			let gainAfter = -1;
			const buff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeIn: 0.2,
					fadeOut: 0.05,
				}).toDestination();
				source.start(0).stop(0.1);
				return atTime(0.05, (time) => {
					gainBefore = source.output.gain.getValueAtTime(time);
					source.cancelStop();
					gainAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.3);
			expect(gainBefore).to.be.within(0.2, 0.35);
			expect(gainAfter).to.be.closeTo(gainBefore, 1e-4);
			expect(buff.getValueAtTime(0.1) as number).to.be.closeTo(0.5, 0.02);
			expect(buff.getValueAtTime(0.25) as number).to.be.closeTo(1, 0.01);
			let maxStep = 0;
			let prev: number | null = null;
			buff.forEachBetween(
				(sample) => {
					if (prev !== null) {
						maxStep = Math.max(maxStep, Math.abs(sample - prev));
					}
					prev = sample;
				},
				0,
				0.28
			);
			expect(maxStep).to.be.at.most(0.001);
		});

		it("preserves stopped state on dispose and ignores post-dispose stop calls", async () => {
			let stateBeforeDispose = "";
			let stateAfterDispose = "";
			let stateAtHistoryAfterDispose = "";
			let stateAtFutureAfterDispose = "";
			let stateAfterLateStop = "";
			let stateAtLateStopWindow = "";
			let stopTimeBefore = -1;
			let stopTimeAfter = -1;
			let stopTimeAfterLateStop = -1;
			await Offline(() => {
				const source = new ToneBufferSource(onesBuffer).toDestination();
				source.start(0).stop(0.1);
				return atTime(0.2, () => {
					const internal = source as unknown as { _stopTime: number };
					stateBeforeDispose = source.state;
					stopTimeBefore = internal._stopTime;
					source.dispose();
					stateAfterDispose = source.state;
					stateAtHistoryAfterDispose = source.getStateAtTime(0.05);
					stateAtFutureAfterDispose = source.getStateAtTime(0.3);
					stopTimeAfter = internal._stopTime;
					source.stop(0.5);
					stateAfterLateStop = source.state;
					stateAtLateStopWindow = source.getStateAtTime(0.4);
					stopTimeAfterLateStop = internal._stopTime;
				});
			}, 0.25);
			expect(stateBeforeDispose).to.equal("stopped");
			expect(stateAfterDispose).to.equal("stopped");
			expect(stateAtHistoryAfterDispose).to.equal("started");
			expect(stateAtFutureAfterDispose).to.equal("stopped");
			expect(stateAfterLateStop).to.equal("stopped");
			expect(stateAtLateStopWindow).to.equal("stopped");
			expect(stopTimeBefore).to.equal(0.1);
			expect(stopTimeAfter).to.equal(0.1);
			expect(stopTimeAfterLateStop).to.equal(0.1);

			let unstoppedStopTimeAfter = 0;
			let unstoppedStateAtOne = "";
			await Offline(() => {
				const source = new ToneBufferSource(onesBuffer).toDestination();
				const internal = source as unknown as { _stopTime: number };
				source.start(0);
				source.dispose();
				source.stop(0.5);
				unstoppedStopTimeAfter = internal._stopTime;
				unstoppedStateAtOne = source.getStateAtTime(1);
			}, 0.05);
			expect(unstoppedStopTimeAfter).to.equal(-1);
			expect(unstoppedStateAtOne).to.equal("started");
		});

		it("does not trap gain at 0 when cancelling or rescheduling a zero-fadeOut stop at its exact start time", async () => {
			const measureMaxStep = (
				rendered: {
					forEachBetween(
						cb: (sample: number, time: number) => void,
						start: number,
						end: number
					): void;
				},
				start: number,
				end: number
			): number => {
				let maxStep = 0;
				let prev: number | null = null;
				rendered.forEachBetween(
					(sample) => {
						if (prev !== null) {
							maxStep = Math.max(
								maxStep,
								Math.abs(sample - prev)
							);
						}
						prev = sample;
					},
					start,
					end
				);
				return maxStep;
			};

			// 1. Branch 6 (linear fadeIn, fadeOut === 0): cancelStop at exact stop start time
			let linCancelTime = 0;
			let linGainAfter = -1;
			const linBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeIn: 0.2,
					fadeOut: 0,
				}).toDestination();
				source.start(0);
				return atTime(0.1, (time) => {
					linCancelTime = time;
					source.stop(time);
					source.cancelStop();
					linGainAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.3);
			const expectedLinGain = linCancelTime / 0.2;
			expect(linGainAfter).to.be.closeTo(expectedLinGain, 1e-4);
			expect(
				linBuff.getValueAtTime(linCancelTime) as number
			).to.be.closeTo(expectedLinGain, 0.005);
			expect(linBuff.getValueAtTime(0.25) as number).to.be.closeTo(
				1,
				0.005
			);
			expect(measureMaxStep(linBuff, 0, 0.28)).to.be.at.most(0.001);

			// 2. Branch 6 (linear fadeIn, fadeOut === 0): reschedule stop at exact stop start time
			let reschedTime = 0;
			let reschedGainAfter = -1;
			const reschedBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeIn: 0.2,
					fadeOut: 0,
				}).toDestination();
				source.start(0);
				return atTime(0.1, (time) => {
					reschedTime = time;
					source.stop(time);
					source.stop(0.16);
					reschedGainAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.25);
			const expectedReschedGain = reschedTime / 0.2;
			expect(reschedGainAfter).to.be.closeTo(expectedReschedGain, 1e-4);
			expect(
				reschedBuff.getValueAtTime(reschedTime) as number
			).to.be.closeTo(expectedReschedGain, 0.005);
			expect(reschedBuff.getValueAtTime(0.15) as number).to.be.closeTo(
				0.75,
				0.005
			);
			expect(reschedBuff.getValueAtTime(0.17) as number).to.equal(0);
			expect(measureMaxStep(reschedBuff, 0, 0.155)).to.be.at.most(0.001);

			// 3. Branch 6 (exponential fadeIn, fadeOut === 0): cancelStop before and inside 90% linear tail
			const expTc = Math.log(0.2 + 1) / Math.log(200);
			const val90 = 1 - Math.exp(-0.18 / expTc);
			let expCancelTime = 0;
			let expGainAfter = -1;
			const expBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					curve: "exponential",
					fadeIn: 0.2,
					fadeOut: 0,
				}).toDestination();
				source.start(0);
				return atTime(0.05, (time) => {
					expCancelTime = time;
					source.stop(time);
					source.cancelStop();
					expGainAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.3);
			const expectedExpGain = 1 - Math.exp(-expCancelTime / expTc);
			expect(expGainAfter).to.be.closeTo(expectedExpGain, 1e-4);
			expect(
				expBuff.getValueAtTime(expCancelTime) as number
			).to.be.closeTo(expectedExpGain, 0.005);
			expect(expBuff.getValueAtTime(0.25) as number).to.be.closeTo(
				1,
				0.005
			);
			expect(measureMaxStep(expBuff, 0, 0.28)).to.be.at.most(0.002);

			let expTailTime = 0;
			let expTailGainAfter = -1;
			const expTailBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					curve: "exponential",
					fadeIn: 0.2,
					fadeOut: 0,
				}).toDestination();
				source.start(0);
				return atTime(0.19, (time) => {
					expTailTime = time;
					source.stop(time);
					source.cancelStop();
					expTailGainAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.3);
			const expectedTailGain =
				val90 + (1 - val90) * ((expTailTime - 0.18) / 0.02);
			expect(expTailGainAfter).to.be.closeTo(expectedTailGain, 1e-4);
			expect(
				expTailBuff.getValueAtTime(expTailTime) as number
			).to.be.closeTo(expectedTailGain, 0.005);
			expect(expTailBuff.getValueAtTime(0.25) as number).to.be.closeTo(
				1,
				0.005
			);
			expect(measureMaxStep(expTailBuff, 0, 0.28)).to.be.at.most(0.002);

			// 4. Branch 6 (linear fadeIn, fadeOut > 0): cancelStop at exact stop start time
			let fadeOutCancelTime = 0;
			let fadeOutGainAfter = -1;
			const fadeOutBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeIn: 0.2,
					fadeOut: 0.05,
				}).toDestination();
				source.start(0);
				return atTime(0.1, (time) => {
					fadeOutCancelTime = time;
					source.stop(time);
					source.cancelStop();
					fadeOutGainAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.3);
			const expectedFadeOutGain = fadeOutCancelTime / 0.2;
			expect(fadeOutGainAfter).to.be.closeTo(expectedFadeOutGain, 1e-4);
			expect(
				fadeOutBuff.getValueAtTime(fadeOutCancelTime) as number
			).to.be.closeTo(expectedFadeOutGain, 0.005);
			expect(fadeOutBuff.getValueAtTime(0.25) as number).to.be.closeTo(
				1,
				0.005
			);
			expect(measureMaxStep(fadeOutBuff, 0, 0.28)).to.be.at.most(0.001);

			// 5. Branch 8 (post-fadeIn within sampleTime, fadeOut === 0): stays at steady 1
			let postFadeTime = 0;
			let postFadeIn = 0;
			let postSampleTime = 0;
			let postGainAfter = -1;
			let postGainLater = -1;
			const postBuff = await Offline((ctx) => {
				postSampleTime = 1 / ctx.sampleRate;
				const step = 128 / ctx.sampleRate;
				let targetTick = 0;
				while (targetTick < 0.1) {
					targetTick += step;
				}
				postFadeIn = targetTick - 1e-5;
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeIn: postFadeIn,
					fadeOut: 0,
				}).toDestination();
				source.start(0);
				return atTime(targetTick, (time) => {
					postFadeTime = time;
					source.stop(time);
					source.cancelStop();
					postGainAfter = source.output.gain.getValueAtTime(time);
					postGainLater = source.output.gain.getValueAtTime(0.2);
				});
			}, 0.25);
			expect(postFadeTime - postFadeIn).to.be.above(1e-6);
			expect(postFadeTime - postFadeIn).to.be.below(postSampleTime);
			expect(postGainAfter).to.be.closeTo(1, 1e-4);
			expect(postGainLater).to.be.closeTo(1, 1e-4);
			expect(
				postBuff.getValueAtTime(postFadeTime) as number
			).to.be.closeTo(1, 0.005);
			expect(postBuff.getValueAtTime(0.2) as number).to.be.closeTo(
				1,
				0.005
			);
			expect(measureMaxStep(postBuff, 0, 0.23)).to.be.at.most(0.001);

			// 6. Negative fadeIn is clamped to 0 so fadeInEnd never precedes _gainStartTime
			let stateBeforeStart = "";
			const negFadeBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeIn: -0.1,
					fadeOut: 0,
				}).toDestination();
				source.start(0.1).stop(0.05).cancelStop();
				stateBeforeStart = source.getStateAtTime(0.05);
			}, 0.2);
			expect(stateBeforeStart).to.equal("stopped");
			expect(negFadeBuff.getValueAtTime(0.05) as number).to.equal(0);
			expect(negFadeBuff.getValueAtTime(0.15) as number).to.be.closeTo(
				1,
				1e-4
			);
		});

		it("does not extend an active fadeOut when stop(past) falls between stopStartTime and currentTime", async () => {
			const measureMaxStep = (
				rendered: {
					forEachBetween(
						cb: (sample: number, time: number) => void,
						start: number,
						end: number
					): void;
				},
				start: number,
				end: number
			): number => {
				let maxStep = 0;
				let prev: number | null = null;
				rendered.forEachBetween(
					(sample) => {
						if (prev !== null) {
							maxStep = Math.max(
								maxStep,
								Math.abs(sample - prev)
							);
						}
						prev = sample;
					},
					start,
					end
				);
				return maxStep;
			};

			// 1. stop(0.11) at t = 0.18 keeps original 0.1 -> 0.2 fadeOut (does not stretch to 0.28)
			let gainBefore = -1;
			let gainAfter = -1;
			let stateAt021 = "";
			let endedTime = -1;
			const buff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeOut: 0.1,
					onended: () => {
						endedTime = ctx.currentTime;
					},
				}).toDestination();
				source.start(0).stop(0.1);
				return atTime(0.18, (time) => {
					gainBefore = source.output.gain.getValueAtTime(time);
					source.stop(0.11);
					gainAfter = source.output.gain.getValueAtTime(time);
					stateAt021 = source.getStateAtTime(0.21);
				});
			}, 0.35);
			expect(gainBefore).to.be.within(0.1, 0.25);
			expect(gainAfter).to.be.closeTo(gainBefore, 1e-4);
			expect(stateAt021).to.equal("stopped");
			expect(endedTime).to.be.closeTo(0.2, 0.01);
			expect(buff.getValueAtTime(0.21) as number).to.be.closeTo(0, 1e-4);
			expect(measureMaxStep(buff, 0.01, 0.33)).to.be.at.most(0.001);

			// 2. Non-looping 0.5s buffer fading 0.4 -> 0.5 does not click at EOF on stop(0.41) at t = 0.45
			let eofBefore = -1;
			let eofAfter = -1;
			const eofBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.5)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeOut: 0.1,
				}).toDestination();
				source.start(0).stop(0.4);
				return atTime(0.45, (time) => {
					eofBefore = source.output.gain.getValueAtTime(time);
					source.stop(0.41);
					eofAfter = source.output.gain.getValueAtTime(time);
				});
			}, 0.55);
			expect(eofBefore).to.be.within(0.4, 0.55);
			expect(eofAfter).to.be.closeTo(eofBefore, 1e-4);
			expect(eofBuff.getValueAtTime(0.499) as number).to.be.closeTo(
				0.01,
				0.01
			);
			expect(eofBuff.getValueAtTime(0.5) as number).to.be.closeTo(
				0,
				1e-3
			);
			expect(measureMaxStep(eofBuff, 0.01, 0.53)).to.be.at.most(0.001);

			// 3. Shorter fadeOut is still honored when existing _stopTime > currentTime + fadeOutTime
			let shortBefore = -1;
			let shortAfter = -1;
			let shortStateAt021 = "";
			const shortBuff = await Offline((ctx) => {
				const onesArr = new Float32Array(
					Math.floor(ctx.sampleRate * 0.6)
				).fill(1);
				const source = new ToneBufferSource({
					url: ToneAudioBuffer.fromArray(onesArr),
					fadeOut: 0.4,
				}).toDestination();
				source.start(0).stop(0.1);
				return atTime(0.15, (time) => {
					shortBefore = source.output.gain.getValueAtTime(time);
					source.fadeOut = 0.04;
					source.stop(0.12);
					shortAfter = source.output.gain.getValueAtTime(time);
					shortStateAt021 = source.getStateAtTime(0.21);
				});
			}, 0.3);
			expect(shortBefore).to.be.within(0.8, 0.92);
			expect(shortAfter).to.be.closeTo(shortBefore, 1e-4);
			expect(shortStateAt021).to.equal("stopped");
			expect(shortBuff.getValueAtTime(0.21) as number).to.be.closeTo(
				0,
				1e-4
			);
			expect(measureMaxStep(shortBuff, 0.01, 0.28)).to.be.at.most(0.001);
		});

		it("preserves exact stop times for same-quantum start/stop, mid-fadeOut zero-fadeOut stop, and completed recovery", async () => {
			// 1. Same-quantum start(0, 0, 0) with fadeOut > 0 at currentTime = 128/44100 (Player mid-clip seek)
			let tickTime = 0;
			const seekBuff = await Offline(
				(ctx) => {
					const onesArr = new Float32Array(
						Math.floor(ctx.sampleRate * 0.2)
					).fill(1);
					const url = ToneAudioBuffer.fromArray(onesArr);
					return atTime(1 / ctx.sampleRate, (time) => {
						tickTime = time;
						const source = new ToneBufferSource({
							url,
							fadeOut: 0.05,
						}).toDestination();
						source.start(0, 0, 0);
					});
				},
				0.15,
				1,
				44100
			);
			expect(tickTime).to.be.above(0);
			expect(seekBuff.getValueAtTime(0.025) as number).to.be.closeTo(
				0.5,
				0.02
			);
			expect(seekBuff.getValueAtTime(0.051) as number).to.equal(0);

			// 2. Same-quantum cancelStop restores full gain and stop(beforeStart) stays silent
			let sameTickGain = -1;
			let sameTickAttenuated = true;
			const cancelBuff = await Offline(
				(ctx) => {
					const onesArr = new Float32Array(
						Math.floor(ctx.sampleRate * 0.2)
					).fill(1);
					const url = ToneAudioBuffer.fromArray(onesArr);
					return atTime(1 / ctx.sampleRate, (time) => {
						const source = new ToneBufferSource({
							url,
							fadeOut: 0.05,
						}).toDestination();
						source.start(0, 0, 0);
						source.cancelStop();
						sameTickGain = source.output.gain.getValueAtTime(time);
						sameTickAttenuated = (
							source as unknown as { _hasAttenuated: boolean }
						)._hasAttenuated;
					});
				},
				0.1,
				1,
				44100
			);
			expect(sameTickGain).to.be.closeTo(1, 1e-4);
			expect(sameTickAttenuated).to.equal(false);
			expect(cancelBuff.getValueAtTime(0.025) as number).to.be.closeTo(
				1,
				1e-4
			);

			const silentBuff = await Offline(
				(ctx) => {
					const onesArr = new Float32Array(
						Math.floor(ctx.sampleRate * 0.2)
					).fill(1);
					const url = ToneAudioBuffer.fromArray(onesArr);
					return atTime(1 / ctx.sampleRate, (time) => {
						const source = new ToneBufferSource({
							url,
							fadeOut: 0.05,
						}).toDestination();
						source.start(time).stop(0);
					});
				},
				0.1,
				1,
				44100
			);
			expect(silentBuff.isSilent()).to.equal(true);

			// 3. Zero-fadeOut stop(t < currentTime) at or inside an active fadeOut (GrainPlayer._onstop)
			let stopTickTime = 0;
			const grainBoundaryBuff = await Offline(
				(ctx) => {
					const onesArr = new Float32Array(
						Math.floor(ctx.sampleRate * 0.4)
					).fill(1);
					const source = new ToneBufferSource({
						url: ToneAudioBuffer.fromArray(onesArr),
						fadeOut: 0.1,
					}).toDestination();
					source.start(0).stop(0.2);
					return atTime(0.2, (time) => {
						stopTickTime = time;
						source.fadeOut = 0;
						source.stop(0.2);
					});
				},
				0.3,
				1,
				44100
			);
			expect(stopTickTime).to.be.above(0.2);
			expect(
				grainBoundaryBuff.getValueAtTime(0.19) as number
			).to.be.closeTo(1, 1e-4);
			let boundaryTailPeak = 0;
			grainBoundaryBuff.forEach((sample, time) => {
				if (time > 0.2) {
					boundaryTailPeak = Math.max(
						boundaryTailPeak,
						Math.abs(sample)
					);
				}
			});
			expect(boundaryTailPeak).to.equal(0);

			const grainMidBuff = await Offline(
				(ctx) => {
					const onesArr = new Float32Array(
						Math.floor(ctx.sampleRate * 0.4)
					).fill(1);
					const source = new ToneBufferSource({
						url: ToneAudioBuffer.fromArray(onesArr),
						fadeOut: 0.1,
					}).toDestination();
					source.start(0).stop(0.15);
					return atTime(0.2, () => {
						source.fadeOut = 0;
						source.stop(0.2);
					});
				},
				0.3,
				1,
				44100
			);
			expect(grainMidBuff.getValueAtTime(0.175) as number).to.be.closeTo(
				0.75,
				0.01
			);
			let midTailPeak = 0;
			grainMidBuff.forEach((sample, time) => {
				if (time > 0.2) {
					midTailPeak = Math.max(midTailPeak, Math.abs(sample));
				}
			});
			expect(midTailPeak).to.equal(0);

			// 4. Completed recovery ramp clears _hasAttenuated when cancelling a later future stop
			let hasAttenuatedAfter = true;
			let recoveryEndAfter = 0;
			const recoveryBuff = await Offline(
				(ctx) => {
					const onesArr = new Float32Array(
						Math.floor(ctx.sampleRate * 0.4)
					).fill(1);
					const source = new ToneBufferSource({
						url: ToneAudioBuffer.fromArray(onesArr),
						fadeOut: 0.05,
					}).toDestination();
					const internal = source as unknown as {
						_hasAttenuated: boolean;
						_recoveryEndTime: number;
					};
					source.start(0).stop(0.05);
					return [
						atTime(0.08, () => {
							source.cancelStop();
						}),
						atTime(0.16, () => {
							source.stop(0.22);
						}),
						atTime(0.18, () => {
							source.cancelStop();
							hasAttenuatedAfter = internal._hasAttenuated;
							recoveryEndAfter = internal._recoveryEndTime;
						}),
					];
				},
				0.3,
				1,
				44100
			);
			expect(hasAttenuatedAfter).to.equal(false);
			expect(recoveryEndAfter).to.equal(-1);
			expect(recoveryBuff.getValueAtTime(0.25) as number).to.be.closeTo(
				1,
				1e-4
			);
		});
	});
});
