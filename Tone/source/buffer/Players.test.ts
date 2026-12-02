import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { OutputAudio } from "../../../test/helper/OutputAudio.js";
import { Volume } from "../../component/channel/Volume.js";
import { ToneAudioBuffer } from "../../core/context/ToneAudioBuffer.js";
import { ToneAudioBuffers } from "../../core/context/ToneAudioBuffers.js";
import { getContext } from "../../core/Global.js";
import { Player } from "./Player.js";
import { Players } from "./Players.js";

describe("Players", () => {
	const buffer = new ToneAudioBuffer();

	beforeEach(() => {
		return buffer.load("./test/audio/sine.wav");
	});

	BasicTests(Players, { test: buffer });

	context("Constructor", () => {
		it("can be constructed with an object containing a ToneAudioBuffer", () => {
			const players = new Players({
				test: buffer,
			});
			expect(players.player("test").buffer.get()).to.equal(buffer.get());
			players.dispose();
		});

		it("can be constructed with an AudioBuffer", () => {
			const players = new Players({
				test: buffer.get() as AudioBuffer,
			});
			expect(players.player("test").buffer.get()).to.equal(buffer.get());
			players.dispose();
		});

		it("can be constructed with a url", (done) => {
			const players = new Players(
				{
					test0: "./test/audio/sine.wav",
					test1: "./test/audio/sine.wav",
				},
				() => {
					expect(players.player("test0")).to.be.instanceOf(Player);
					expect(players.player("test0").buffer.loaded).to.be.true;
					expect(players.player("test1")).to.be.instanceOf(Player);
					expect(players.player("test1").buffer.loaded).to.be.true;
					expect(players.loaded).to.be.true;
					players.dispose();
					done();
				}
			);
		});

		it("can pass in additional args in the second parameters", (done) => {
			const players = new Players(
				{
					test: "./test/audio/sine.wav",
				},
				{
					onload: () => {
						expect(players.player("test").buffer.loaded).to.be.true;
						expect(players.volume.value).to.be.closeTo(-12, 0.1);
						players.dispose();
						done();
					},
					volume: -12,
				}
			);
		});

		it("invokes onerror if no url", (done) => {
			const source = new Players({
				urls: {
					test: "./nosuchfile.wav",
				},
				onerror() {
					source.dispose();
					done();
				},
			});
		});

		it("can get and set fadeIn/Out", () => {
			const players = new Players(
				{
					test: "./test/audio/sine.wav",
				},
				{
					fadeIn: 0.1,
					fadeOut: 0.2,
				}
			);
			expect(players.fadeIn).to.equal(0.1);
			expect(players.fadeOut).to.equal(0.2);
			expect(players.player("test").fadeIn).to.equal(0.1);
			players.fadeIn = 0.2;
			players.fadeOut = 0.3;
			expect(players.fadeIn).to.equal(0.2);
			expect(players.fadeOut).to.equal(0.3);
			expect(players.player("test").fadeOut).to.equal(0.3);
			players.dispose();
		});
	});

	context("get/has/add buffers", () => {
		it("says it 'has' a sample", () => {
			const players = new Players({
				test: buffer,
			});
			expect(players.has("test")).to.be.true;
			expect(players.has("nope")).to.be.false;
			players.dispose();
		});

		it("can get a sample", () => {
			const players = new Players({
				test: buffer,
			});
			expect(players.player("test")).to.be.instanceOf(Player);
			players.dispose();
		});

		it("throws an error if it tries to get a sample which is not there", () => {
			const players = new Players({
				test: buffer,
			});
			expect(() => {
				players.player("nope");
			}).to.throw(Error);
			players.dispose();
		});

		it("can add a player with a buffer", () => {
			const players = new Players();
			expect(players.has("test")).to.be.false;
			players.add("test", buffer);
			expect(players.has("test")).to.be.true;
			players.dispose();
		});

		it("can add a player with a url", (done) => {
			const players = new Players();
			expect(players.has("test")).to.be.false;
			players.add("test", "./test/audio/sine.wav", () => {
				expect(players.has("test")).to.be.true;
				players.dispose();
				done();
			});
		});

		it("can add a player with an unloaded ToneAudioBuffer", (done) => {
			const players = new Players();
			const output = new ToneAudioBuffer("./test/audio/sine.wav");
			players.add("test", output, () => {
				expect(players.has("test")).to.be.true;
				expect(players.player("test").loaded).to.be.true;
				players.dispose();
				done();
			});
		});
	});

	context("start/stop players", () => {
		it("makes a sound", () => {
			return OutputAudio(() => {
				const players = new Players({
					test: buffer,
				}).toDestination();
				players.player("test").start(0);
			});
		});
		it("can be muted", async () => {
			const output = await Offline(() => {
				const players = new Players({
					test: buffer,
				}).toDestination();
				players.player("test").start(0);
				players.mute = true;
				expect(players.mute).to.be.true;
			}, 0.3);
			expect(output.isSilent()).to.be.true;
		});

		it("outputs silence before lookAhead when constructed muted and preserves unmuted volume", async () => {
			let unmutedVolume = -Infinity;
			const output = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const players = new Players(
					{
						test: buffer,
					},
					{
						mute: true,
						volume: -6,
					}
				).toDestination();
				expect(
					players.volume.getValueAtTime(players.immediate())
				).to.equal(-Infinity);
				expect(players.mute).to.equal(true);
				players.player("test").start(players.immediate());

				const restorePlayers = new Players(
					{
						test: buffer,
					},
					{
						mute: true,
						volume: -6,
					}
				);
				restorePlayers.mute = false;
				unmutedVolume = restorePlayers.volume.value;
				restorePlayers.dispose();
			}, 0.2);
			expect(output.isSilent()).to.equal(true);
			expect(unmutedVolume).to.be.closeTo(-6, 0.1);
		});

		it("be scheduled to start in the future", async () => {
			const output = await Offline(() => {
				const players = new Players({
					test: buffer,
				}).toDestination();
				players.player("test").start(0.1);
			}, 0.3);
			output.forEach((sample, time) => {
				if (sample > 0) {
					expect(time).to.be.at.least(0.099);
				}
			});
		});

		it("be scheduled to stop in the future", async () => {
			const output = await Offline(() => {
				const players = new Players({
					test: buffer,
				}).toDestination();
				players.player("test").start(0).stop(0.2);
			}, 0.3);
			output.forEach((sample, time) => {
				if (time > 0.2) {
					expect(sample).to.equal(0);
				}
			});
		});

		it("if any of the players are playing, reports state as 'started'", async () => {
			await Offline(() => {
				const players = new Players({
					test0: buffer,
					test1: buffer,
				}).toDestination();
				players.player("test0").start(0).stop(0.05);
				players.player("test1").start(0).stop(0.1);
				return (time) => {
					if (time <= 0.1) {
						expect(players.state).to.equal("started");
					} else {
						expect(players.state).to.equal("stopped");
					}
				};
			}, 0.2);
		});

		it("can start multiple samples", async () => {
			await OutputAudio(() => {
				const players = new Players({
					test0: buffer,
					test1: buffer,
				}).toDestination();
				players.player("test0").start(0).stop(0.01);
				players.player("test1").start(0);
			});
		});

		it("can stop all of the samples in the future", async () => {
			const output = await Offline(() => {
				const players = new Players({
					test0: buffer,
					test1: buffer,
				}).toDestination();
				players.player("test0").start(0);
				players.player("test1").start(0);
				players.stopAll(0.2);
			}, 0.3);
			output.forEach((sample, time) => {
				if (time > 0.2) {
					expect(sample).to.equal(0);
				}
			});
		});

		it("fades in and out correctly", async () => {
			const output = await Offline(() => {
				const onesArray = new Float32Array(
					getContext().sampleRate * 0.5
				);
				onesArray.forEach((sample, index) => {
					onesArray[index] = 1;
				});
				const onesBuffer = ToneAudioBuffer.fromArray(onesArray);
				const players = new Players(
					{
						test: onesBuffer,
					},
					{
						fadeIn: 0.1,
						fadeOut: 0.1,
					}
				).toDestination();
				players.player("test").start(0);
			}, 0.6);
			output.forEach((sample, time) => {
				if (time < 0.1) {
					expect(sample).to.be.within(0, 1);
				} else if (time < 0.4) {
					expect(sample).to.equal(1);
				} else if (time < 0.5) {
					expect(sample).to.be.within(0, 1);
				} else {
					expect(sample).to.equal(0);
				}
			});
		});

		it("applies mute and volume atomically in set() regardless of key order and preserves mute on sibling errors", async () => {
			const silentBuffer = await Offline(() => {
				const players = new Players({ test: buffer }).toDestination();
				players.set({ mute: true, volume: -12, fadeIn: 0.05 });
				expect(players.mute).to.be.true;
				expect(players.fadeIn).to.equal(0.05);
				players.player("test").start(0);
			}, 0.1);
			expect(silentBuffer.isSilent()).to.be.true;

			const players = new Players({ test: buffer }, { volume: -6 });
			players.set({ mute: true, volume: -12 });
			expect(players.mute).to.be.true;
			players.set({ volume: -18, mute: true });
			expect(players.mute).to.be.true;
			expect(() =>
				players.set({
					mute: false,
					volume: 0,
					channelCount: 0,
				} as unknown as Parameters<Players["set"]>[0])
			).to.throw(Error);
			expect(players.mute).to.be.true;
			players.set(players.get());
			expect(players.mute).to.be.true;
			players.mute = false;
			expect(players.volume.value).to.be.closeTo(-18, 0.01);
			players.mute = true;
			players.set({ mute: false, volume: -9 });
			expect(players.mute).to.be.false;
			expect(players.volume.value).to.be.closeTo(-9, 0.01);
			players.dispose();
		});

		it("disposes internal Volume when constructor fails while initializing buffers", () => {
			const volumeDisposeSpy = sinon.spy(Volume.prototype, "dispose");
			const addStub = sinon
				.stub(ToneAudioBuffers.prototype, "add")
				.throws(new Error("buffers init failed"));
			try {
				expect(() => new Players({ test: buffer })).to.throw(
					"buffers init failed"
				);
				expect(volumeDisposeSpy.callCount).to.equal(1);
			} finally {
				addStub.restore();
				volumeDisposeSpy.restore();
			}
		});

		it("clears disposed Player references from _players on dispose()", () => {
			const players = new Players({
				a: buffer,
			});
			const player = players.player("a");
			const internalPlayers = (
				players as unknown as {
					_players: Map<string, Player>;
				}
			)._players;
			expect(internalPlayers.size).to.equal(1);

			players.dispose();
			expect(player.disposed).to.equal(true);
			expect(internalPlayers.size).to.equal(0);

			// double dispose stays clean
			players.dispose();
			expect(internalPlayers.size).to.equal(0);
		});
	});
});
