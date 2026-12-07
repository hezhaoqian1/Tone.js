import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { BaseContext } from "../../core/context/BaseContext.js";
import { Context } from "../../core/context/Context.js";
import { Gain } from "../../core/context/Gain.js";
import { OfflineContext } from "../../core/context/OfflineContext.js";
import { Signal } from "../../signal/Signal.js";
import { Channel } from "./Channel.js";

describe("Channel", () => {
	BasicTests(Channel);

	context("Channel", () => {
		it("can pass volume and panning into the constructor", () => {
			const channel = new Channel(-10, -1);
			expect(channel.pan.value).to.be.closeTo(-1, 0.01);
			expect(channel.volume.value).to.be.closeTo(-10, 0.01);
			channel.dispose();
		});

		it("can pass in an object into the constructor", () => {
			const channel = new Channel({
				pan: 1,
				volume: 6,
				mute: false,
				solo: true,
			});
			expect(channel.pan.value).to.be.closeTo(1, 0.01);
			expect(channel.volume.value).to.be.closeTo(6, 0.01);
			expect(channel.mute).to.be.false;
			expect(channel.solo).to.be.true;
			channel.dispose();
		});

		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const channel = new Channel().toDestination();
				input.connect(channel);
			});
		});

		it("can mute the input", async () => {
			const buffer = await Offline(() => {
				const channel = new Channel(0).toDestination();
				new Signal(1).connect(channel);
				channel.mute = true;
			});
			expect(buffer.isSilent()).to.be.true;
		});

		it("reports itself as muted when either muted or another channel is soloed", () => {
			const channelA = new Channel();
			const channelB = new Channel();
			channelB.solo = true;
			expect(channelA.muted).to.be.true;
			expect(channelB.muted).to.be.false;
			channelB.mute = true;
			expect(channelA.muted).to.be.true;
			expect(channelB.muted).to.be.true;
			channelA.dispose();
			channelB.dispose();
		});

		describe("bus", () => {
			it("can connect two channels together by name", () => {
				return PassAudio((input) => {
					const sendChannel = new Channel();
					input.connect(sendChannel);
					sendChannel.send("test");
					const recvChannel = new Channel().toDestination();
					recvChannel.receive("test");
				});
			});

			it("can reuse the same bus name across sequential offline contexts", async () => {
				const busName = "cross-context-bus";
				await PassAudio((input) => {
					const sendChannel = new Channel();
					input.connect(sendChannel);
					sendChannel.send(busName);
					const recvChannel = new Channel().toDestination();
					recvChannel.receive(busName);
				});
				await PassAudio((input) => {
					const sendChannel = new Channel();
					input.connect(sendChannel);
					sendChannel.send(busName);
					const recvChannel = new Channel().toDestination();
					recvChannel.receive(busName);
				});
			});

			it("isolates buses with the same name across concurrent contexts", async () => {
				const busName = "concurrent-bus";
				const ctxA = new OfflineContext(1, 0.05, 8000);
				const ctxB = new OfflineContext(1, 0.05, 8000);
				try {
					const sigA = new Signal({ value: 1, context: ctxA });
					const sendA = new Channel({ context: ctxA });
					const recvA = new Channel({
						context: ctxA,
					}).toDestination();
					sigA.connect(sendA);
					sendA.send(busName);
					recvA.receive(busName);

					const sigB = new Signal({ value: 0.4, context: ctxB });
					const sendB = new Channel({ context: ctxB });
					const recvB = new Channel({
						context: ctxB,
					}).toDestination();
					sigB.connect(sendB);
					sendB.send(busName);
					recvB.receive(busName);

					const [bufA, bufB] = await Promise.all([
						ctxA.render(false),
						ctxB.render(false),
					]);
					try {
						expect(bufA.getChannelData(0)[100]).to.be.closeTo(
							0.5,
							0.01
						);
						expect(bufB.getChannelData(0)[100]).to.be.closeTo(
							0.2,
							0.01
						);
					} finally {
						bufA.dispose();
						bufB.dispose();
					}
					sigA.dispose();
					sendA.dispose();
					recvA.dispose();
					sigB.dispose();
					sendB.dispose();
					recvB.dispose();
				} finally {
					await ctxA.close();
					ctxA.dispose();
					await ctxB.close();
					ctxB.dispose();
				}
			});

			it("tears down send knobs and received bus connections cleanly on dispose", () => {
				const busName = "teardown-live-bus";
				const sendChannel = new Channel();
				const recvChannel = new Channel();
				const knobA = sendChannel.send(busName);
				const knobB = sendChannel.send(busName, -6);
				recvChannel.receive(busName);
				recvChannel.receive(busName);

				knobB.dispose();
				expect(knobA.disposed).to.be.false;
				expect(knobB.disposed).to.be.true;

				sendChannel.dispose();
				sendChannel.dispose();
				expect(knobA.disposed).to.be.true;

				recvChannel.dispose();
				recvChannel.dispose();
			});

			it("keeps sibling receivers connected when one receiver is disposed", () => {
				return PassAudio((input) => {
					const busName = "sibling-receiver-bus";
					const sendChannel = new Channel();
					input.connect(sendChannel);
					sendChannel.send(busName);
					const recvA = new Channel().toDestination();
					const recvB = new Channel().toDestination();
					recvA.receive(busName);
					recvA.receive(busName);
					recvB.receive(busName);
					recvA.dispose();
					recvA.dispose();
				});
			});

			it("throws and does not allocate Gains or leak Channel.buses when send() or receive() is called after dispose()", async () => {
				type ChannelBusEntry = {
					bus: Gain;
					refs: number;
				};
				type ChannelStaticInternals = {
					buses: WeakMap<BaseContext, Map<string, ChannelBusEntry>>;
				};
				type ChannelInternals = {
					_sendKnobs: Set<Gain<"decibels">>;
					_receivedBuses: Map<string, Gain>;
					_referencedBuses: Set<string>;
				};

				const buses = (Channel as unknown as ChannelStaticInternals)
					.buses;
				const ctx = new OfflineContext(1, 0.05, 8000);
				try {
					const disposedChannel = new Channel({ context: ctx });
					disposedChannel.dispose();
					const internals =
						disposedChannel as unknown as ChannelInternals;

					const createGainSpy = sinon.spy(ctx, "createGain");
					try {
						expect(() =>
							disposedChannel.send("post-dispose-send")
						).to.throw(Error, "Channel is disposed");
						expect(() =>
							disposedChannel.receive("post-dispose-receive")
						).to.throw(Error, "Channel is disposed");
						expect(createGainSpy.callCount).to.equal(0);
						expect(buses.has(ctx)).to.equal(false);
						expect(internals._sendKnobs.size).to.equal(0);
						expect(internals._receivedBuses.size).to.equal(0);
						expect(internals._referencedBuses.size).to.equal(0);
					} finally {
						createGainSpy.restore();
					}

					// Post-dispose send/receive on an existing live bus must not inflate refs or attach edges
					const liveSend = new Channel({ context: ctx });
					const liveRecv = new Channel({ context: ctx });
					try {
						liveSend.send("shared-live-bus");
						liveRecv.receive("shared-live-bus");
						const entry = buses.get(ctx)?.get("shared-live-bus");
						expect(entry !== undefined).to.equal(true);
						if (!entry) {
							return;
						}
						expect(entry.refs).to.equal(2);
						expect(entry.bus.disposed).to.equal(false);

						const postDisposeCreateGainSpy = sinon.spy(
							ctx,
							"createGain"
						);
						const busConnectSpy = sinon.spy(entry.bus, "connect");
						try {
							expect(() =>
								disposedChannel.send("shared-live-bus")
							).to.throw(Error, "Channel is disposed");
							expect(() =>
								disposedChannel.receive("shared-live-bus")
							).to.throw(Error, "Channel is disposed");
							expect(postDisposeCreateGainSpy.callCount).to.equal(
								0
							);
							expect(busConnectSpy.callCount).to.equal(0);
							expect(entry.refs).to.equal(2);
							expect(internals._sendKnobs.size).to.equal(0);
							expect(internals._receivedBuses.size).to.equal(0);
							expect(internals._referencedBuses.size).to.equal(0);
						} finally {
							busConnectSpy.restore();
							postDisposeCreateGainSpy.restore();
						}

						liveSend.dispose();
						expect(entry.refs).to.equal(1);
						expect(entry.bus.disposed).to.equal(false);

						liveRecv.dispose();
						expect(entry.bus.disposed).to.equal(true);
						expect(buses.has(ctx)).to.equal(false);
					} finally {
						if (!liveSend.disposed) {
							liveSend.dispose();
						}
						if (!liveRecv.disposed) {
							liveRecv.dispose();
						}
					}
				} finally {
					await ctx.close();
					ctx.dispose();
				}
			});

			it("prunes empty Channel.buses entries across repeated dispose cycles and invalid send volumes", async () => {
				type ChannelBusEntry = {
					bus: Gain;
					refs: number;
				};
				type ChannelStaticInternals = {
					buses: WeakMap<BaseContext, Map<string, ChannelBusEntry>>;
				};

				const buses = (Channel as unknown as ChannelStaticInternals)
					.buses;
				const ctx = new OfflineContext(1, 0.05, 8000);
				try {
					// Invalid volume on a live channel must not create or retain a bus entry
					const liveChannel = new Channel({ context: ctx });
					try {
						expect(() =>
							liveChannel.send("invalid-volume-bus", Number.NaN)
						).to.throw();
						expect(buses.has(ctx)).to.equal(false);
					} finally {
						liveChannel.dispose();
					}

					// Repeated create/send/receive/dispose cycles prune every bus and dispose its Gain
					for (let i = 0; i < 5; i++) {
						const uniqueBus = `aux-cycle-${i}`;
						const sender = new Channel({ context: ctx });
						const receiver = new Channel({ context: ctx });
						sender.send("mixer-reverb");
						sender.send(uniqueBus, -6);
						receiver.receive("mixer-reverb");
						receiver.receive(uniqueBus);

						const contextBuses = buses.get(ctx);
						expect(contextBuses?.size).to.equal(2);
						const reverbBus =
							contextBuses?.get("mixer-reverb")?.bus;
						const uniqueGain = contextBuses?.get(uniqueBus)?.bus;
						expect(reverbBus?.disposed).to.equal(false);
						expect(uniqueGain?.disposed).to.equal(false);

						sender.dispose();
						sender.dispose();
						receiver.dispose();
						receiver.dispose();

						expect(reverbBus?.disposed).to.equal(true);
						expect(uniqueGain?.disposed).to.equal(true);
						expect(buses.has(ctx)).to.equal(false);
					}

					// Reusing a previously pruned bus name routes audio cleanly and prunes again on dispose
					const signal = new Signal({ value: 1, context: ctx });
					const sender = new Channel({ context: ctx });
					const receiver = new Channel({
						context: ctx,
					}).toDestination();
					try {
						signal.connect(sender);
						sender.send("mixer-reverb");
						receiver.receive("mixer-reverb");
						const buffer = await ctx.render(false);
						try {
							expect(buffer.getChannelData(0)[100]).to.be.closeTo(
								0.5,
								0.01
							);
						} finally {
							buffer.dispose();
						}
					} finally {
						signal.dispose();
						sender.dispose();
						receiver.dispose();
					}
					expect(buses.has(ctx)).to.equal(false);
				} finally {
					await ctx.close();
					ctx.dispose();
				}
			});
		});

		it("unmutes sibling channels when a soloed channel is disposed", () => {
			const channelA = new Channel({ solo: true });
			const channelB = new Channel();
			expect(channelB.muted).to.be.true;
			channelA.dispose();
			channelA.dispose();
			expect(channelB.muted).to.be.false;
			channelB.dispose();
		});

		it("preserves channelCount and gain across set(get()) and cleans up Solo on constructor error", async () => {
			const channel = new Channel();
			expect(channel.channelCount).to.equal(1);
			expect(channel.get().channelCount).to.equal(1);
			channel.dispose();

			const hardLeftBuffer = await Offline(
				() => {
					const ch = new Channel({ pan: -1 }).toDestination();
					ch.set(ch.get());
					new Signal(1).connect(ch);
				},
				0.05,
				2
			);
			const [leftPanL, leftPanR] = hardLeftBuffer.toArray();
			const idx = Math.floor(0.025 * hardLeftBuffer.sampleRate);
			expect(leftPanL[idx]).to.be.closeTo(1, 0.01);
			expect(leftPanR[idx]).to.be.closeTo(0, 0.01);

			const centerBuffer = await Offline(
				() => {
					const ch = new Channel({ pan: 0 }).toDestination();
					ch.set(ch.get());
					new Signal(1).connect(ch);
				},
				0.05,
				2
			);
			const [centerL, centerR] = centerBuffer.toArray();
			const centerIdx = Math.floor(0.025 * centerBuffer.sampleRate);
			expect(centerL[centerIdx]).to.be.closeTo(Math.SQRT1_2, 0.01);
			expect(centerR[centerIdx]).to.be.closeTo(Math.SQRT1_2, 0.01);

			const sibling = new Channel();
			try {
				expect(() => new Channel({ solo: true, pan: 2 })).to.throw();
				expect(sibling.muted).to.be.false;
			} finally {
				sibling.dispose();
			}
		});

		it("applies mute and volume atomically in set() regardless of key order and preserves mute on sibling errors", async () => {
			const buffer = await Offline(() => {
				const ch = new Channel().toDestination();
				new Signal(1).connect(ch);
				ch.set({ mute: true, volume: -12, pan: -0.5 });
				expect(ch.mute).to.be.true;
				expect(ch.pan.value).to.be.closeTo(-0.5, 0.01);
			}, 0.05);
			expect(buffer.isSilent()).to.be.true;

			const ch = new Channel({ volume: -6 });
			ch.set({ mute: true, volume: -12, pan: 0.5, solo: true });
			expect(ch.mute).to.be.true;
			expect(ch.pan.value).to.be.closeTo(0.5, 0.01);
			expect(ch.solo).to.be.true;

			// Reverse key order keeps channel muted and updates saved unmuted volume
			ch.set({ volume: -18, mute: true });
			expect(ch.mute).to.be.true;

			// Invalid sibling property must not unmute or clobber saved _unmutedVolume
			expect(() => ch.set({ mute: false, volume: 0, pan: 2 })).to.throw(
				RangeError
			);
			expect(ch.mute).to.be.true;

			// set(get()) preserves mute and saved volume; unmuting restores -18 dB
			ch.set(ch.get());
			expect(ch.mute).to.be.true;
			ch.mute = false;
			expect(ch.volume.value).to.be.closeTo(-18, 0.01);

			// Atomic unmute with explicit target volume
			ch.mute = true;
			ch.set({ mute: false, volume: -9 });
			expect(ch.mute).to.be.false;
			expect(ch.volume.value).to.be.closeTo(-9, 0.01);
			ch.dispose();
		});

		it("does not mute pre-existing channels or leak listeners when a soloed Channel constructor throws", async () => {
			const buffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const chA = new Channel().toDestination();
				new Signal(1).connect(chA);
				expect(() => new Channel({ solo: true, pan: 2 })).to.throw(
					RangeError
				);
				expect(chA.muted).to.equal(false);
				expect(chA.solo).to.equal(false);
			}, 0.15);
			expect(buffer.value()).to.be.closeTo(Math.SQRT1_2, 0.01);

			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			let chA: Channel | undefined;
			let chB: Channel | undefined;
			try {
				chA = new Channel({ context: ctx });
				const listenersBefore =
					(
						ctx as unknown as {
							_events?: { statechange?: unknown[] };
						}
					)._events?.statechange?.length ?? 0;
				expect(
					() => new Channel({ context: ctx, solo: true, pan: 2 })
				).to.throw(RangeError);
				expect(chA.muted).to.equal(false);
				expect(chA.solo).to.equal(false);
				const listenersAfter =
					(
						ctx as unknown as {
							_events?: { statechange?: unknown[] };
						}
					)._events?.statechange?.length ?? 0;
				expect(listenersAfter).to.equal(listenersBefore);

				chB = new Channel({ context: ctx });
				expect(chB.muted).to.equal(false);
			} finally {
				chB?.dispose();
				chA?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});
	});
});
