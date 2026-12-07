import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { atTime, Offline, whenBetween } from "../../../test/helper/Offline.js";
import { SourceTests } from "../../../test/helper/SourceTests.js";
import { createAudioContext } from "../../core/context/AudioContext.js";
import { Context } from "../../core/context/Context.js";
import { ToneAudioBuffer } from "../../core/context/ToneAudioBuffer.js";
import { getContext } from "../../core/Global.js";
import { Player } from "./Player.js";
import { Players } from "./Players.js";
import { ToneBufferSource } from "./ToneBufferSource.js";

describe("Player", () => {
	const buffer = new ToneAudioBuffer();

	beforeEach(() => {
		return buffer.load("./test/audio/sine.wav");
	});

	// run the common tests
	BasicTests(Player, buffer);
	SourceTests(Player, buffer);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const player = new Player(buffer).toDestination();
				player.start(0.1).stop(0.2);
				player.playbackRate = 2;
			},
			"player.wav",
			0.005
		);
	});

	context("Constructor", () => {
		it("can be constructed with a Tone.Buffer", () => {
			const player = new Player(buffer);
			expect(player.buffer.get()).to.equal(buffer.get());
			player.dispose();
		});

		it("can be constructed with an AudioBuffer", () => {
			const player = new Player(buffer.get());
			expect(player.buffer.get()).to.equal(buffer.get());
			player.dispose();
		});

		it("can be constructed with an unloaded Tone.Buffer", (done) => {
			const playerBuffer = new ToneAudioBuffer("./test/audio/sine.wav");
			const player = new Player(playerBuffer, () => {
				expect(player.buffer.get()).to.equal(playerBuffer.get());
				player.dispose();
				done();
			});
		});

		it("can be constructed with no arguments", () => {
			const player = new Player();
			// set the buffer
			player.buffer = buffer;
			expect(player.buffer.get()).to.equal(buffer.get());
			player.dispose();
		});
	});

	context("onstop", () => {
		it("invokes the onstop method when the player is explicitly stopped", async () => {
			let wasInvoked = false;
			await Offline(() => {
				const player = new Player({
					onstop: () => {
						wasInvoked = true;
					},
					url: buffer,
				});
				player.start(0).stop(0.1);
			}, 0.2);
			expect(wasInvoked).to.equal(true);
		});

		it("invokes the onstop method when the file is naturally over", async () => {
			let wasInvoked = false;
			await Offline(() => {
				const player = new Player(buffer);
				player.start(0);
				player.onstop = () => {
					wasInvoked = true;
					expect(player.state).to.equal("stopped");
				};
			}, buffer.duration * 1.1);
			expect(wasInvoked).to.equal(true);
		});

		it("invokes the onstop method on restart", async () => {
			let wasInvoked = 0;
			await Offline(() => {
				const player = new Player(buffer);
				player.start(0).restart(0.1).stop(0.2);
				player.onstop = () => {
					wasInvoked++;
				};
			}, 0.3);
			expect(wasInvoked).to.equal(2);
		});
	});

	context("Loading", () => {
		it("loads a url which was passed in", (done) => {
			const player = new Player("./test/audio/sine.wav", () => {
				expect(player.loaded).to.be.true;
				player.dispose();
				done();
			});
		});

		it("loads a url using the load method", async () => {
			const player = new Player();
			await player.load("./test/audio/sine.wav");
			expect(player.buffer).to.be.instanceof(ToneAudioBuffer);
		});

		it("can be created with an options object", () => {
			const player = new Player({
				loop: true,
				url: "./test/audio/sine.wav",
			});
			player.dispose();
		});

		it("invokes onerror if no url", (done) => {
			const source = new Player({
				url: "./nosuchfile.wav",
				onerror(e) {
					expect(e).to.be.instanceOf(Error);
					source.dispose();
					done();
				},
			});
		});

		it("can autostart after loading", (done) => {
			const player = new Player({
				autostart: true,
				onload(): void {
					setTimeout(() => {
						expect(player.state).to.be.equal("started");
						done();
					}, 10);
				},
				url: "./test/audio/sine.wav",
			});
		});

		it("does not autostart or invoke onload if disposed before load completes", async () => {
			let onloadInvoked = false;
			const player = new Player({
				autostart: true,
				onload(): void {
					onloadInvoked = true;
				},
				url: "./test/audio/short_sine.wav",
			});
			player.dispose();
			await ToneAudioBuffer.loaded();
			const activeSources = (
				player as unknown as { _activeSources: Set<unknown> }
			)._activeSources;
			expect(activeSources.size).to.equal(0);
			expect(onloadInvoked).to.equal(false);

			const manualPlayer = new Player({ autostart: true });
			const loadPromise = manualPlayer.load(
				"./test/audio/short_sine.wav"
			);
			manualPlayer.dispose();
			await loadPromise;
			const manualSources = (
				manualPlayer as unknown as { _activeSources: Set<unknown> }
			)._activeSources;
			expect(manualSources.size).to.equal(0);
		});
	});

	context("Reverse", () => {
		it("can get/set reverse", () => {
			const player = new Player();
			player.reverse = true;
			expect(player.reverse).to.equal(true);
			player.dispose();
		});

		it("can be played in reverse", async () => {
			const shorterBuffer = buffer.slice(0, buffer.duration / 2);
			const audioBuffer = (
				shorterBuffer.get() as AudioBuffer
			).getChannelData(0);
			const lastSample = audioBuffer[audioBuffer.length - 1];
			expect(lastSample).to.not.equal(0);
			const buff = await Offline(() => {
				const player = new Player({
					reverse: true,
					url: shorterBuffer.get(),
				}).toDestination();
				player.start(0);
			});
			const firstSample = buff.toArray()[0][0];
			expect(firstSample).to.equal(lastSample);
		});
	});

	context("Looping", () => {
		beforeEach(() => {
			return buffer.load("./test/audio/short_sine.wav");
		});

		it("can be set to loop", () => {
			const player = new Player();
			player.loop = true;
			expect(player.loop).to.be.true;
			player.dispose();
		});

		it("can set the loop points", () => {
			const player = new Player();
			player.loopStart = 0.4;
			expect(player.loopStart).to.equal(0.4);
			player.loopEnd = 0.5;
			expect(player.loopEnd).to.equal(0.5);
			player.setLoopPoints(0, 0.2);
			expect(player.loopStart).to.equal(0);
			expect(player.loopEnd).to.equal(0.2);
			player.dispose();
		});

		it("loops the audio", async () => {
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.loop = true;
				player.toDestination();
				player.start(0);
			}, buffer.duration * 1.5);
			expect(buff.getRmsAtTime(0)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 0.5)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 1.2)).to.be.above(0);
		});

		it("setting the loop multiple times has no affect", async () => {
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.loop = true;
				player.loop = true;
				player.toDestination();
				player.start(0);
			}, buffer.duration * 1.5);
			expect(buff.getRmsAtTime(0)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 0.5)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 1.2)).to.be.above(0);
		});

		it("loops the audio when loop is set after start", async () => {
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.toDestination();
				player.start(0);
				player.loop = true;
			}, buffer.duration * 1.5);
			expect(buff.getRmsAtTime(0)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 0.5)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration)).to.be.above(0);
			expect(buff.getRmsAtTime(buffer.duration * 1.2)).to.be.above(0);
		});

		it("offset is the loopStart when set to loop", async () => {
			const testSample =
				buffer.toArray(0)[Math.floor(0.1 * getContext().sampleRate)];
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.loopStart = 0.1;
				player.loop = true;
				player.toDestination();
				player.start(0);
			}, 0.05);
			expect(buff.toArray()[0][0]).to.equal(testSample);
		});

		it("loops the audio for the specific duration", async () => {
			const playDur = buffer.duration * 1.5;
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.loop = true;
				player.toDestination();
				player.start(0, 0, playDur);
			}, buffer.duration * 2);
			for (let time = 0; time < buffer.duration * 2; time += 0.1) {
				const val = buff.getRmsAtTime(time);
				if (time < playDur - 0.01) {
					expect(val).to.be.greaterThan(0);
				} else if (time > playDur) {
					expect(val).to.equal(0);
				}
			}
		});

		it("correctly compensates if the offset is greater than the loopEnd", async () => {
			const buff = await Offline(() => {
				// make a ramp between 0-1
				const ramp = new Float32Array(
					Math.floor(getContext().sampleRate * 0.3)
				);
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = (i / ramp.length) * 0.3;
				}
				const playerBuff = ToneAudioBuffer.fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.loopStart = 0.1;
				player.loopEnd = 0.2;
				player.loop = true;
				player.start(0, 0.35);
			}, 0.05);
			buff.forEach((sample, time) => {
				if (time < 0.04) {
					expect(sample).to.be.within(0.15, 0.2);
				} else if (time > 0.05 && time < 0.09) {
					expect(sample).to.be.within(0.1, 0.15);
				}
			});
		});
	});

	context("PlaybackRate", () => {
		it("reports itself as completed after the stop time when playbackRate = 1", () => {
			return Offline(() => {
				const player = new Player(buffer);
				player.start(0);
				return atTime(buffer.duration + 0.1, () => {
					expect(player.state).to.equal("stopped");
				});
			}, buffer.duration * 1.1);
		});

		it("no longer reports itself as stopped when playback rate is changed to < 1", () => {
			return Offline(() => {
				const player = new Player(buffer);
				player.start(0);
				player.playbackRate = 0.5;
				return atTime(buffer.duration + 0.1, () => {
					expect(player.state).to.equal("started");
				});
			}, buffer.duration * 1.1);
		});

		it("when end is explicitly scheduled, it does not matter if playbackRate is changed", () => {
			return Offline(() => {
				const player = new Player(buffer);
				player.start(0).stop(0.1);
				player.playbackRate = 0.5;
				return atTime(0.11, () => {
					expect(player.state).to.equal("stopped");
				});
			}, buffer.duration);
		});

		it("preserves explicit duration and fadeOut when playbackRate changes mid-playback", async () => {
			const makeSine = (sampleRate: number): ToneAudioBuffer => {
				const sine = new Float32Array(sampleRate);
				for (let i = 0; i < sine.length; i++) {
					sine[i] =
						Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
				}
				return ToneAudioBuffer.fromArray(sine);
			};

			const computeSliceRms = (
				rendered: {
					forEachBetween: (
						callback: (sample: number) => void,
						start: number,
						end: number
					) => void;
				},
				start: number,
				end: number
			): number => {
				let sumSq = 0;
				let count = 0;
				rendered.forEachBetween(
					(sample) => {
						sumSq += sample * sample;
						count++;
					},
					start,
					end
				);
				return Math.sqrt(sumSq / Math.max(count, 1));
			};

			// Single mid-playback rate slowdown: 0.2s duration, 0.5x at t>=0.05 -> stops at ~0.35s
			const slowedBuff = await Offline((ctx) => {
				const sineBuffer = makeSine(ctx.sampleRate);
				const player = new Player({
					url: sineBuffer,
					fadeOut: 0.05,
				}).toDestination();
				player.start(0, 0, 0.2);
				return atTime(0.05, () => {
					player.playbackRate = 0.5;
				});
			}, 0.9);
			const activeRms = computeSliceRms(slowedBuff, 0.22, 0.32);
			const preFadeRms = computeSliceRms(slowedBuff, 0.22, 0.27);
			const fadeRms = computeSliceRms(slowedBuff, 0.31, 0.34);
			const tailRms = computeSliceRms(slowedBuff, 0.5, 0.85);
			expect(activeRms).to.be.above(0.05);
			expect(fadeRms).to.be.above(0.01);
			expect(fadeRms).to.be.below(preFadeRms * 0.8);
			expect(tailRms).to.be.below(1e-4);

			// Repeated rate changes (1.0 -> 0.5 -> 1.0) with fadeOut preserve the original 0.2s end offset (~0.25s stop)
			const repeatedBuff = await Offline((ctx) => {
				const sineBuffer = makeSine(ctx.sampleRate);
				const player = new Player({
					url: sineBuffer,
					fadeOut: 0.05,
				}).toDestination();
				player.start(0, 0, 0.2);
				return [
					atTime(0.05, () => {
						player.playbackRate = 0.5;
					}),
					atTime(0.15, () => {
						player.playbackRate = 1;
					}),
				];
			}, 0.65);
			const repeatedActiveRms = computeSliceRms(repeatedBuff, 0.16, 0.2);
			const repeatedFadeRms = computeSliceRms(repeatedBuff, 0.21, 0.24);
			const repeatedTailRms = computeSliceRms(repeatedBuff, 0.3, 0.6);
			expect(repeatedActiveRms).to.be.above(0.05);
			expect(repeatedFadeRms).to.be.above(0.01);
			expect(repeatedFadeRms).to.be.below(repeatedActiveRms * 0.8);
			expect(repeatedTailRms).to.be.below(1e-4);

			// Changing playbackRate after an implicit stop (during fadeOut tail) does not cancel fadeOut or rewrite past state
			let stateAfterChange: string = "";
			let stateBeforeChangeAfterStop: string = "";
			const postStopBuff = await Offline((ctx) => {
				const sineBuffer = makeSine(ctx.sampleRate);
				const player = new Player({
					url: sineBuffer,
					fadeOut: 0.05,
				}).toDestination();
				player.start(0, 0, 0.02);
				return atTime(0.03, () => {
					player.playbackRate = 0.5;
					stateAfterChange = player.state;
					stateBeforeChangeAfterStop = (
						player as unknown as {
							_state: { getValueAtTime: (t: number) => string };
						}
					)._state.getValueAtTime(0.025);
				});
			}, 0.12);
			expect(stateAfterChange).to.equal("stopped");
			expect(stateBeforeChangeAfterStop).to.equal("stopped");
			expect(computeSliceRms(postStopBuff, 0.06, 0.1)).to.be.below(1e-4);
		});

		it("updates future-scheduled start duration and progress when playbackRate changes before start", async () => {
			const makeSine = (sampleRate: number): ToneAudioBuffer => {
				const sine = new Float32Array(sampleRate);
				for (let i = 0; i < sine.length; i++) {
					sine[i] =
						Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
				}
				return ToneAudioBuffer.fromArray(sine);
			};

			// Slowdown before future start: start(0.1, 0, 0.2) + rate=0.5 at t=0 -> plays [0.1, 0.5]
			let slowedProgress = -1;
			const slowedBuff = await Offline((ctx) => {
				const player = new Player(
					makeSine(ctx.sampleRate)
				).toDestination();
				player.start(0.1, 0, 0.2);
				player.playbackRate = 0.5;
				return atTime(0.2, () => {
					slowedProgress = player.progress;
				});
			}, 0.6);
			expect(slowedProgress).to.be.closeTo(0.05, 0.01);
			expect(slowedBuff.getRmsAtTime(0.35)).to.be.above(0.15);

			// Speedup before future start: start(0.2, 0, 0.4) + rate=2 at t=0.05 -> plays [0.2, 0.4]
			let spedUpProgress = -1;
			const spedUpBuff = await Offline((ctx) => {
				const player = new Player(
					makeSine(ctx.sampleRate)
				).toDestination();
				player.start(0.2, 0, 0.4);
				return [
					atTime(0.05, () => {
						player.playbackRate = 2;
					}),
					atTime(0.3, () => {
						spedUpProgress = player.progress;
					}),
				];
			}, 0.7);
			expect(spedUpProgress).to.be.closeTo(0.2, 0.02);
			expect(spedUpBuff.getRmsAtTime(0.5)).to.be.below(1e-4);
		});

		it("avoids gain pop and tail leak when playbackRate speeds up mid-fadeOut", async () => {
			const buff = await Offline((ctx) => {
				const ones = new Float32Array(ctx.sampleRate);
				ones.fill(1);
				const player = new Player({
					url: ToneAudioBuffer.fromArray(ones),
					fadeOut: 0.05,
				}).toDestination();
				player.start(0, 0, 0.2);
				return atTime(0.18, () => {
					player.playbackRate = 2;
				});
			}, 0.3);
			expect(buff.getValueAtTime(0.185) as number).to.be.at.most(0.5);
			expect(Math.abs(buff.getValueAtTime(0.21) as number)).to.be.below(
				1e-4
			);
		});

		it("clamps fadeOut when speeding up playbackRate before a future start and restores it on slowdown", async () => {
			// Speedup before future start: start(0.2, 0, 0.08) + rate=4 at t=0.05 -> newStopTime = 0.22
			const spedUpBuff = await Offline(
				(ctx) => {
					const ones = new Float32Array(ctx.sampleRate).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeOut: 0.05,
					}).toDestination();
					player.start(0.2, 0, 0.08);
					return atTime(0.05, () => {
						player.playbackRate = 4;
					});
				},
				0.3,
				1,
				44100
			);
			expect(spedUpBuff.getValueAtTime(0.205) as number).to.be.above(0.1);
			spedUpBuff.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.225,
				0.29
			);

			// Speedup then slowdown before future start: rate=4 at t=0.05 then rate=1 at t=0.1 -> newStopTime = 0.28
			const restoredBuff = await Offline(
				(ctx) => {
					const ones = new Float32Array(ctx.sampleRate).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeOut: 0.05,
					}).toDestination();
					player.start(0.2, 0, 0.08);
					return [
						atTime(0.05, () => {
							player.playbackRate = 4;
						}),
						atTime(0.1, () => {
							player.playbackRate = 1;
						}),
					];
				},
				0.3,
				1,
				44100
			);
			expect(restoredBuff.getValueAtTime(0.22) as number).to.be.above(
				0.95
			);
			const midFade = restoredBuff.getValueAtTime(0.255) as number;
			expect(midFade).to.be.above(0.2);
			expect(midFade).to.be.below(0.8);
			restoredBuff.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.285,
				0.295
			);
		});
	});

	context("Get/Set", () => {
		it("can be set with an options object", () => {
			const player = new Player();
			expect(player.loop).to.be.false;
			player.set({
				fadeIn: 0.1,
				fadeOut: 0.2,
				loop: true,
				loopStart: 0.4,
			});
			expect(player.loop).to.be.true;
			expect(player.loopStart).to.equal(0.4);
			expect(player.fadeIn).to.equal(0.1);
			expect(player.fadeOut).to.equal(0.2);
			player.dispose();
		});

		it("can set attributes after player is started", () => {
			const player = new Player(buffer);
			expect(player.loop).to.be.false;
			player.start();
			player.set({
				loop: true,
				loopEnd: 0.3,
				loopStart: 0.2,
				playbackRate: 0.9,
			});
			expect(player.loop).to.be.true;
			expect(player.loopStart).to.equal(0.2);
			expect(player.loopEnd).to.equal(0.3);
			expect(player.playbackRate).to.equal(0.9);
			player.dispose();
		});

		it("can get an options object", () => {
			const player = new Player({
				loop: true,
				loopEnd: 0.3,
				loopStart: 0.2,
				reverse: true,
				url: "./test/audio/sine.wav",
			});
			expect(player.get().loopStart).to.equal(0.2);
			expect(player.get().loopEnd).to.equal(0.3);
			expect(player.get().loop).to.be.true;
			expect(player.get().reverse).to.be.true;
			player.dispose();
		});

		it("can get/set the playbackRate", () => {
			const player = new Player();
			player.playbackRate = 0.5;
			expect(player.playbackRate).to.equal(0.5);
			player.dispose();
		});
	});

	context("Start Scheduling", () => {
		it("can be start with an offset", async () => {
			const testSample =
				buffer.toArray(0)[Math.floor(0.1 * getContext().sampleRate)];
			const buff = await Offline(() => {
				const player = new Player(buffer.get());
				player.toDestination();
				player.start(0, 0.1);
			});
			expect(buff.toArray()[0][0]).to.equal(testSample);
		});

		it("is stopped and restarted when start is called twice", async () => {
			const buff = await Offline(() => {
				// make a ramp between 0-1
				const ramp = new Float32Array(
					Math.floor(getContext().sampleRate * 0.3)
				);
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = i / (ramp.length - 1);
				}
				const playerBuff = new ToneAudioBuffer().fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.start(0);
				player.start(0.1);
			}, 0.31);
			expect(buff.max()).to.be.lessThan(1);
		});

		it("only seeks if player is started", async () => {
			const buff = await Offline(() => {
				const player = new Player(buffer).toDestination();
				player.seek(0.2, 0.01);
			}, 0.05);
			expect(buff.isSilent()).to.be.true;
		});

		it("seeking updates stopped state", async () => {
			await Offline(() => {
				const player = new Player(buffer).toDestination();
				player.start(0);
				player.seek(buffer.duration * 0.75, 0.5);

				return (time) => {
					whenBetween(time, 0, 0.5, () => {
						expect(player.state).to.equal("started");
					});
					whenBetween(time, 0.5, 0.5 + buffer.duration * 0.25, () => {
						expect(player.state).to.equal("started");
					});
					whenBetween(
						time,
						0.5 + buffer.duration * 0.25,
						Infinity,
						() => {
							expect(player.state).to.equal("stopped");
						}
					);
				};
			}, buffer.duration);
		});

		it("can seek to a position at the given time", async () => {
			const buff = await Offline(() => {
				const ramp = new Float32Array(
					Math.floor(getContext().sampleRate * 0.3)
				);
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = (i / ramp.length) * 0.3;
				}
				const playerBuff = new ToneAudioBuffer().fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.start(0);
				player.seek(0.2, 0.1);
			}, 0.3);
			buff.forEach((sample, time) => {
				if (time < 0.09) {
					expect(sample).to.be.within(0, 0.1);
				} else if (time > 0.1 && time < 0.19) {
					expect(sample).to.be.within(0.2, 0.3);
				}
			});
		});

		it("can be play for a specific duration", async () => {
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.toDestination();
				player.start(0).stop(0.1);
				return (time_2) => {
					whenBetween(time_2, 0.1, Infinity, () => {
						expect(player.state).to.equal("stopped");
					});
					whenBetween(time_2, 0, 0.1, () => {
						expect(player.state).to.equal("started");
					});
				};
			}, 0.3);
			buff.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.11,
				0.15
			);
		});

		it("stops playing if invoked with 'stop' at a sooner time", async () => {
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.toDestination();
				player.start(0).stop(0.1).stop(0.05);
			}, 0.3);
			expect(buff.getTimeOfLastSound()).to.be.closeTo(0.05, 0.02);
		});

		it("stops playing if at the last scheduled 'stop' time", async () => {
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.toDestination();
				player
					.start(0, 0, 0.05)
					.start(0.1, 0, 0.05)
					.start(0.2, 0, 0.05);
				player.stop(0.1);
			}, 0.3);
			expect(buff.getTimeOfLastSound()).to.be.closeTo(0.1, 0.02);
		});

		it("can retrigger multiple sources which all stop at the stop time", async () => {
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.toDestination();
				player.loop = true;
				player.start(0).start(0.1).start(0.2).stop(0.25);
			}, 0.4);
			expect(buff.getTimeOfLastSound()).to.be.closeTo(0.25, 0.02);
		});

		it("can be play for a specific duration passed in the 'start' method", async () => {
			const buff = await Offline(() => {
				const player = new Player(buffer);
				player.toDestination();
				player.start(0, 0, 0.1);
				return (time) => {
					whenBetween(time, 0.1, Infinity, () => {
						expect(player.state).to.equal("stopped");
					});
					whenBetween(time, 0, 0.1, () => {
						expect(player.state).to.equal("started");
					});
				};
			}, 0.3);
			expect(buff.getTimeOfLastSound()).to.be.closeTo(0.1, 0.02);
		});

		it("reports itself as stopped after a single iterations of the buffer", () => {
			return Offline(() => {
				const player = new Player(buffer).toDestination();
				player.start();

				return (time) => {
					whenBetween(time, buffer.duration, Infinity, () => {
						expect(player.state).to.equal("stopped");
					});
					whenBetween(time, 0, buffer.duration, () => {
						expect(player.state).to.equal("started");
					});
				};
			}, buffer.duration * 1.1);
		});

		it("plays synced to the Transport", async () => {
			const buff = await Offline(({ transport }) => {
				const player = new Player(buffer)
					.sync()
					.start(0)
					.toDestination();
				transport.start(0);
			}, 0.05);
			expect(buff.isSilent()).to.be.false;
		});

		it("does not play twice when the offset is very small", () => {
			// addresses #999 and #944
			return CompareToFile(
				() => {
					const player = new Player(buffer).toDestination();
					player.sync().start(0);
					getContext().transport.bpm.value = 125;
					getContext().transport.setLoopPoints(0, "1:0:0");
					getContext().transport.loop = true;
					getContext().transport.start(0);
				},
				"playerSyncLoop.wav",
				0.01
			);
		});

		it("offsets correctly when started by the Transport", async () => {
			const testSample =
				buffer.toArray(0)[
					Math.floor(0.13125 * getContext().sampleRate)
				];
			const buff = await Offline(({ transport }) => {
				const player = new Player(buffer)
					.sync()
					.start(0, 0.1)
					.toDestination();
				transport.start(0, 0.03125);
			}, 0.05);
			expect(buff.toArray()[0][0]).to.equal(testSample);
		});

		it("starts at the correct position when Transport is offset and playbackRate is not 1", async () => {
			const buff = await Offline(({ transport }) => {
				// make a ramp between 0-1
				const ramp = new Float32Array(
					Math.floor(getContext().sampleRate * 0.3)
				);
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = i / ramp.length;
				}
				const playerBuff = ToneAudioBuffer.fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.playbackRate = 0.5;
				player.sync().start(0);
				// start halfway through
				transport.start(0, 0.15);
			}, 0.05);
			// With playbackRate=0.5, transport position 0.15 maps to buffer position
			// 0.15 * 0.5 = 0.075. The ramp value there is 0.075 / 0.3 = 0.25.
			expect(buff.getValueAtTime(0)).to.be.closeTo(0.25, 0.03);
		});

		it("seeks to the correct buffer position when Transport starts at a non-zero offset with playbackRate != 1", async () => {
			const buff = await Offline(({ transport }) => {
				// Ramp 0 -> 1 over 0.4 s
				const ramp = new Float32Array(
					Math.floor(getContext().sampleRate * 0.4)
				);
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = i / ramp.length;
				}
				const playerBuff = ToneAudioBuffer.fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				// Buffer plays at 2x speed: 1 transport-second advances 2 buffer-seconds
				player.playbackRate = 2;
				player.sync().start(0);
				// Seek transport to 0.1 s. The player should start at buffer position
				// 0.1 * 2 = 0.2, giving a ramp value of 0.2 / 0.4 = 0.5.
				transport.start(0, 0.1);
			}, 0.05);
			expect(buff.getValueAtTime(0)).to.be.closeTo(0.5, 0.03);
		});

		it("explicit buffer-time offset is not scaled by playbackRate when synced", async () => {
			const buff = await Offline(({ transport }) => {
				const ramp = new Float32Array(
					Math.floor(getContext().sampleRate * 0.3)
				);
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = i / ramp.length;
				}
				const playerBuff = ToneAudioBuffer.fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.loop = true;
				player.playbackRate = 2;
				player.sync().start(0, 0.1);
				transport.start(0);
			}, 0.05);
			expect(buff.getValueAtTime(0)).to.be.closeTo(1 / 3, 0.03);
		});

		it("combines explicit buffer-time offset with transport-elapsed time scaled by playbackRate", async () => {
			const buff = await Offline(({ transport }) => {
				const ramp = new Float32Array(
					Math.floor(getContext().sampleRate * 0.3)
				);
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = i / ramp.length;
				}
				const playerBuff = ToneAudioBuffer.fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.loop = true;
				player.playbackRate = 2;
				player.sync().start(0, 0.1);
				transport.start(0, 0.05);
			}, 0.05);
			expect(buff.getValueAtTime(0)).to.be.closeTo(2 / 3, 0.03);
		});

		it("looping player wraps correctly when transport offset exceeds buffer duration (playbackRate=1)", async () => {
			// buffer duration = 1s, transport seeks to 2.5s
			// buffer offset = 2.5 * 1 = 2.5 → wrapped = 2.5 % 1 = 0.5
			const buff = await Offline(({ transport }) => {
				const ramp = new Float32Array(getContext().sampleRate); // 1 s
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = i / ramp.length;
				}
				const playerBuff = ToneAudioBuffer.fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.loop = true;
				player.sync().start(0);
				transport.start(0, 2.5);
			}, 0.05);
			expect(buff.getValueAtTime(0)).to.be.closeTo(0.5, 0.03);
		});

		it("looping player wraps correctly when transport offset exceeds buffer duration (playbackRate=2)", async () => {
			// buffer duration = 1s, transport seeks to 1.25s, playbackRate=2
			// buffer offset = 1.25 * 2 = 2.5 → wrapped = 2.5 % 1 = 0.5
			const buff = await Offline(({ transport }) => {
				const ramp = new Float32Array(getContext().sampleRate); // 1 s
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = i / ramp.length;
				}
				const playerBuff = ToneAudioBuffer.fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.loop = true;
				player.playbackRate = 2;
				player.sync().start(0);
				transport.start(0, 1.25);
			}, 0.05);
			expect(buff.getValueAtTime(0)).to.be.closeTo(0.5, 0.03);
		});

		it("looping player with loopStart/loopEnd wraps correctly when transport offset exceeds loop duration (playbackRate=2)", async () => {
			// buffer duration = 1s, loopStart=0.2, loopEnd=1.0, loopDuration=0.8
			// transport seeks to 1.15s, playbackRate=2
			// buffer offset = 1.15 * 2 = 2.3
			// wrapped = ((2.3 - 0.2) % 0.8) + 0.2 = (2.1 % 0.8) + 0.2 = 0.5 + 0.2 = 0.7
			// ramp value at 0.7 in a 1s ramp = 0.7
			const buff = await Offline(({ transport }) => {
				const ramp = new Float32Array(getContext().sampleRate); // 1 s
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = i / ramp.length;
				}
				const playerBuff = ToneAudioBuffer.fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.loop = true;
				player.loopStart = 0.2;
				player.loopEnd = 1.0;
				player.playbackRate = 2;
				player.sync().start(0);
				transport.start(0, 1.15);
			}, 0.05);
			expect(buff.getValueAtTime(0)).to.be.closeTo(0.7, 0.03);
		});

		it("starts with an offset when synced and started after Transport is running", async () => {
			const buff = await Offline(({ transport }) => {
				const ramp = new Float32Array(
					Math.floor(getContext().sampleRate * 0.3)
				);
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = (i / ramp.length) * 0.3;
				}
				const playerBuff = new ToneAudioBuffer().fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				transport.start(0);
				return atTime(0.1, () => {
					player.sync().start(0);
				});
			}, 0.3);
			expect(buff.getValueAtTime(0)).to.equal(0);
			expect(buff.getValueAtTime(0.05)).to.equal(0);
			expect(buff.getValueAtTime(0.11)).to.be.closeTo(0.11, 0.01);
			expect(buff.getValueAtTime(0.2)).to.be.closeTo(0.2, 0.01);
		});

		it("can pass in an offset when synced and started after Transport is running", async () => {
			const buff = await Offline(({ transport }) => {
				const ramp = new Float32Array(
					Math.floor(getContext().sampleRate * 0.3)
				);
				for (let i = 0; i < ramp.length; i++) {
					ramp[i] = (i / ramp.length) * 0.3;
				}
				const playerBuff = new ToneAudioBuffer().fromArray(ramp);
				const player = new Player(playerBuff).toDestination();
				player.loop = true;
				transport.start(0);
				return atTime(0.1, () => {
					player.sync().start(0, 0.1);
				});
			}, 0.3);
			expect(buff.getValueAtTime(0)).to.equal(0);
			expect(buff.getValueAtTime(0.05)).to.equal(0);
			expect(buff.getValueAtTime(0.11)).to.be.closeTo(0.21, 0.01);
			expect(buff.getValueAtTime(0.15)).to.be.closeTo(0.25, 0.01);
			expect(buff.getValueAtTime(0.2)).to.be.closeTo(0.0, 0.01);
			expect(buff.getValueAtTime(0.25)).to.be.closeTo(0.05, 0.01);
		});

		it("scales remaining synced duration by playbackRate when seeking mid-clip or past clip end (playbackRate = 2)", async () => {
			// Mid-clip seek with non-zero startTime and explicit buffer offset:
			// buffer [0.1, 0.5] at 2x spans Transport [0.2, 0.4].
			// Seeking to 0.3 leaves 0.2s buffer = 0.1s wall time (buffer [0.3, 0.5]).
			const midBuff = await Offline(
				({ transport, sampleRate }) => {
					const ramp = new Float32Array(sampleRate);
					for (let i = 0; i < ramp.length; i++) {
						ramp[i] = i / ramp.length;
					}
					const player = new Player(
						ToneAudioBuffer.fromArray(ramp)
					).toDestination();
					player.playbackRate = 2;
					player.sync().start(0.2, 0.1, 0.4);
					transport.start(0, 0.3);
				},
				0.3,
				1,
				44100
			);
			expect(midBuff.getValueAtTime(0.01) as number).to.be.closeTo(
				0.32,
				0.02
			);
			expect(midBuff.getValueAtTime(0.05) as number).to.be.closeTo(
				0.4,
				0.02
			);
			expect(midBuff.getValueAtTime(0.09) as number).to.be.closeTo(
				0.48,
				0.02
			);
			expect(midBuff.getTimeOfLastSound()).to.be.closeTo(0.1, 0.005);
			let midTailPeak = 0;
			midBuff.forEachBetween(
				(sample) => {
					midTailPeak = Math.max(midTailPeak, Math.abs(sample));
				},
				0.105,
				0.29
			);
			expect(midTailPeak).to.equal(0);

			// Seek past wall-time clip end (0.2s) while still below raw buffer duration (0.4s)
			let pastEndStops = 0;
			const pastEndBuff = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						onstop: () => {
							pastEndStops++;
						},
					}).toDestination();
					player.playbackRate = 2;
					player.sync().start(0, 0, 0.4);
					transport.start(0, 0.25);
				},
				0.2,
				1,
				44100
			);
			expect(pastEndBuff.isSilent()).to.equal(true);
			expect(pastEndStops).to.equal(0);

			// Seek to exact wall-time clip end (0.5 / 2 = 0.25s = 96 exact ticks at 120 BPM)
			const exactEndBuff = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player(
						ToneAudioBuffer.fromArray(ones)
					).toDestination();
					player.playbackRate = 2;
					player.sync().start(0, 0, 0.5);
					transport.start(0, 0.25);
				},
				0.2,
				1,
				44100
			);
			expect(exactEndBuff.isSilent()).to.equal(true);
		});

		it("scales remaining synced duration by playbackRate when seeking mid-clip (playbackRate = 0.5)", async () => {
			// Mid-clip seek before raw buffer duration (0.2 < 0.4):
			// remaining buffer = 0.4 - 0.2 * 0.5 = 0.3s -> wall duration = 0.6s
			const earlyBuff = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player(
						ToneAudioBuffer.fromArray(ones)
					).toDestination();
					player.playbackRate = 0.5;
					player.sync().start(0, 0, 0.4);
					transport.start(0, 0.2);
				},
				0.75,
				1,
				44100
			);
			expect(earlyBuff.getValueAtTime(0.5) as number).to.be.closeTo(
				1,
				0.01
			);
			expect(earlyBuff.getTimeOfLastSound()).to.be.closeTo(0.6, 0.005);
			let earlyTailPeak = 0;
			earlyBuff.forEachBetween(
				(sample) => {
					earlyTailPeak = Math.max(earlyTailPeak, Math.abs(sample));
				},
				0.61,
				0.74
			);
			expect(earlyTailPeak).to.equal(0);

			// Mid-clip seek past raw buffer duration (0.5 > 0.4) but before wall end (0.8s):
			// buffer [0.1, 0.5] at 0.5x spans Transport [0.2, 1.0].
			// Seeking to 0.7 leaves 0.15s buffer = 0.3s wall time (buffer [0.35, 0.5]).
			const lateBuff = await Offline(
				({ transport, sampleRate }) => {
					const ramp = new Float32Array(sampleRate);
					for (let i = 0; i < ramp.length; i++) {
						ramp[i] = i / ramp.length;
					}
					const player = new Player(
						ToneAudioBuffer.fromArray(ramp)
					).toDestination();
					player.playbackRate = 0.5;
					player.sync().start(0.2, 0.1, 0.4);
					transport.start(0, 0.7);
				},
				0.45,
				1,
				44100
			);
			expect(lateBuff.getValueAtTime(0.02) as number).to.be.closeTo(
				0.36,
				0.02
			);
			expect(lateBuff.getValueAtTime(0.15) as number).to.be.closeTo(
				0.425,
				0.02
			);
			expect(lateBuff.getTimeOfLastSound()).to.be.closeTo(0.3, 0.005);
			let lateTailPeak = 0;
			lateBuff.forEachBetween(
				(sample) => {
					lateTailPeak = Math.max(lateTailPeak, Math.abs(sample));
				},
				0.31,
				0.44
			);
			expect(lateTailPeak).to.equal(0);

			// Seek past wall-time clip end (0.4 / 0.5 = 0.8s)
			const pastEndBuff = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player(
						ToneAudioBuffer.fromArray(ones)
					).toDestination();
					player.playbackRate = 0.5;
					player.sync().start(0, 0, 0.4);
					transport.start(0, 0.85);
				},
				0.2,
				1,
				44100
			);
			expect(pastEndBuff.isSilent()).to.equal(true);

			// Joining an already-running Transport past raw buffer duration (0.4s)
			const runningBuff = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player(
						ToneAudioBuffer.fromArray(ones)
					).toDestination();
					player.playbackRate = 0.5;
					transport.start(0, 0.4);
					return atTime(0.1, () => {
						player.sync().start(0, 0, 0.4);
					});
				},
				0.55,
				1,
				44100
			);
			expect(runningBuff.getValueAtTime(0.05) as number).to.equal(0);
			expect(runningBuff.getValueAtTime(0.25) as number).to.be.closeTo(
				1,
				0.01
			);
			expect(runningBuff.getTimeOfLastSound()).to.be.closeTo(0.4, 0.01);
			let runningTailPeak = 0;
			runningBuff.forEachBetween(
				(sample) => {
					runningTailPeak = Math.max(
						runningTailPeak,
						Math.abs(sample)
					);
				},
				0.42,
				0.54
			);
			expect(runningTailPeak).to.equal(0);
		});

		it("preserves playbackRate-scaled synced duration when looping and across Transport loop wraps", async () => {
			// Looping player at 2x: 0.8s buffer duration -> 0.4s wall; seek to 0.1s -> 0.3s remaining
			const loopFastMid = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(
						Math.floor(sampleRate * 0.2)
					).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						loop: true,
						playbackRate: 2,
					}).toDestination();
					player.sync().start(0, 0, 0.8);
					transport.start(0, 0.1);
				},
				0.45,
				1,
				44100
			);
			expect(loopFastMid.getTimeOfLastSound()).to.be.closeTo(0.3, 0.005);
			let loopFastTail = 0;
			loopFastMid.forEachBetween(
				(sample) => {
					loopFastTail = Math.max(loopFastTail, Math.abs(sample));
				},
				0.31,
				0.44
			);
			expect(loopFastTail).to.equal(0);

			// Looping player at 2x seeked past wall end (0.45 > 0.4) must stay silent
			const loopFastPast = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(
						Math.floor(sampleRate * 0.2)
					).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						loop: true,
						playbackRate: 2,
					}).toDestination();
					player.sync().start(0, 0, 0.8);
					transport.start(0, 0.45);
				},
				0.2,
				1,
				44100
			);
			expect(loopFastPast.isSilent()).to.equal(true);

			// Looping player at 0.5x seeked past raw buffer duration (0.5 > 0.4, wall end = 0.8s)
			const loopSlowMid = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(
						Math.floor(sampleRate * 0.2)
					).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						loop: true,
						playbackRate: 0.5,
					}).toDestination();
					player.sync().start(0, 0, 0.4);
					transport.start(0, 0.5);
				},
				0.45,
				1,
				44100
			);
			expect(loopSlowMid.getValueAtTime(0.15) as number).to.be.closeTo(
				1,
				0.01
			);
			expect(loopSlowMid.getTimeOfLastSound()).to.be.closeTo(0.3, 0.005);

			// Transport loopStart mid-clip at 2x (0.125s = 48 ticks, 0.5s = 192 ticks at 120 BPM)
			const transportLoopBuff = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						playbackRate: 2,
					}).toDestination();
					player.sync().start(0, 0, 0.5);
					transport.setLoopPoints(0.125, 0.5);
					transport.loop = true;
					transport.start(0);
				},
				0.85,
				1,
				44100
			);
			expect(
				transportLoopBuff.getValueAtTime(0.55) as number
			).to.be.closeTo(1, 0.01);
			let wrapTailPeak = 0;
			transportLoopBuff.forEachBetween(
				(sample) => {
					wrapTailPeak = Math.max(wrapTailPeak, Math.abs(sample));
				},
				0.64,
				0.84
			);
			expect(wrapTailPeak).to.equal(0);
		});

		it('stays silent when synced with duration === 0 or "0s" and Transport seeks past start', async () => {
			let zeroStops = 0;
			const zeroNonLoop = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						onstop: () => {
							zeroStops++;
						},
					}).toDestination();
					player.sync().start(0, 0, 0);
					transport.start(0, 0.1);
				},
				0.2,
				1,
				44100
			);
			expect(zeroNonLoop.isSilent()).to.equal(true);
			expect(zeroStops).to.equal(0);

			const zeroLoop = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						loop: true,
					}).toDestination();
					player.sync().start(0, 0, 0);
					transport.start(0, 0.1);
				},
				0.2,
				1,
				44100
			);
			expect(zeroLoop.isSilent()).to.equal(true);

			const zeroString = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player(
						ToneAudioBuffer.fromArray(ones)
					).toDestination();
					player.sync().start(0, 0, "0s");
					transport.start(0, 0.1);
				},
				0.2,
				1,
				44100
			);
			expect(zeroString.isSilent()).to.equal(true);

			const zeroWhileRunning = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player(
						ToneAudioBuffer.fromArray(ones)
					).toDestination();
					transport.start(0);
					return atTime(0.1, () => {
						player.sync().start(0, 0, 0);
					});
				},
				0.25,
				1,
				44100
			);
			expect(zeroWhileRunning.isSilent()).to.equal(true);

			const zeroAtOrigin = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						playbackRate: 2,
					}).toDestination();
					player.sync().start(0, 0, 0);
					transport.start(0, 0);
				},
				0.2,
				1,
				44100
			);
			expect(zeroAtOrigin.isSilent()).to.equal(true);
		});

		it("clamps fadeOut against rate-scaled remaining synced duration on mid-clip seek", async () => {
			// 0.4s buffer duration at 2x = 0.2s wall; seek to 0.15s -> 0.05s wall remaining
			const buff = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeOut: 0.1,
						playbackRate: 2,
					}).toDestination();
					player.sync().start(0, 0, 0.4);
					transport.start(0, 0.15);
				},
				0.2,
				1,
				44100
			);
			expect(buff.getValueAtTime(0.025) as number).to.be.closeTo(
				0.5,
				0.03
			);
			const samples = buff.toArray()[0];
			let maxStep = 0;
			for (let i = 1; i < samples.length; i++) {
				maxStep = Math.max(maxStep, Math.abs(samples[i] - samples[i - 1]));
			}
			expect(maxStep).to.be.below(0.01);
			let tailPeak = 0;
			buff.forEachBetween(
				(sample) => {
					tailPeak = Math.max(tailPeak, Math.abs(sample));
				},
				0.055,
				0.19
			);
			expect(tailPeak).to.equal(0);
		});

		it("applies updated playbackRate to remaining synced duration and preserves playbackRate = 1", async () => {
			const updatedRateBuff = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player(
						ToneAudioBuffer.fromArray(ones)
					).toDestination();
					player.sync().start(0, 0, 0.4);
					player.playbackRate = 2;
					transport.start(0, 0.1);
				},
				0.25,
				1,
				44100
			);
			expect(updatedRateBuff.getTimeOfLastSound()).to.be.closeTo(
				0.1,
				0.005
			);
			let updatedTailPeak = 0;
			updatedRateBuff.forEachBetween(
				(sample) => {
					updatedTailPeak = Math.max(
						updatedTailPeak,
						Math.abs(sample)
					);
				},
				0.105,
				0.24
			);
			expect(updatedTailPeak).to.equal(0);

			const unityRateBuff = await Offline(
				({ transport, sampleRate }) => {
					const ones = new Float32Array(sampleRate).fill(1);
					const player = new Player(
						ToneAudioBuffer.fromArray(ones)
					).toDestination();
					player.sync().start(0, 0, 0.4);
					transport.start(0, 0.1);
				},
				0.45,
				1,
				44100
			);
			expect(unityRateBuff.getTimeOfLastSound()).to.be.closeTo(
				0.3,
				0.005
			);
		});

		it("fades in and out correctly", async () => {
			let duration = 0.5;
			const buff = await Offline(() => {
				const onesArray = new Float32Array(
					getContext().sampleRate * duration
				);
				onesArray.forEach((sample, index) => {
					onesArray[index] = 1;
				});
				const onesBuffer = ToneAudioBuffer.fromArray(onesArray);
				const player = new Player({
					url: onesBuffer,
					fadeOut: 0.1,
					fadeIn: 0.1,
				}).toDestination();
				player.start(0);
			}, 0.6);
			expect(buff.getRmsAtTime(0)).to.be.closeTo(0, 0.1);
			expect(buff.getRmsAtTime(0.05)).to.be.closeTo(0.5, 0.1);
			expect(buff.getRmsAtTime(0.1)).to.be.closeTo(1, 0.1);
			duration -= 0.1;
			expect(buff.getRmsAtTime(duration)).to.be.closeTo(1, 0.1);
			expect(buff.getRmsAtTime(duration + 0.05)).to.be.closeTo(0.5, 0.1);
			expect(buff.getRmsAtTime(duration + 0.1)).to.be.closeTo(0, 0.1);
		});

		const computeMaxStep = (
			samples: Float32Array,
			startIndex = 1,
			endIndex = samples.length
		): number => {
			let maxStep = 0;
			for (let i = startIndex; i < endIndex; i++) {
				maxStep = Math.max(
					maxStep,
					Math.abs(samples[i] - samples[i - 1])
				);
			}
			return maxStep;
		};

		it("clamps fadeOut to remaining buffer duration on start near EOF to avoid a cutoff click", async () => {
			const buff = await Offline(
				(ctx) => {
					const ones = new Float32Array(ctx.sampleRate * 0.5).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeOut: 0.2,
					}).toDestination();
					player.start(0, 0.4);
				},
				0.25,
				1,
				44100
			);
			expect(buff.getValueAtTime(0) as number).to.be.above(0.9);
			expect(buff.getValueAtTime(0.05) as number).to.be.closeTo(
				0.5,
				0.02
			);
			expect(computeMaxStep(buff.toArray()[0])).to.be.below(0.01);
			buff.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.105,
				0.24
			);
		});

		it("scales fadeIn and fadeOut proportionally on short slices without silencing the note", async () => {
			const buff = await Offline(
				(ctx) => {
					const ones = new Float32Array(ctx.sampleRate * 0.5).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeIn: 0.05,
						fadeOut: 0.2,
					}).toDestination();
					player.start(0, 0, 0.1);
				},
				0.25,
				1,
				44100
			);
			const samples = buff.toArray()[0];
			expect(samples[0]).to.equal(0);
			expect(buff.max()).to.be.above(0.3);
			expect(buff.getValueAtTime(0.02) as number).to.be.above(0.9);
			expect(buff.getValueAtTime(0.06) as number).to.be.closeTo(
				0.5,
				0.03
			);
			expect(computeMaxStep(samples)).to.be.below(0.01);
			buff.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.105,
				0.24
			);
		});

		it("clamps fadeOut to remaining buffer duration when stop() is called near EOF", async () => {
			// Upfront scheduled stop near EOF
			const scheduledBuff = await Offline(
				(ctx) => {
					const ones = new Float32Array(ctx.sampleRate * 0.5).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeOut: 0.2,
					}).toDestination();
					player.start(0).stop(0.4);
				},
				0.65,
				1,
				44100
			);
			expect(scheduledBuff.getValueAtTime(0.35) as number).to.be.above(
				0.95
			);
			expect(scheduledBuff.getValueAtTime(0.45) as number).to.be.closeTo(
				0.5,
				0.02
			);
			expect(computeMaxStep(scheduledBuff.toArray()[0])).to.be.below(
				0.01
			);
			scheduledBuff.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.505,
				0.64
			);

			// Live stop called mid-implicit-fadeOut near EOF
			const liveBuff = await Offline(
				(ctx) => {
					const ones = new Float32Array(ctx.sampleRate * 0.5).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeOut: 0.2,
					}).toDestination();
					player.start(0);
					return atTime(0.4, () => {
						player.stop();
					});
				},
				0.65,
				1,
				44100
			);
			expect(liveBuff.getValueAtTime(0.45) as number).to.be.closeTo(
				0.25,
				0.03
			);
			expect(computeMaxStep(liveBuff.toArray()[0])).to.be.below(0.01);
			liveBuff.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.505,
				0.64
			);
		});

		it("clamps fadeOut on restart() near EOF and preserves full fadeOut when looping", async () => {
			const restartBuff = await Offline(
				(ctx) => {
					const ones = new Float32Array(ctx.sampleRate * 0.5).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeOut: 0.2,
					}).toDestination();
					player.start(0);
					player.restart(0.4);
				},
				0.6,
				1,
				44100
			);
			const restartSamples = restartBuff.toArray()[0];
			expect(
				computeMaxStep(
					restartSamples,
					Math.floor(0.45 * 44100),
					Math.floor(0.55 * 44100)
				)
			).to.be.below(0.01);
			expect(restartBuff.getValueAtTime(0.52) as number).to.be.closeTo(
				1,
				0.02
			);

			const loopBuff = await Offline(
				(ctx) => {
					const ones = new Float32Array(ctx.sampleRate * 0.5).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeOut: 0.2,
						loop: true,
					}).toDestination();
					player.start(0).stop(0.4);
				},
				0.7,
				1,
				44100
			);
			expect(loopBuff.getValueAtTime(0.5) as number).to.be.closeTo(
				0.5,
				0.02
			);
			expect(computeMaxStep(loopBuff.toArray()[0])).to.be.below(0.01);
			loopBuff.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.605,
				0.69
			);
		});

		it("updates buffer EOF tracking after playbackRate changes before explicit stop()", async () => {
			const buff = await Offline(
				(ctx) => {
					const ones = new Float32Array(ctx.sampleRate * 0.5).fill(1);
					const player = new Player({
						url: ToneAudioBuffer.fromArray(ones),
						fadeOut: 0.2,
					}).toDestination();
					player.start(0);
					return [
						atTime(0.1, () => {
							player.playbackRate = 2;
						}),
						atTime(0.25, () => {
							player.stop();
						}),
					];
				},
				0.45,
				1,
				44100
			);
			expect(computeMaxStep(buff.toArray()[0])).to.be.below(0.01);
			buff.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.31,
				0.44
			);
		});

		it("stops only last activeSource when restarting at intervals < latencyHint", (done) => {
			const originalLookAhead = getContext().lookAhead;
			getContext().lookAhead = 0.3;
			const player = new Player({
				onload(): void {
					player.start(undefined, undefined, 1);
					setTimeout(
						() => player.restart(undefined, undefined, 1),
						50
					);
					setTimeout(
						() => player.restart(undefined, undefined, 1),
						100
					);
					setTimeout(
						() => player.restart(undefined, undefined, 1),
						150
					);
					setTimeout(() => {
						player.restart(undefined, undefined, 1);
						const checkStopTimes = new Set();
						// @ts-ignore
						player._activeSources.forEach((source) => {
							// @ts-ignore
							checkStopTimes.add(source._stopTime);
						});
						getContext().lookAhead = originalLookAhead;
						// ensure each source has a different stopTime
						expect(checkStopTimes.size).to.equal(
							// @ts-ignore
							player._activeSources.size
						);
						done();
					}, 250);
				},
				url: "./test/audio/sine.wav",
			});
		});
	});

	context("progress", () => {
		it("can get the progress of the player", async () => {
			await Offline(() => {
				const player = new Player(buffer);
				player.start(0);
				return (time) => {
					whenBetween(time, 0, buffer.duration, () => {
						expect(player.progress).to.be.closeTo(time, 0.01);
					});
					whenBetween(time, buffer.duration, Infinity, () => {
						expect(player.progress).to.equal(0);
					});
				};
			}, buffer.duration * 1.1);
		});

		it("progress goes back to 0 when the player loops", async () => {
			await Offline(() => {
				const player = new Player(buffer);
				player.loop = true;
				player.start(0);
				return (time) => {
					whenBetween(time, 0, buffer.duration, () => {
						expect(player.progress).to.be.closeTo(time, 0.01);
					});
					whenBetween(
						time,
						buffer.duration,
						buffer.duration * 2,
						() => {
							expect(player.progress).to.be.closeTo(
								time - buffer.duration,
								0.01
							);
						}
					);
				};
			}, buffer.duration * 2);
		});

		it("loops between loopStart and loopEnd", async () => {
			await Offline(() => {
				const player = new Player(buffer);
				player.loop = true;
				player.loopStart = 0.1;
				player.loopEnd = 0.9;
				player.start(0);
				return (time) => {
					whenBetween(time, 0, 0.8, () => {
						expect(player.progress).to.be.closeTo(time + 0.1, 0.01);
					});
					whenBetween(time, 0.8, 1.6, () => {
						expect(player.progress).to.be.closeTo(time - 0.7, 0.01);
					});
					whenBetween(time, 1.6, 2.4, () => {
						expect(player.progress).to.be.closeTo(time - 1.5, 0.01);
					});
				};
			}, 2.4);
		});

		it("progress updates at the rate of the playbackRate", async () => {
			await Offline(() => {
				const player = new Player(buffer);
				player.playbackRate = 2;
				player.start(0);
				return (time) => {
					whenBetween(time, 0, buffer.duration / 2, () => {
						expect(player.progress).to.be.closeTo(time * 2, 0.01);
					});
					whenBetween(time, buffer.duration / 2, Infinity, () => {
						expect(player.progress).to.be.equal(0);
					});
				};
			}, buffer.duration);
		});

		it("playbackRate can be changed after start", async () => {
			let playbackRateChanged = false;
			await Offline(() => {
				const player = new Player(buffer);
				player.start(0);
				return (time) => {
					whenBetween(time, 0, buffer.duration * 0.5, () => {
						expect(player.progress).to.be.closeTo(time, 0.01);
					});
					if (!playbackRateChanged && time > buffer.duration * 0.5) {
						playbackRateChanged = true;
						player.playbackRate = 2;
					}
					// after the playbackRate is changed, the progress should move half as fast
					whenBetween(
						time,
						buffer.duration * 0.5,
						buffer.duration * 0.75,
						() => {
							const timeAfterHalf = time - buffer.duration * 0.5;
							expect(player.progress).to.be.closeTo(
								buffer.duration * 0.5 + timeAfterHalf * 2,
								0.01
							);
						}
					);

					whenBetween(time, buffer.duration * 0.75, Infinity, () => {
						expect(player.progress).to.be.equal(0);
					});
				};
			}, buffer.duration);
		});

		it("can start at an offset", async () => {
			await Offline(() => {
				const player = new Player(buffer);
				player.start(0, buffer.duration / 2);
				return (time) => {
					whenBetween(time, 0.01, buffer.duration / 2, () => {
						expect(player.progress).to.be.closeTo(
							time + buffer.duration / 2,
							0.01
						);
					});
					whenBetween(time, buffer.duration / 2, Infinity, () => {
						expect(player.progress).to.be.equal(0);
					});
				};
			}, buffer.duration);
		});

		it("can seek to a new position", async () => {
			await Offline(() => {
				const player = new Player(buffer);
				player.start(0);
				player.seek(0, buffer.duration / 2);
				return (time) => {
					whenBetween(time, 0, buffer.duration * 0.5, () => {
						expect(player.progress).to.be.closeTo(time, 0.01);
					});
					whenBetween(
						time,
						buffer.duration * 0.5,
						buffer.duration * 1.5,
						() => {
							expect(player.progress).to.be.closeTo(
								time - buffer.duration * 0.5,
								0.01
							);
						}
					);
					whenBetween(time, buffer.duration * 1.5, Infinity, () => {
						expect(player.progress).to.be.equal(0);
					});
				};
			}, buffer.duration * 2);
		});

		it("can start and stop multiple times", async () => {
			await Offline(() => {
				const player = new Player(buffer);
				player.start(0);
				player.stop(0.1);
				player.start(0.2, buffer.duration / 2);
				player.stop(0.3);
				return (time) => {
					whenBetween(time, 0, 0.1, () => {
						expect(player.progress).to.be.closeTo(time, 0.01);
					});
					whenBetween(time, 0.1, 0.2, () => {
						expect(player.progress).to.equal(0);
					});
					whenBetween(time, 0.2, 0.3, () => {
						expect(player.progress).to.be.closeTo(
							time - 0.2 + buffer.duration / 2,
							0.01
						);
					});
					whenBetween(time, 0.3, 0.4, () => {
						expect(player.progress).to.equal(0);
					});
				};
			}, 0.4);
		});

		it("can seek multiple times", async () => {
			await Offline(() => {
				const player = new Player(buffer);
				player.start(0);
				player.seek(1, 0.5);
				player.seek(0, 1);
				player.seek(1.5, 1.5);
				return (time) => {
					whenBetween(time, 0, 0.5, () => {
						expect(player.progress).to.be.closeTo(time, 0.01);
					});
					whenBetween(time, 0.5, 1, () => {
						expect(player.progress).to.be.closeTo(time + 0.5, 0.01);
					});
					whenBetween(time, 1, 1.5, () => {
						expect(player.progress).to.be.closeTo(time - 1, 0.01);
					});
					whenBetween(time, 1.5, buffer.duration, () => {
						expect(player.progress).to.be.closeTo(time, 0.01);
					});
					whenBetween(time, buffer.duration, Infinity, () => {
						expect(player.progress).to.equal(0);
					});
				};
			}, 3);
		});

		it("tracks progress accurately before reaching loopEnd when offset < loopStart", async () => {
			let observedBefore = -1;
			let observedAfter = -1;
			await Offline((ctx) => {
				const sine = new Float32Array(ctx.sampleRate);
				for (let i = 0; i < sine.length; i++) {
					sine[i] =
						Math.sin((2 * Math.PI * 440 * i) / ctx.sampleRate) *
						0.5;
				}
				const sineBuffer = ToneAudioBuffer.fromArray(sine);
				const player = new Player({
					url: sineBuffer,
					loop: true,
					loopStart: 0.6,
					loopEnd: 0.8,
				}).toDestination();
				player.start(0, 0.1);
				return [
					atTime(0.02, () => {
						observedBefore = player.progress;
					}),
					atTime(0.72, () => {
						observedAfter = player.progress;
					}),
				];
			}, 0.8);
			expect(observedBefore).to.be.closeTo(0.12, 0.015);
			expect(observedAfter).to.be.closeTo(0.62, 0.015);
		});

		it("stops cleanly when loop is enabled after scheduling a future start", async () => {
			let stateMid = "";
			let stateAfterStop = "";
			const stoppedLoopBuffer = await Offline((ctx) => {
				const ones = new Float32Array(Math.floor(ctx.sampleRate * 0.5));
				ones.fill(0.5);
				const player = new Player({
					url: ToneAudioBuffer.fromArray(ones),
				}).toDestination();
				player.start(0.1);
				player.loop = true;
				player.stop(0.25);
				return [
					atTime(0.15, () => {
						stateMid = player.state;
					}),
					atTime(0.3, () => {
						stateAfterStop = player.state;
					}),
				];
			}, 0.45);
			expect(stateMid).to.equal("started");
			expect(stateAfterStop).to.equal("stopped");
			expect(stoppedLoopBuffer.getRmsAtTime(0.15)).to.be.above(0.1);
			expect(stoppedLoopBuffer.getRmsAtTime(0.35)).to.equal(0);

			const cancelledFutureBuffer = await Offline((ctx) => {
				const ones = new Float32Array(Math.floor(ctx.sampleRate * 0.5));
				ones.fill(0.5);
				const player = new Player({
					url: ToneAudioBuffer.fromArray(ones),
				}).toDestination();
				player.loop = true;
				player.start(0.2);
				player.stop(0.1);
			}, 0.35);
			expect(cancelledFutureBuffer.isSilent()).to.equal(true);
		});
	});

	context("Failed start and dispose", () => {
		it("disposes cleanly without leaking listeners or resources after a failed start() on a suspended context", async () => {
			const rawContext = createAudioContext();
			await rawContext.suspend();
			const ctx = new Context(rawContext);
			const createConstantSourceSpy = sinon.spy(
				ctx,
				"createConstantSource"
			);
			try {
				expect(ctx.state).to.equal("suspended");
				const ctxEvents = ctx as unknown as {
					_events?: { statechange?: unknown[] };
				};
				const player = new Player({ context: ctx });
				expect(ctxEvents._events?.statechange?.length).to.equal(1);

				expect(() => player.start()).to.throw(
					"buffer is either not set or not loaded"
				);
				expect(player.state).to.equal("stopped");

				const internals = player as unknown as {
					_activeSources: Set<unknown>;
					_buffer: { disposed: boolean };
					_constantSource: { disposed: boolean };
					_progressOffset: { disposed: boolean };
					_progressTracker: { disposed: boolean };
				};
				expect(internals._activeSources.size).to.equal(0);
				expect(() => player.dispose()).to.not.throw();
				expect(player.disposed).to.equal(true);
				expect(internals._activeSources.size).to.equal(0);
				expect(internals._constantSource.disposed).to.equal(true);
				expect(internals._buffer.disposed).to.equal(true);
				expect(internals._progressTracker.disposed).to.equal(true);
				expect(internals._progressOffset.disposed).to.equal(true);
				expect(ctxEvents._events?.statechange).to.equal(undefined);

				const retryPlayer = new Player({ context: ctx });
				expect(() => retryPlayer.start()).to.throw(
					"buffer is either not set or not loaded"
				);
				expect(retryPlayer.state).to.equal("stopped");
				retryPlayer.buffer = buffer;
				expect(() => retryPlayer.start()).to.not.throw();
				expect(retryPlayer.state).to.equal("started");
				expect(() => retryPlayer.dispose()).to.not.throw();
				expect(ctxEvents._events?.statechange).to.equal(undefined);

				await ctx.resume();
				expect(ctx.state).to.equal("running");
				expect(createConstantSourceSpy.callCount).to.equal(0);
			} finally {
				createConstantSourceSpy.restore();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("disposes the temporary ToneBufferSource and allows clean disposal when ToneBufferSource.start() throws", () => {
			const startStub = sinon
				.stub(ToneBufferSource.prototype, "start")
				.throws(new Error("source start failed"));
			const sourceDisposeSpy = sinon.spy(
				ToneBufferSource.prototype,
				"dispose"
			);
			const player = new Player(buffer);
			try {
				expect(() => player.start()).to.throw("source start failed");
				expect(player.state).to.equal("stopped");
				const internals = player as unknown as {
					_activeSources: Set<unknown>;
					_buffer: { disposed: boolean };
					_constantSource: { disposed: boolean };
					_progressOffset: { disposed: boolean };
					_progressTracker: { disposed: boolean };
				};
				expect(internals._activeSources.size).to.equal(0);
				expect(sourceDisposeSpy.callCount).to.equal(1);
				expect(() => player.dispose()).to.not.throw();
				expect(player.disposed).to.equal(true);
				expect(internals._constantSource.disposed).to.equal(true);
				expect(internals._buffer.disposed).to.equal(true);
				expect(internals._progressTracker.disposed).to.equal(true);
				expect(internals._progressOffset.disposed).to.equal(true);
			} finally {
				startStub.restore();
				sourceDisposeSpy.restore();
				if (!player.disposed) {
					player.dispose();
				}
			}
		});

		it("disposes all players and buffers in Players after a failed player.start()", () => {
			const players = new Players({
				a: new ToneAudioBuffer(),
				b: buffer,
			});
			const playerA = players.player("a");
			const playerB = players.player("b");
			expect(() => playerA.start()).to.throw(
				"buffer is either not set or not loaded"
			);
			expect(playerA.state).to.equal("stopped");
			expect(() => players.dispose()).to.not.throw();
			expect(players.disposed).to.equal(true);
			expect(playerA.disposed).to.equal(true);
			expect(playerB.disposed).to.equal(true);
			expect(
				(
					players as unknown as {
						_buffers: { disposed: boolean };
					}
				)._buffers.disposed
			).to.equal(true);
		});

		it("invokes onstop and cleans up activeSources when started with duration === 0 or offset >= buffer.duration", async () => {
			let zeroDurationStops = 0;
			let zeroDurationActiveAfter = -1;
			let zeroDurationStateAfter = "";
			const zeroDurationOutput = await Offline(() => {
				const player = new Player({
					url: buffer,
					onstop: () => {
						zeroDurationStops++;
					},
				}).toDestination();
				player.start(0, 0, 0);
				return atTime(0.05, () => {
					zeroDurationActiveAfter = (
						player as unknown as { _activeSources: Set<unknown> }
					)._activeSources.size;
					zeroDurationStateAfter = player.state;
					expect(() => player.dispose()).to.not.throw();
				});
			}, 0.1);
			expect(zeroDurationOutput.isSilent()).to.equal(true);
			expect(zeroDurationStops).to.equal(1);
			expect(zeroDurationActiveAfter).to.equal(0);
			expect(zeroDurationStateAfter).to.equal("stopped");

			let pastEndStops = 0;
			let pastEndActiveAfter = -1;
			let pastEndStateAfter = "";
			const pastEndOutput = await Offline(() => {
				const player = new Player({
					url: buffer,
					onstop: () => {
						pastEndStops++;
					},
				}).toDestination();
				player.start(0, buffer.duration);
				return atTime(0.05, () => {
					pastEndActiveAfter = (
						player as unknown as { _activeSources: Set<unknown> }
					)._activeSources.size;
					pastEndStateAfter = player.state;
					expect(() => player.dispose()).to.not.throw();
				});
			}, 0.1);
			expect(pastEndOutput.isSilent()).to.equal(true);
			expect(pastEndStops).to.equal(1);
			expect(pastEndActiveAfter).to.equal(0);
			expect(pastEndStateAfter).to.equal("stopped");
		});
	});
});
