import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { InstrumentTest } from "../../test/helper/InstrumentTests.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { ToneAudioBuffer } from "../core/context/ToneAudioBuffer.js";
import { getContext } from "../core/Global.js";
import { ToneBufferSource } from "../source/buffer/ToneBufferSource.js";
import { Sampler } from "./Sampler.js";

describe("Sampler", () => {
	const A4_buffer = new ToneAudioBuffer();

	beforeEach(() => {
		return A4_buffer.load("./test/audio/sine.wav");
	});

	BasicTests(Sampler);

	InstrumentTest(
		Sampler,
		"A4",
		{
			69: A4_buffer,
		},
		1
	);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const sampler = new Sampler(
					{
						69: A4_buffer,
					},
					{
						release: 0.4,
					}
				).toDestination();
				sampler.triggerAttackRelease("C4", 0.1, 0, 0.2);
				sampler.triggerAttackRelease("E4", 0.1, 0.2, 0.4);
				sampler.triggerAttackRelease("G4", 0.1, 0.4, 0.6);
				sampler.triggerAttackRelease("B4", 0.1, 0.6, 0.8);
				sampler.triggerAttackRelease("C4", 0.1, 0.8);
			},
			"sampler.wav",
			0.01
		);
	});

	context("Constructor", () => {
		it("can be constructed with an options object", () => {
			const sampler = new Sampler(
				{
					69: A4_buffer,
				},
				{
					attack: 0.2,
					release: 0.3,
                    loop: true
				}
			);
			expect(sampler.attack).to.equal(0.2);
			expect(sampler.release).to.equal(0.3);
			sampler.dispose();
		});

		it("can be constructed with an options object with urls object", () => {
			const sampler = new Sampler({
				attack: 0.4,
				release: 0.5,
				urls: {
					69: A4_buffer,
				},
			});
			expect(sampler.attack).to.equal(0.4);
			expect(sampler.release).to.equal(0.5);
			sampler.dispose();
		});

		it("urls can be described as either midi or notes", async () => {
			const buffer = await Offline(() => {
				const sampler = new Sampler({
					A4: A4_buffer,
				}).toDestination();
				sampler.triggerAttack("A4");
			});
			expect(buffer.isSilent()).to.be.false;
		});

		it("get() reports back the urls, baseUrl, onload and onerror it was constructed with", () => {
			const onload = () => {};
			const onerror = () => {};
			const sampler = new Sampler({
				urls: {
					69: A4_buffer,
				},
				baseUrl: "./test/audio/",
				onload,
				onerror,
			});
			const options = sampler.get();
			expect(options.urls).to.deep.equal({
				69: A4_buffer,
			});
			expect(options.baseUrl).to.equal("./test/audio/");
			expect(options.onload).to.equal(onload);
			expect(options.onerror).to.equal(onerror);
			sampler.dispose();
		});

		it("throws an error if there are no available notes to play", () => {
			expect(() => {
				const sampler = new Sampler();
				sampler.triggerAttack("C4");
			}).throws(Error);
		});

		it("throws an error if the url key is not midi or pitch notation", () => {
			expect(() => {
				const sampler = new Sampler({
					urls: {
						note: A4_buffer,
					},
				});
			}).throws(Error);
		});

		it("invokes onerror if the ", async () => {
			const sampler = new Sampler({
				urls: {
					40: "./nosuchfile.wav",
				},
				onerror(e) {
					expect(e).to.be.instanceOf(Error);
					sampler.dispose();
				},
			});
			await Offline(() => {});
		});

		it("can get and set envelope attributes", () => {
			const sampler = new Sampler();
			sampler.attack = 0.1;
			sampler.release = 0.1;
			expect(sampler.attack).to.equal(0.1);
			expect(sampler.release).to.equal(0.1);
			sampler.dispose();
		});

		it("invokes the callback when loaded", (done) => {
			const sampler = new Sampler(
				{
					A4: "./test/audio/sine.wav",
				},
				() => {
					expect(sampler.loaded).to.be.true;
					done();
				}
			);
		});

		it("invokes onload when triggerAttack runs before the buffer loads", async () => {
			let loaded = false;
			const sampler = new Sampler({
				onload(): void {
					loaded = true;
				},
				urls: {
					A4: "./test/audio/sine.wav",
				},
			});
			expect(() => {
				sampler.triggerAttack("A4");
			}).throws(Error, /not loaded/);
			await ToneAudioBuffer.loaded();
			expect(loaded).to.be.true;
			expect(sampler.loaded).to.be.true;
			sampler.dispose();
		});

		it("can pass in a callback and baseUrl", (done) => {
			const sampler = new Sampler(
				{
					A4: A4_buffer,
				},
				() => {
					expect(sampler.loaded).to.be.true;
					done();
				},
				"./baseUrl"
			);
		});

		it("can dispose while playing sounds", () => {
			return Offline(() => {
				const sampler = new Sampler(
					{
						A4: A4_buffer,
					},
					{
						release: 0,
					}
				).toDestination();
				sampler.triggerAttack("A4", 0);
				sampler.triggerRelease("A4", 0.2);
				sampler.dispose();
			}, 0.3);
		});
	});

	context("Makes sound", () => {
		it("repitches the note", async () => {
			const buffer = await Offline(() => {
				const sampler = new Sampler({
					A4: A4_buffer,
				}).toDestination();
				sampler.triggerAttack("G4");
			});
			expect(buffer.isSilent()).to.be.false;
		});

		it("is silent after the release", async () => {
			const buffer = await Offline(() => {
				const sampler = new Sampler(
					{
						A4: A4_buffer,
					},
					{
						release: 0,
					}
				).toDestination();
				sampler.triggerAttack("A4", 0);
				sampler.triggerRelease("A4", 0.2);
			}, 0.3);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.2, 0.01);
		});

		it("can triggerRelease after the buffer has already stopped", async () => {
			const buffer = await Offline(() => {
				const sampler = new Sampler(
					{
						A4: A4_buffer,
					},
					{
						release: 0,
					}
				).toDestination();
				sampler.triggerAttack("A4", 0);
				return atTime(A4_buffer.duration + 0.01, () => {
					sampler.triggerRelease("A4");
				});
			}, A4_buffer.duration + 0.1);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(
				A4_buffer.duration,
				0.01
			);
		});

		it("can release multiple notes", async () => {
			const buffer = await Offline(() => {
				const sampler = new Sampler(
					{
						A4: A4_buffer,
					},
					{
						release: 0,
					}
				).toDestination();
				sampler.triggerAttack("A4", 0);
				sampler.triggerAttack("C4", 0);
				sampler.triggerAttack("A4", 0.1);
				sampler.triggerAttack("G4", 0.1);
				sampler.releaseAll(0.2);
			}, 0.3);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.2, 0.01);
		});

		it("can trigger the attack and release", async () => {
			const buffer = await Offline(() => {
				const sampler = new Sampler(
					{
						A4: A4_buffer,
					},
					{
						release: 0,
					}
				).toDestination();
				sampler.triggerAttackRelease("A4", 0.2, 0.1);
			}, 0.4);
			expect(buffer.getTimeOfFirstSound()).to.be.closeTo(0.1, 0.01);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.3, 0.01);
		});

		it("can trigger polyphonic attack release", async () => {
			const buffer = await Offline(() => {
				const sampler = new Sampler(
					{
						A4: A4_buffer,
					},
					{
						release: 0,
					}
				).toDestination();
				sampler.triggerAttackRelease(["A4", "C4"], [0.2, 0.3], 0.1);
			}, 0.5);
			expect(buffer.getTimeOfFirstSound()).to.be.closeTo(0.1, 0.01);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.4, 0.01);
		});

		it("releaseAll stops triggerAttackRelease and future sources earlier without extending earlier stops or breaking fadeOut", async () => {
			const createDcBuffer = (
				duration: number,
				value = 0.5
			): ToneAudioBuffer => {
				const sr = getContext().sampleRate;
				return ToneAudioBuffer.fromArray(
					new Float32Array(Math.round(duration * sr)).fill(value)
				);
			};

			// Stops triggerAttackRelease earlier (non-looping, release: 0)
			const earlierBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.8) },
					release: 0,
				}).toDestination();
				sampler.triggerAttackRelease("A4", 0.6, 0);
				sampler.releaseAll(0.15);
			}, 0.7);
			expect(earlierBuf.getValueAtTime(0.05)).to.be.closeTo(0.5, 1e-4);
			expect(earlierBuf.getValueAtTime(0.25)).to.equal(0);
			expect(earlierBuf.getTimeOfLastSound()).to.be.closeTo(0.15, 0.01);

			// Stops looping triggerAttackRelease earlier
			const loopBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.2) },
					loop: true,
					release: 0,
				}).toDestination();
				sampler.triggerAttackRelease("A4", 0.8, 0);
				sampler.releaseAll(0.35);
			}, 0.6);
			expect(loopBuf.getValueAtTime(0.25)).to.be.closeTo(0.5, 1e-4);
			expect(loopBuf.getValueAtTime(0.45)).to.equal(0);

			// Preserves fadeOut release envelope when pulling triggerAttackRelease earlier
			const fadeBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.8) },
					release: 0.15,
					curve: "linear",
				}).toDestination();
				sampler.triggerAttackRelease("A4", 0.6, 0);
				sampler.releaseAll(0.1);
			}, 0.5);
			expect(fadeBuf.getValueAtTime(0.05)).to.be.closeTo(0.5, 1e-4);
			expect(fadeBuf.getValueAtTime(0.175)).to.be.closeTo(0.25, 0.01);
			expect(fadeBuf.getValueAtTime(0.32)).to.equal(0);

			// Does not extend an already-earlier scheduled stop or restart an ongoing fade-out
			const baselineTailBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.8) },
					release: 0.2,
					curve: "linear",
				}).toDestination();
				sampler.triggerAttackRelease("A4", 0.2, 0.1);
			}, 0.65);

			try {
				let stopSpy!: sinon.SinonSpy;
				const nonExtendingBuf = await Offline(() => {
					const sampler = new Sampler({
						urls: { A4: createDcBuffer(0.8) },
						release: 0.2,
						curve: "linear",
					}).toDestination();
					sampler.triggerAttackRelease("A4", 0.2, 0.1);
					stopSpy = sinon.spy(ToneBufferSource.prototype, "stop");
					// Equal within IEEE-754 (0.1 + 0.2 vs 0.3) and strictly later must not re-stop
					sampler.releaseAll(0.3);
					sampler.releaseAll(0.55);
					return atTime(0.38, () => {
						sampler.releaseAll();
					});
				}, 0.65);
				expect(stopSpy.callCount).to.equal(0);
				expect(nonExtendingBuf.getValueAtTime(0.4)).to.equal(
					baselineTailBuf.getValueAtTime(0.4)
				);
				expect(nonExtendingBuf.getValueAtTime(0.4)).to.be.closeTo(
					0.25,
					0.01
				);
				expect(nonExtendingBuf.getValueAtTime(0.55)).to.equal(0);
			} finally {
				sinon.restore();
			}

			// Cancels future-scheduled triggerAttackRelease cleanly and keeps later-then-earlier releaseAll
			const futureBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.6) },
					release: 0.1,
				}).toDestination();
				sampler.triggerAttackRelease("A4", 0.3, 0.25);
				sampler.releaseAll(0.1);
			}, 0.7);
			expect(futureBuf.isSilent()).to.be.true;

			const repeatedBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.8) },
					release: 0,
				}).toDestination();
				sampler.triggerAttack("A4", 0);
				sampler.releaseAll(0.4);
				sampler.releaseAll(0.55);
				sampler.releaseAll(0.12);
			}, 0.65);
			expect(repeatedBuf.getTimeOfLastSound()).to.be.closeTo(0.12, 0.01);

			// Safe no-op after dispose
			const disposedSampler = new Sampler({ urls: { A4: A4_buffer } });
			disposedSampler.dispose();
			expect(disposedSampler.releaseAll(0.1) === disposedSampler).to.be
				.true;
		});

		it("releaseAll handles re-entrant onended, re-entrant releaseAll, and re-entrant dispose safely", async () => {
			const createDcBuffer = (
				duration: number,
				value = 0.25
			): ToneAudioBuffer => {
				const sr = getContext().sampleRate;
				return ToneAudioBuffer.fromArray(
					new Float32Array(Math.round(duration * sr)).fill(value)
				);
			};

			try {
				let releaseStopCalls = 0;
				const reentrantBuf = await Offline(() => {
					const sampler = new Sampler({
						urls: { A4: createDcBuffer(0.8) },
						release: 0,
					}).toDestination();
					sampler.triggerAttackRelease(["A4", "C4"], 0.6, 0);
					const origStop = ToneBufferSource.prototype.stop;
					let reentered = false;
					sinon
						.stub(ToneBufferSource.prototype, "stop")
						.callsFake(function (this: ToneBufferSource, stopTime) {
							if (stopTime === 0.15) {
								releaseStopCalls++;
							}
							const result = origStop.call(this, stopTime);
							if (stopTime === 0.15 && !reentered) {
								reentered = true;
								this.onended(this);
								sampler.releaseAll(0.15);
								sampler.triggerAttack("E4", 0.3);
							}
							return result;
						});
					sampler.releaseAll(0.15);
					sinon.restore();
					sampler.triggerRelease("E4", 0.45);
				}, 0.6);
				expect(releaseStopCalls).to.equal(2);
				expect(reentrantBuf.getValueAtTime(0.05)).to.be.closeTo(
					0.5,
					1e-3
				);
				expect(reentrantBuf.getValueAtTime(0.22)).to.equal(0);
				expect(reentrantBuf.getValueAtTime(0.35)).to.be.closeTo(
					0.25,
					1e-3
				);
				expect(reentrantBuf.getValueAtTime(0.52)).to.equal(0);

				let disposeStopCalls = 0;
				let disposedSampler!: Sampler;
				await Offline(() => {
					disposedSampler = new Sampler({
						urls: { A4: createDcBuffer(0.8) },
						release: 0,
					}).toDestination();
					disposedSampler.triggerAttackRelease(["A4", "C4"], 0.6, 0);
					const origStop = ToneBufferSource.prototype.stop;
					sinon
						.stub(ToneBufferSource.prototype, "stop")
						.callsFake(function (this: ToneBufferSource, stopTime) {
							if (stopTime === 0.15) {
								disposeStopCalls++;
							}
							const result = origStop.call(this, stopTime);
							if (stopTime === 0.15) {
								disposedSampler.dispose();
							}
							return result;
						});
					disposedSampler.releaseAll(0.15);
					sinon.restore();
				}, 0.3);
				expect(disposedSampler.disposed).to.be.true;
				expect(disposeStopCalls).to.equal(1);
			} finally {
				sinon.restore();
			}
		});

		it("does not construct ToneBufferSource, chain buffer.onload, or leak active sources when triggerAttack throws", async () => {
			try {
				const unloaded = new ToneAudioBuffer();
				const sampler = new Sampler({
					urls: { A4: unloaded },
				});
				const internalBuffer = (
					sampler as unknown as {
						_buffers: { get(note: number): ToneAudioBuffer };
					}
				)._buffers.get(69);
				const prevExternalOnload = unloaded.onload;
				const prevInternalOnload = internalBuffer.onload;
				const createSourceSpy = sinon.spy(
					sampler.context,
					"createBufferSource"
				);
				const connectSpy = sinon.spy(
					ToneBufferSource.prototype,
					"connect"
				);

				expect(() => sampler.triggerAttack("A4")).to.throw(
					Error,
					/not loaded/
				);
				expect(() =>
					sampler.triggerAttackRelease("A4", 0.2, 0)
				).to.throw(Error, /not loaded/);
				expect(createSourceSpy.callCount).to.equal(0);
				expect(connectSpy.callCount).to.equal(0);
				expect(unloaded.onload === prevExternalOnload).to.be.true;
				expect(internalBuffer.onload === prevInternalOnload).to.be.true;
				expect(
					(
						sampler as unknown as {
							_activeSources: Map<number, unknown[]>;
						}
					)._activeSources.size
				).to.equal(0);
				expect(
					(
						sampler as unknown as {
							_liveSources: Set<unknown>;
						}
					)._liveSources.size
				).to.equal(0);
				sampler.dispose();
				sinon.restore();

				// Atomic pre-validation on mixed loaded + unloaded chord
				let chordCreateCalls = 0;
				const chordBuf = await Offline((offline) => {
					const sr = offline.sampleRate;
					const loadedBuf = ToneAudioBuffer.fromArray(
						new Float32Array(Math.round(0.4 * sr)).fill(0.5)
					);
					const chordSampler = new Sampler({
						urls: { A4: loadedBuf, C2: new ToneAudioBuffer() },
						release: 0,
					}).toDestination();
					const offlineCreateSpy = sinon.spy(
						offline,
						"createBufferSource"
					);
					expect(() =>
						chordSampler.triggerAttack(["A4", "C2"], 0)
					).to.throw(Error, /not loaded/);
					expect(() =>
						chordSampler.triggerAttackRelease(["A4", "C2"], 0.2, 0)
					).to.throw(Error, /not loaded/);
					chordCreateCalls = offlineCreateSpy.callCount;
					expect(
						(
							chordSampler as unknown as {
								_activeSources: Map<number, unknown[]>;
							}
						)._activeSources.size
					).to.equal(0);
					expect(
						(
							chordSampler as unknown as {
								_liveSources: Set<unknown>;
							}
						)._liveSources.size
					).to.equal(0);
				}, 0.3);
				expect(chordCreateCalls).to.equal(0);
				expect(chordBuf.isSilent()).to.be.true;
				sinon.restore();

				// Disposes newly created ToneBufferSource if start() throws after construction
				const disposeSpy = sinon.spy(
					ToneBufferSource.prototype,
					"dispose"
				);
				const loadedSampler = new Sampler({
					urls: { A4: A4_buffer },
				});
				expect(() =>
					loadedSampler.triggerAttack("A4", 0, Number.NaN)
				).to.throw(Error);
				expect(disposeSpy.callCount).to.equal(1);
				expect(
					(
						loadedSampler as unknown as {
							_activeSources: Map<number, unknown[]>;
						}
					)._activeSources.size
				).to.equal(0);
				expect(
					(
						loadedSampler as unknown as {
							_liveSources: Set<unknown>;
						}
					)._liveSources.size
				).to.equal(0);
				loadedSampler.dispose();
			} finally {
				sinon.restore();
			}
		});

		it("triggerRelease skips future-started notes, matches exact frequency first with MIDI fallback, and keeps same-pitch multi-voice release", async () => {
			const createDcBuffer = (
				duration: number,
				value = 0.25
			): ToneAudioBuffer => {
				const sr = getContext().sampleRate;
				return ToneAudioBuffer.fromArray(
					new Float32Array(Math.round(duration * sr)).fill(value)
				);
			};

			// Skips future-started source (startTime > computedTime) and allows releasing it later
			const futureReleaseBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.6) },
					release: 0,
				}).toDestination();
				sampler.triggerAttack("A4", 0);
				sampler.triggerAttack("A4", 0.3);
				sampler.triggerRelease("A4", 0.15);
				sampler.triggerRelease("A4", 0.45);
			}, 0.6);
			expect(futureReleaseBuf.getValueAtTime(0.05)).to.be.closeTo(
				0.25,
				1e-4
			);
			expect(futureReleaseBuf.getValueAtTime(0.22)).to.equal(0);
			expect(futureReleaseBuf.getValueAtTime(0.35)).to.be.closeTo(
				0.25,
				1e-4
			);
			expect(futureReleaseBuf.getValueAtTime(0.52)).to.equal(0);

			// Out-of-order triggerAttackRelease does not kill a future same-pitch triggerAttack
			const outOfOrderBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.6) },
					release: 0,
				}).toDestination();
				sampler.triggerAttack("A4", 0.3);
				sampler.triggerAttackRelease("A4", 0.15, 0);
			}, 0.5);
			expect(outOfOrderBuf.getValueAtTime(0.05)).to.be.closeTo(
				0.25,
				1e-4
			);
			expect(outOfOrderBuf.getValueAtTime(0.22)).to.equal(0);
			expect(outOfOrderBuf.getValueAtTime(0.35)).to.be.closeTo(
				0.25,
				1e-4
			);

			// Exact frequency matching isolates detuned voices in the same rounded MIDI bucket
			const microBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.6) },
					release: 0,
				}).toDestination();
				sampler.triggerAttackRelease([440, 445], [0.1, 0.3], 0);
			}, 0.45);
			expect(microBuf.getValueAtTime(0.05)).to.be.closeTo(0.5, 1e-3);
			expect(microBuf.getValueAtTime(0.2)).to.be.closeTo(0.25, 1e-3);
			expect(microBuf.getValueAtTime(0.38)).to.equal(0);

			// Future exact match does not fall back to stopping an active detuned neighbor
			const futureExactBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.6) },
					release: 0,
				}).toDestination();
				sampler.triggerAttack(445, 0);
				sampler.triggerAttack(440, 0.3);
				sampler.triggerRelease(440, 0.15);
			}, 0.45);
			expect(futureExactBuf.getValueAtTime(0.22)).to.be.closeTo(
				0.25,
				1e-3
			);
			expect(futureExactBuf.getValueAtTime(0.35)).to.be.closeTo(
				0.5,
				1e-3
			);

			// MIDI fallback preserves releasing rounded Hz via note name
			const fallbackBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.6) },
					release: 0,
				}).toDestination();
				sampler.triggerAttack(261.63, 0);
				sampler.triggerRelease("C4", 0.15);
			}, 0.3);
			expect(fallbackBuf.getValueAtTime(0.05)).to.be.closeTo(0.25, 1e-3);
			expect(fallbackBuf.getValueAtTime(0.22)).to.equal(0);

			// Exact startTime === releaseTime still releases
			const zeroDurBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.6) },
					release: 0,
				}).toDestination();
				sampler.triggerAttack("A4", 0.1);
				sampler.triggerRelease("A4", 0.1);
			}, 0.3);
			expect(zeroDurBuf.isSilent()).to.be.true;

			// Multi-voice same-pitch non-FIFO release remains unchanged (B-Sampler deferred)
			const multiVoiceBuf = await Offline(() => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.6) },
					release: 0,
				}).toDestination();
				sampler.triggerAttack("A4", 0);
				sampler.triggerAttack("A4", 0.05);
				sampler.triggerRelease("A4", 0.15);
			}, 0.3);
			expect(multiVoiceBuf.getValueAtTime(0.1)).to.be.closeTo(0.5, 1e-3);
			expect(multiVoiceBuf.getValueAtTime(0.22)).to.equal(0);

			// Synced Transport stop releases an active triggerAttackRelease voice via releaseAll
			const syncedStopBuf = await Offline(({ transport }) => {
				const sampler = new Sampler({
					urls: { A4: createDcBuffer(0.6) },
					release: 0,
				}).toDestination();
				sampler.triggerAttackRelease("A4", 0.5, 0);
				sampler.sync();
				transport.start(0).stop(0.15);
			}, 0.45);
			expect(syncedStopBuf.getValueAtTime(0.05)).to.be.closeTo(
				0.25,
				1e-4
			);
			expect(syncedStopBuf.getValueAtTime(0.3)).to.equal(0);
		});
	});

    context("Looping", () => {

        it("can be set to loop", () => {
            const sampler = new Sampler();
            sampler.loop = true;
            expect(sampler.loop).to.be.true;
            sampler.dispose();
        });

        it("can set the loop points", () => {
            const sampler = new Sampler();
            sampler.loopStart = 0.2;
            expect(sampler.loopStart).to.equal(0.2);
            sampler.loopEnd = 0.7;
            expect(sampler.loopEnd).to.equal(0.7);
            sampler.setLoopPoints(0, 0.5);
            expect(sampler.loopStart).to.equal(0);
            expect(sampler.loopEnd).to.equal(0.5);
            sampler.dispose();
        });

        it("loops the audio", async () => {
            const buff = await Offline(() => {
                const sampler = new Sampler({
                    urls: {
                        A4: A4_buffer
                    }
                });
                sampler.loop = true;
                sampler.toDestination();
                sampler.triggerAttack("A4");
            }, A4_buffer.duration * 1.5);
            expect(buff.getRmsAtTime(0)).to.be.above(0);
            expect(buff.getRmsAtTime(A4_buffer.duration * 0.5)).to.be.above(0);
            expect(buff.getRmsAtTime(A4_buffer.duration)).to.be.above(0);
            expect(buff.getRmsAtTime(A4_buffer.duration * 1.2)).to.be.above(0);
        });

        it("setting the loop multiple times has no affect", async () => {
            const buff = await Offline(() => {
                const sampler = new Sampler({
                    urls: {
                        A4: A4_buffer
                    }
                });
                sampler.loop = true;
                sampler.loop = true;
                sampler.toDestination();
                sampler.triggerAttack("A4");
            }, A4_buffer.duration * 1.5);
            expect(buff.getRmsAtTime(0)).to.be.above(0);
            expect(buff.getRmsAtTime(A4_buffer.duration * 0.5)).to.be.above(0);
            expect(buff.getRmsAtTime(A4_buffer.duration)).to.be.above(0);
            expect(buff.getRmsAtTime(A4_buffer.duration * 1.2)).to.be.above(0);
        });

        it("loops the audio when loop is set after start", async () => {
            const buff = await Offline(() => {
                const sampler = new Sampler({
                    urls: {
                        A4: A4_buffer
                    }
                });
                sampler.toDestination();
                sampler.triggerAttack("A4");
                sampler.loop = true;
            }, A4_buffer.duration * 1.5);
            expect(buff.getRmsAtTime(0)).to.be.above(0);
            expect(buff.getRmsAtTime(A4_buffer.duration * 0.5)).to.be.above(0);
            expect(buff.getRmsAtTime(A4_buffer.duration)).to.be.above(0);
            expect(buff.getRmsAtTime(A4_buffer.duration * 1.2)).to.be.above(0);
        });

        it("starts buffers at loopStart when set to loop", async () => {
            const testSample =
                A4_buffer.toArray(0)[Math.floor(0.1 * getContext().sampleRate)];
            const buff = await Offline(() => {
                const sampler = new Sampler({
                    urls: {
                        A4: A4_buffer
                    }
                });
                sampler.loopStart = 0.1;
                sampler.loop = true;
                sampler.toDestination();
                sampler.triggerAttack("A4");
            }, 0.05);
            expect(buff.toArray()[0][0]).to.equal(testSample);
        });
    });

	context("add samples", () => {
		it("can add a note with its midi value", async () => {
			const buffer = await Offline(() => {
				const sampler = new Sampler().toDestination();
				sampler.add(69, A4_buffer);
				sampler.triggerAttack("B4");
			});
			expect(buffer.isSilent()).to.be.false;
		});

		it("can add a note with its note name", async () => {
			const buffer = await Offline(() => {
				const sampler = new Sampler().toDestination();
				sampler.add("A4", A4_buffer);
				sampler.triggerAttack("G4");
			});
			expect(buffer.isSilent()).to.be.false;
		});

		it("can pass in a url and invokes the callback", (done) => {
			const sampler = new Sampler();
			sampler.add("A4", "./test/audio/sine.wav", () => {
				done();
			});
		});

		it("throws an error if added note key is not midi or note name", () => {
			expect(() => {
				const sampler = new Sampler().toDestination();
				// @ts-ignore
				sampler.add("nope", A4_buffer);
			}).throws(Error);
		});
	});

	context("Disposal", () => {
		it("synchronously stops and disposes releasing voices without late callbacks during offline render", async () => {
			let sampler!: Sampler;
			try {
				const disposeSpy = sinon.spy(
					ToneBufferSource.prototype,
					"dispose"
				);
				const stopSpy = sinon.spy(
					AudioBufferSourceNode.prototype,
					"stop"
				);
				await Offline(() => {
					sampler = new Sampler(
						{
							A4: A4_buffer,
						},
						{
							release: 0.2,
						}
					).toDestination();
					sampler.triggerAttackRelease(["A4", "C4", "E4"], 0.2, 0);
					expect(disposeSpy.callCount).to.equal(0);
					expect(stopSpy.callCount).to.equal(0);
					sampler.dispose();
					expect(disposeSpy.callCount).to.equal(3);
					expect(stopSpy.callCount).to.equal(3);
					sampler.dispose();
					expect(disposeSpy.callCount).to.equal(3);
					expect(stopSpy.callCount).to.equal(3);
				}, 0.5);
				expect(sampler.disposed).to.be.true;
				expect(disposeSpy.callCount).to.equal(3);
				expect(stopSpy.callCount).to.equal(3);
			} finally {
				sinon.restore();
			}
		});

		it("synchronously stops releasing sources and clears timeouts on triggerAttackRelease and releaseAll dispose", () => {
			try {
				const stopSpy = sinon.spy(
					AudioBufferSourceNode.prototype,
					"stop"
				);
				const samplerA = new Sampler({
					A4: A4_buffer,
				});
				const clearSpy = sinon.spy(samplerA.context, "clearTimeout");
				samplerA.triggerAttackRelease(
					["A4", "C4"],
					5,
					samplerA.now()
				);
				const clearsBeforeA = clearSpy.callCount;
				expect(stopSpy.callCount).to.equal(0);
				samplerA.dispose();
				samplerA.dispose();
				expect(stopSpy.callCount).to.equal(2);
				expect(clearSpy.callCount).to.be.at.least(clearsBeforeA + 2);

				const samplerB = new Sampler({
					A4: A4_buffer,
				});
				samplerB.triggerAttack(["A4", "E4"]);
				samplerB.releaseAll("+5");
				const clearsBeforeB = clearSpy.callCount;
				samplerB.dispose();
				samplerB.dispose();
				expect(stopSpy.callCount).to.equal(4);
				expect(clearSpy.callCount).to.be.at.least(clearsBeforeB + 2);
			} finally {
				sinon.restore();
			}
		});
	});

	context("Transport sync", () => {
		it("releases active notes on Transport stop, pause, and loopEnd when synced and unhooks on unsync", async () => {
			const stopBuf = await Offline(({ transport }) => {
				const sampler = new Sampler(
					{ A4: A4_buffer },
					{ release: 0 }
				)
					.toDestination()
					.sync();
				sampler.triggerAttack("A4", 0);
				transport.start(0).stop(0.15);
			}, 0.35);
			expect(stopBuf.getRmsAtTime(0.08)).to.be.greaterThan(0.05);
			expect(stopBuf.getRmsAtTime(0.22)).to.equal(0);

			const pauseBuf = await Offline(({ transport }) => {
				const sampler = new Sampler(
					{ A4: A4_buffer },
					{ release: 0 }
				)
					.toDestination()
					.sync();
				sampler.triggerAttack("A4", 0);
				transport.start(0).pause(0.15);
			}, 0.35);
			expect(pauseBuf.getRmsAtTime(0.08)).to.be.greaterThan(0.05);
			expect(pauseBuf.getRmsAtTime(0.22)).to.equal(0);

			const loopBuf = await Offline(({ transport }) => {
				const sampler = new Sampler(
					{ A4: A4_buffer },
					{ release: 0 }
				)
					.toDestination()
					.sync();
				sampler.triggerAttack("A4", 0.02);
				transport.loop = true;
				transport.loopStart = 0.08;
				transport.loopEnd = 0.2;
				transport.start(0);
			}, 0.4);
			expect(loopBuf.getRmsAtTime(0.12)).to.be.greaterThan(0.05);
			expect(loopBuf.getRmsAtTime(0.3)).to.equal(0);

			const unsyncBuf = await Offline(({ transport }) => {
				const sampler = new Sampler(
					{ A4: A4_buffer },
					{ release: 0 }
				)
					.toDestination()
					.sync()
					.unsync();
				sampler.triggerAttack("A4", 0);
				transport.start(0).stop(0.15);
			}, 0.35);
			expect(unsyncBuf.getRmsAtTime(0.25)).to.be.greaterThan(0.05);
		});

		it("supports chaining, Transport-tick triggerAttackRelease, and atomic duration validation", async () => {
			// 1. Chaining + 0 BPM scheduling
			const zeroBpmBuf = await Offline(({ transport }) => {
				transport.bpm.value = 0;
				const sampler = new Sampler(
					{ A4: A4_buffer },
					{ release: 0 }
				)
					.toDestination()
					.sync();
				expect(sampler.triggerAttack("A4", 0).triggerRelease("A4", "8n") === sampler).to.be.true;
				sampler.triggerAttackRelease(["A4", "C4"], ["8n", "4n"], "4n");
				transport.bpm.value = 120;
				transport.start(0);
			}, 1.2);
			expect(zeroBpmBuf.getRmsAtTime(0.1)).to.be.greaterThan(0.05);
			expect(zeroBpmBuf.getRmsAtTime(0.35)).to.equal(0);
			expect(zeroBpmBuf.getRmsAtTime(0.6)).to.be.greaterThan(0.05);
			expect(zeroBpmBuf.getRmsAtTime(0.85)).to.be.greaterThan(0.05);
			expect(zeroBpmBuf.getRmsAtTime(1.1)).to.equal(0);

			// 2. Omitted time at currentTime > 0 resolves to Transport tick 0
			const omittedBuf = await Offline(({ transport }) => {
				const sampler = new Sampler(
					{ A4: A4_buffer },
					{ release: 0 }
				)
					.toDestination()
					.sync();
				return atTime(0.2, () => {
					sampler.triggerAttackRelease("A4", "8n");
					transport.start(0.25);
				});
			}, 0.65);
			expect(omittedBuf.getTimeOfFirstSound()).to.be.closeTo(0.25, 0.02);

			// 3. Atomic pre-validation on invalid/empty duration arrays (unsynced and synced)
			const invalidUnsyncedBuf = await Offline(() => {
				const sampler = new Sampler({ A4: A4_buffer }).toDestination();
				expect(() =>
					sampler.triggerAttackRelease("A4", [0.1], 0)
				).to.throw(Error);
				expect(() =>
					sampler.triggerAttackRelease(["A4", "C4"], [], 0)
				).to.throw(Error);
			}, 0.3);
			expect(invalidUnsyncedBuf.isSilent()).to.be.true;

			const invalidSyncedBuf = await Offline(({ transport }) => {
				const sampler = new Sampler({ A4: A4_buffer })
					.toDestination()
					.sync();
				expect(() =>
					sampler.triggerAttackRelease("A4", [0.1], 0)
				).to.throw(Error);
				expect(() =>
					sampler.triggerAttackRelease(["A4", "C4"], [], 0)
				).to.throw(Error);
				transport.start(0);
			}, 0.3);
			expect(invalidSyncedBuf.isSilent()).to.be.true;
		});
	});
});
