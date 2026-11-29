import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { atTime, Offline, whenBetween } from "../../../test/helper/Offline.js";
import { SourceTests } from "../../../test/helper/SourceTests.js";
import { ToneAudioBuffer } from "../../core/context/ToneAudioBuffer.js";
import { GrainPlayer } from "./GrainPlayer.js";

describe("GrainPlayer", () => {
	const buffer = new ToneAudioBuffer();

	beforeEach(() => {
		return buffer.load("./test/audio/sine.wav");
	});

	// run the common tests
	BasicTests(GrainPlayer, buffer);
	SourceTests(GrainPlayer, buffer);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const player = new GrainPlayer(buffer).toDestination();
				player.start(0.1).stop(0.2);
				(player.detune = -100), (player.playbackRate = 2);
			},
			"grainPlayer.wav",
			0.16
		);
	});

	it("matches another file", () => {
		return CompareToFile(
			() => {
				const player = new GrainPlayer(buffer).toDestination();
				player.start(0.1, 0.2);
				player.loop = true;
				player.overlap = 0.005;
				player.grainSize = 0.05;
				(player.detune = 1200), (player.playbackRate = 0.5);
			},
			"grainPlayer2.wav",
			0.2
		);
	});

	context("Constructor", () => {
		it("can be constructed with a Tone.Buffer", (done) => {
			const player = new GrainPlayer(buffer);
			expect(player.buffer.get()).to.equal(buffer.get());
			player.dispose();
			done();
		});

		it("can be constructed with an AudioBuffer", (done) => {
			const player = new GrainPlayer(buffer.get());
			expect(player.buffer.get()).to.equal(buffer.get());
			player.dispose();
			done();
		});

		it("makes a sound", async () => {
			const output = await Offline(() => {
				const player = new GrainPlayer(buffer).toDestination();
				player.start();
			});
			expect(output.isSilent()).to.be.false;
		});
	});

	context("Loading", () => {
		it("loads a url which was passed in", (done) => {
			const player = new GrainPlayer("./test/audio/sine.wav", () => {
				expect(player.loaded).to.be.true;
				player.dispose();
				done();
			});
		});

		it("can be created with an options object", (done) => {
			const player = new GrainPlayer({
				url: "./test/audio/sine.wav",
				loop: true,
				onload: function () {
					expect(player.loop).to.be.true;
					player.dispose();
					done();
				},
			});
		});

		it("invokes onerror if no url", (done) => {
			const source = new GrainPlayer({
				url: "./nosuchfile.wav",
				onerror() {
					source.dispose();
					done();
				},
			});
		});
	});

	context("Looping", () => {
		beforeEach(() => {
			buffer.load("./test/audio/short_sine.wav");
		});

		it("can be set to loop", () => {
			const player = new GrainPlayer();
			player.loop = true;
			expect(player.loop).to.be.true;
			player.dispose();
		});
	});

	context("start/stop", () => {
		beforeEach(() => {
			buffer.load("./test/audio/short_sine.wav");
		});

		it("can be play for a specific duration", async () => {
			const output = await Offline(() => {
				const player = new GrainPlayer(buffer);
				player.toDestination();
				player.start(0).stop(0.1);
				return function (time) {
					whenBetween(time, 0.1, Infinity, () => {
						expect(player.state).to.equal("stopped");
					});
					whenBetween(time, 0, 0.1, () => {
						expect(player.state).to.equal("started");
					});
				};
			}, 0.3);
			expect(output.getTimeOfLastSound()).to.be.closeTo(0.1, 0.02);
		});

		it("can be play for a specific duration passed in the 'start' method", async () => {
			const output = await Offline(() => {
				const player = new GrainPlayer(buffer);
				player.toDestination();
				player.start(0, 0, 0.1);
				return function (time) {
					whenBetween(time, 0.1, Infinity, () => {
						expect(player.state).to.equal("stopped");
					});
					whenBetween(time, 0, 0.1, () => {
						expect(player.state).to.equal("started");
					});
				};
			}, 0.3);
			expect(output.getTimeOfLastSound()).to.be.closeTo(0.1, 0.02);
		});

		it("invokes the onstop method on restart", async () => {
			let wasInvoked = 0;
			await Offline(() => {
				const player = new GrainPlayer(buffer);
				player.start(0).restart(0.1).stop(0.2);
				player.onstop = () => {
					wasInvoked++;
				};
			}, 0.3);
			expect(wasInvoked).to.equal(2);
		});

		it("can play to the end of the file", async () => {
			const bufferDuration = buffer.duration;
			const output = await Offline(() => {
				const player = new GrainPlayer(buffer).toDestination();
				player.grainSize = 0.1;
				player.start(0);
			}, bufferDuration * 1.2);
			expect(output.getTimeOfLastSound()).to.be.closeTo(
				bufferDuration,
				0.1
			);
		});

		it("plays for the right time when playbackRate = 2", async () => {
			const bufferDuration = buffer.duration;
			const output = await Offline(() => {
				const player = new GrainPlayer(buffer).toDestination();
				player.playbackRate = 2;
				player.start(0);
			}, bufferDuration);
			expect(output.getTimeOfLastSound()).to.be.closeTo(
				bufferDuration * 0.5,
				0.1
			);
		});

		it("does not scale start offset by playbackRate", async () => {
			const sineOutput = await Offline((context) => {
				const sampleRate = context.sampleRate;
				const sineData = new Float32Array(sampleRate);
				for (let i = 0; i < sineData.length; i++) {
					sineData[i] =
						Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
				}
				const player = new GrainPlayer({
					url: ToneAudioBuffer.fromArray(sineData),
					playbackRate: 2,
					grainSize: 0.2,
					overlap: 0.02,
				}).toDestination();
				player.start(0, 0.6);
			}, 0.3);
			let sumSq = 0;
			let count = 0;
			sineOutput.forEachBetween(
				(sample) => {
					sumSq += sample * sample;
					count++;
				},
				0.01,
				0.18
			);
			const rms = Math.sqrt(sumSq / count);
			expect(rms).to.be.greaterThan(0.05);

			for (const playbackRate of [2, 0.5]) {
				const rampOutput = await Offline((context) => {
					const sampleRate = context.sampleRate;
					const rampData = new Float32Array(sampleRate);
					for (let i = 0; i < rampData.length; i++) {
						rampData[i] = i / sampleRate;
					}
					const player = new GrainPlayer({
						url: ToneAudioBuffer.fromArray(rampData),
						playbackRate,
						grainSize: 0.1,
						overlap: 0,
					}).toDestination();
					player.start(0, 0.3);
				}, 0.1);
				expect(
					rampOutput.getValueAtTime(0.005) as number
				).to.be.closeTo(0.3, 0.02);
			}
		});

		it("clears _activeSources on dispose", async () => {
			let activeBeforeDispose = 0;
			let activeAfterDispose = -1;
			await Offline((context) => {
				const sampleRate = context.sampleRate;
				const sineData = new Float32Array(sampleRate);
				for (let i = 0; i < sineData.length; i++) {
					sineData[i] =
						Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
				}
				const gp = new GrainPlayer({
					url: ToneAudioBuffer.fromArray(sineData),
					grainSize: 0.2,
					overlap: 0.05,
				}).toDestination();
				gp.start(0);
				return atTime(0.05, () => {
					const internal = gp as unknown as {
						_activeSources: unknown[];
					};
					activeBeforeDispose = internal._activeSources.length;
					gp.dispose();
					activeAfterDispose = internal._activeSources.length;
				});
			}, 0.2);
			expect(activeBeforeDispose).to.be.greaterThan(0);
			expect(activeAfterDispose).to.equal(0);
		});

		it("preserves buffer position when grainSize expands mid-playback", async () => {
			const output = await Offline((context) => {
				const sampleRate = context.sampleRate;
				const rampData = new Float32Array(sampleRate);
				for (let i = 0; i < rampData.length; i++) {
					rampData[i] = i / sampleRate;
				}
				const player = new GrainPlayer({
					url: ToneAudioBuffer.fromArray(rampData),
					grainSize: 0.1,
					overlap: 0.02,
				}).toDestination();
				player.start(0, 0.2);
				return atTime(0.25, () => {
					player.grainSize = 0.4;
				});
			}, 0.7);
			expect(output.getValueAtTime(0.55) as number).to.be.closeTo(
				0.75,
				0.04
			);
		});

		it("preserves buffer position without backward jump or double overlap when grainSize shrinks mid-playback", async () => {
			const output = await Offline((context) => {
				const sampleRate = context.sampleRate;
				const rampData = new Float32Array(sampleRate);
				for (let i = 0; i < rampData.length; i++) {
					rampData[i] = i / sampleRate;
				}
				const player = new GrainPlayer({
					url: ToneAudioBuffer.fromArray(rampData),
					grainSize: 0.2,
					overlap: 0.02,
				}).toDestination();
				player.start(0, 0.4);
				return atTime(0.25, () => {
					player.grainSize = 0.1;
				});
			}, 0.6);
			expect(output.getValueAtTime(0.45) as number).to.be.closeTo(
				0.85,
				0.04
			);
			expect(output.max()).to.be.at.most(1.02);
		});

		it("preserves start offset when grainSize changes before scheduled start time", async () => {
			const output = await Offline((context) => {
				const sampleRate = context.sampleRate;
				const rampData = new Float32Array(sampleRate);
				for (let i = 0; i < rampData.length; i++) {
					rampData[i] = i / sampleRate;
				}
				const player = new GrainPlayer({
					url: ToneAudioBuffer.fromArray(rampData),
					grainSize: 0.2,
					overlap: 0,
				}).toDestination();
				player.start(0.1, 0.4);
				player.grainSize = 0.05;
			}, 0.2);
			expect(output.getValueAtTime(0.11) as number).to.be.closeTo(
				0.41,
				0.03
			);
		});
	});

	context("Get/Set", () => {
		it("can be set with an options object", () => {
			const player = new GrainPlayer();
			expect(player.loop).to.be.false;
			player.set({
				loop: true,
				loopStart: 0.4,
			});
			expect(player.loop).to.be.true;
			expect(player.loopStart).to.equal(0.4);
			player.dispose();
		});

		it("can get an options object", () => {
			const player = new GrainPlayer({
				url: "./test/audio/sine.wav",
				loopStart: 0.2,
				loopEnd: 0.3,
				loop: true,
				reverse: true,
			});
			expect(player.get().loopStart).to.equal(0.2);
			expect(player.get().loopEnd).to.equal(0.3);
			expect(player.get().loop).to.be.true;
			expect(player.get().reverse).to.be.true;
			player.dispose();
		});

		it("can get/set the playbackRate", () => {
			const player = new GrainPlayer();
			player.playbackRate = 0.5;
			expect(player.playbackRate).to.equal(0.5);
			player.dispose();
		});
	});
});
