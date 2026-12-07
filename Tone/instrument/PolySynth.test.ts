import { expect } from "chai";

import { BasicTests, warns } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { OutputAudio } from "../../test/helper/OutputAudio.js";
import { FMSynth } from "./FMSynth.js";
import { MembraneSynth } from "./MembraneSynth.js";
import { MetalSynth } from "./MetalSynth.js";
import { PluckSynth } from "./PluckSynth.js";
import { PolySynth } from "./PolySynth.js";
import { Synth } from "./Synth.js";

describe("PolySynth", () => {
	BasicTests(PolySynth);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const synth = new PolySynth().toDestination();
				synth.triggerAttackRelease("C4", 0.2, 0);
				synth.triggerAttackRelease("C4", 0.1, 0.1);
				synth.triggerAttackRelease("E4", 0.1, 0.2);
				synth.triggerAttackRelease("E4", 0.1, 0.3);
				synth.triggerAttackRelease("G4", 0.1, 0.4);
				synth.triggerAttackRelease("B4", 0.1, 0.4);
				synth.triggerAttackRelease("C4", 0.2, 0.5);
			},
			"polySynth.wav",
			0.6
		);
	});

	it("matches another file", () => {
		return CompareToFile(
			() => {
				const synth = new PolySynth().toDestination();
				synth.triggerAttackRelease(["C4", "E4", "G4", "B4"], 0.2, 0);
				synth.triggerAttackRelease(["C4", "E4", "G4", "B4"], 0.2, 0.3);
			},
			"polySynth2.wav",
			0.6
		);
	});

	it("matches a file and chooses the right voice", () => {
		return CompareToFile(
			() => {
				const synth = new PolySynth().toDestination();
				synth.triggerAttackRelease(["C4", "E4"], 1, 0);
				synth.triggerAttackRelease("G4", 0.1, 0.2);
				synth.triggerAttackRelease("B4", 0.1, 0.4);
				synth.triggerAttackRelease("G4", 0.1, 0.6);
			},
			"polySynth3.wav",
			0.5
		);
	});

	it("can be constructed with monophonic synths", () => {
		expect(() => {
			const polySynth = new PolySynth(Synth);
			polySynth.dispose();
		}).to.not.throw(Error);
		expect(() => {
			const polySynth = new PolySynth(FMSynth);
			polySynth.dispose();
		}).to.not.throw(Error);
		expect(() => {
			const polySynth = new PolySynth(MetalSynth);
			polySynth.dispose();
		}).to.not.throw(Error);
		expect(() => {
			const polySynth = new PolySynth(MembraneSynth);
			polySynth.dispose();
		}).to.not.throw(Error);
	});

	context("Playing Notes", () => {
		it("triggerAttackRelease can take an array of durations", async () => {
			await OutputAudio(() => {
				const polySynth = new PolySynth();
				polySynth.toDestination();
				polySynth.triggerAttackRelease(["C4", "D4"], [0.1, 0.2]);
			});
		});

		it("triggerAttack and triggerRelease can be invoked without arrays", async () => {
			const buffer = await Offline(() => {
				const polySynth = new PolySynth();
				polySynth.set({ envelope: { release: 0.1 } });
				polySynth.toDestination();
				polySynth.triggerAttack("C4", 0);
				polySynth.triggerRelease("C4", 0.1);
			}, 0.3);
			expect(buffer.getTimeOfFirstSound()).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(0, 0.01);
		});

		it("can stop all of the currently playing sounds", async () => {
			const buffer = await Offline(() => {
				const polySynth = new PolySynth();
				polySynth.set({ envelope: { release: 0.1 } });
				polySynth.toDestination();
				polySynth.triggerAttack(["C4", "E4", "G4", "B4"], 0);
				return atTime(0.1, () => {
					polySynth.releaseAll();
				});
			}, 0.3);
			expect(buffer.getTimeOfFirstSound()).to.be.closeTo(0, 0.01);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.2, 0.01);
		});

		it("is silent before being triggered", async () => {
			const buffer = await Offline(() => {
				const polySynth = new PolySynth();
				polySynth.toDestination();
			});
			expect(buffer.isSilent()).to.be.true;
		});

		it("can be scheduled to start in the future", async () => {
			const buffer = await Offline(() => {
				const polySynth = new PolySynth();
				polySynth.toDestination();
				polySynth.triggerAttack("C4", 0.1);
			}, 0.3);
			expect(buffer.getTimeOfFirstSound()).to.be.closeTo(0.1, 0.01);
		});

		it("can stop all sounds scheduled to start in the future when disposed", async () => {
			const buffer = await Offline(() => {
				const polySynth = new PolySynth();
				polySynth.set({ envelope: { release: 0.1 } });
				polySynth.toDestination();
				polySynth.triggerAttackRelease(["C4", "E4", "G4", "B4"], 0.2);
				return atTime(0.1, () => {
					polySynth.dispose();
				});
			}, 0.3);
			expect(buffer.isSilent()).to.be.true;
		});

		it("disposes voices when they are no longer used", async () => {
			await Offline(() => {
				const polySynth = new PolySynth(Synth, {
					envelope: {
						release: 0.1,
					},
				});
				polySynth.toDestination();
				polySynth.triggerAttackRelease(
					["C4", "E4", "G4", "B4", "D5"],
					0.1,
					0
				);
				return [
					atTime(0, () => {
						expect(polySynth.activeVoices).to.equal(5);
					}),
					atTime(0.3, () => {
						expect(polySynth.activeVoices).to.equal(0);
					}),
				];
			}, 10);
		});

		it("warns when too much polyphony is attempted and notes are dropped", () => {
			warns(() => {
				return Offline(() => {
					const polySynth = new PolySynth({
						maxPolyphony: 2,
					});
					polySynth.toDestination();
					polySynth.triggerAttack(["C4", "D4", "G4"], 0.1);
				}, 0.3);
			});
		});

		it("reports the active notes", async () => {
			await Offline(() => {
				const polySynth = new PolySynth();
				polySynth.set({ envelope: { release: 0.1 } });
				polySynth.toDestination();
				polySynth.triggerAttackRelease("C4", 0.1, 0.1);
				polySynth.triggerAttackRelease("D4", 0.1, 0.2);
				polySynth.triggerAttackRelease("C4", 0.1, 0.5);
				polySynth.triggerAttackRelease("C4", 0.1, 0.6);
				return [
					atTime(0, () => {
						expect(polySynth.activeVoices).to.equal(0);
					}),
					atTime(0.1, () => {
						expect(polySynth.activeVoices).to.equal(1);
					}),
					atTime(0.2, () => {
						expect(polySynth.activeVoices).to.equal(2);
					}),
					atTime(0.3, () => {
						expect(polySynth.activeVoices).to.equal(1);
					}),
					atTime(0.4, () => {
						expect(polySynth.activeVoices).to.equal(0);
					}),
					atTime(0.5, () => {
						expect(polySynth.activeVoices).to.equal(1);
					}),
					atTime(0.6, () => {
						expect(polySynth.activeVoices).to.equal(2);
					}),
					atTime(0.7, () => {
						expect(polySynth.activeVoices).to.equal(1);
					}),
					atTime(0.8, () => {
						expect(polySynth.activeVoices).to.equal(0);
					}),
				];
			}, 1);
		});

		it("can trigger another attack before the release has ended", async () => {
			// compute the end time
			const buffer = await Offline(() => {
				const synth = new PolySynth(Synth, {
					envelope: {
						release: 0.1,
					},
				});
				synth.toDestination();
				synth.triggerAttack("C4", 0.05);
				synth.triggerRelease("C4", 0.1);
				synth.triggerAttack("C4", 0.15);
				synth.triggerRelease("C4", 0.2);
			}, 1);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.3, 0.01);
		});

		it("can trigger another attack right after the release has ended", async () => {
			// compute the end time
			const buffer = await Offline(() => {
				const synth = new PolySynth(Synth, {
					envelope: {
						release: 0.1,
					},
				});
				synth.toDestination();
				synth.triggerAttack("C4", 0.05);
				synth.triggerRelease("C4", 0.1);
				synth.triggerAttack("C4", 0.2);
				synth.triggerRelease("C4", 0.3);
				return atTime(0.41, () => {
					expect(synth.activeVoices).to.equal(0);
				});
			}, 1);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.4, 0.01);
		});
	});

	context("Transport sync", () => {
		it("can be synced to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const polySynth = new PolySynth(Synth, {
					envelope: {
						release: 0.1,
					},
				}).sync();
				polySynth.toDestination();
				polySynth.triggerAttackRelease("C4", 0.1, 0.1);
				polySynth.triggerAttackRelease("E4", 0.1, 0.3);
				transport.start(0.1);
			}, 0.8);
			expect(buffer.getTimeOfFirstSound()).to.be.closeTo(0.2, 0.01);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.6, 0.01);
		});

		it("is silent until the transport is started", async () => {
			const buffer = await Offline(({ transport }) => {
				const synth = new PolySynth(Synth).sync().toDestination();
				synth.triggerAttackRelease("C4", 0.5);
				transport.start(0.5);
			}, 1);
			expect(buffer.getTimeOfFirstSound()).is.closeTo(0.5, 0.1);
		});

		it("stops when the transport is stopped", async () => {
			const buffer = await Offline(({ transport }) => {
				const synth = new PolySynth(Synth, {
					envelope: {
						release: 0,
					},
				})
					.sync()
					.toDestination();
				synth.triggerAttackRelease("C4", 0.5);
				transport.start(0.5).stop(1);
			}, 1.5);
			expect(buffer.getTimeOfLastSound()).is.closeTo(1, 0.1);
		});

		it("goes silent at the loop boundary", async () => {
			const buffer = await Offline(({ transport }) => {
				const synth = new PolySynth(Synth, {
					envelope: {
						release: 0,
					},
				})
					.sync()
					.toDestination();
				synth.triggerAttackRelease("C4", 0.8, 0.5);
				transport.loopEnd = 1;
				transport.loop = true;
				transport.start();
			}, 2);
			expect(buffer.getRmsAtTime(0)).to.be.closeTo(0, 0.05);
			expect(buffer.getRmsAtTime(0.6)).to.be.closeTo(0.2, 0.05);
			expect(buffer.getRmsAtTime(1.1)).to.be.closeTo(0, 0.05);
			expect(buffer.getRmsAtTime(1.6)).to.be.closeTo(0.2, 0.05);
		});

		it("can unsync", async () => {
			const buffer = await Offline(({ transport }) => {
				const synth = new PolySynth(Synth, {
					envelope: {
						sustain: 1,
						release: 0,
					},
				})
					.sync()
					.toDestination()
					.unsync();
				synth.triggerAttackRelease("C4", 1, 0.5);
				transport.start().stop(1);
			}, 2);
			expect(buffer.getRmsAtTime(0)).to.be.closeTo(0, 0.05);
			expect(buffer.getRmsAtTime(0.6)).to.be.closeTo(0.6, 0.05);
			expect(buffer.getRmsAtTime(1.4)).to.be.closeTo(0.6, 0.05);
			expect(buffer.getRmsAtTime(1.6)).to.be.closeTo(0, 0.05);
		});

		it("supports chaining and Transport-tick triggerAttackRelease (omitted time, 0 BPM, duration arrays) when synced", async () => {
			const zeroBpmBuf = await Offline(({ transport }) => {
				transport.bpm.value = 0;
				const poly = new PolySynth(Synth, {
					envelope: { release: 0.01 },
				})
					.toDestination()
					.sync();
				expect(
					poly.triggerAttack("C4", 0).triggerRelease("C4", "8n") ===
						poly
				).to.be.true;
				poly.triggerAttackRelease(["C4", "E4"], ["8n", "4n"], "4n");
				transport.bpm.value = 120;
				transport.start(0);
			}, 1.2);
			expect(zeroBpmBuf.getRmsAtTime(0.1)).to.be.greaterThan(0.05);
			expect(zeroBpmBuf.getRmsAtTime(0.35)).to.equal(0);
			expect(zeroBpmBuf.getRmsAtTime(0.6)).to.be.greaterThan(0.05);
			expect(zeroBpmBuf.getRmsAtTime(0.85)).to.be.greaterThan(0.05);
			expect(zeroBpmBuf.getRmsAtTime(1.1)).to.equal(0);

			const omittedBuf = await Offline(({ transport }) => {
				const poly = new PolySynth(Synth, {
					envelope: { release: 0.01 },
				})
					.toDestination()
					.sync();
				return atTime(0.2, () => {
					poly.triggerAttackRelease("C4", "8n");
					transport.start(0.25);
				});
			}, 0.65);
			expect(omittedBuf.getTimeOfFirstSound()).to.be.closeTo(0.25, 0.02);
		});

		it("validates invalid and empty durations atomically before triggering attack", async () => {
			const unsyncedBuf = await Offline(() => {
				const poly = new PolySynth(Synth).toDestination();
				expect(() =>
					poly.triggerAttackRelease("C4", [0.1], 0)
				).to.throw(Error);
				expect(() =>
					poly.triggerAttackRelease(["C4", "E4"], [], 0)
				).to.throw(Error);
				expect(() =>
					poly.triggerAttackRelease(["C4", "E4"], [0.2, 0], 0)
				).to.throw(Error);
				expect(() => poly.triggerAttackRelease("C4", 0, 0)).to.throw(
					Error
				);
				expect(poly.activeVoices).to.equal(0);
			}, 0.3);
			expect(unsyncedBuf.isSilent()).to.be.true;

			const syncedBuf = await Offline(({ transport }) => {
				const poly = new PolySynth(Synth).toDestination().sync();
				expect(() =>
					poly.triggerAttackRelease("C4", [0.1], 0)
				).to.throw(Error);
				expect(() =>
					poly.triggerAttackRelease(["C4", "E4"], [], 0)
				).to.throw(Error);
				expect(() =>
					poly.triggerAttackRelease(["C4", "E4"], [0.2, 0], 0)
				).to.throw(Error);
				expect(() => poly.triggerAttackRelease("C4", 0, 0)).to.throw(
					Error
				);
				transport.start(0);
			}, 0.3);
			expect(syncedBuf.isSilent()).to.be.true;
		});

		it("releases synced voices synchronously on live Transport seek without killing subsequent notes", async () => {
			let poly!: PolySynth;
			let seekNow = -1;
			let stopTime = -1;
			let pendingTimeoutsAfterSeek = -1;
			let releasedSynchronously = false;
			let recordedReleaseTime: number | undefined;
			const buffer = await Offline((context) => {
				const { transport } = context;
				poly = new PolySynth(Synth, {
					envelope: {
						attack: 0.005,
						decay: 0.01,
						sustain: 1,
						release: 0.05,
					},
				})
					.sync()
					.toDestination();
				poly.triggerAttack("C4", 0);
				transport.on("stop", (time) => {
					stopTime = time;
				});
				transport.start(0);
				return atTime(0.1, () => {
					seekNow = context.now();
					transport.seconds = 0.5;
					const internal = poly as unknown as {
						_activeVoices: Array<{
							released: boolean;
							releaseTime?: number;
						}>;
						_scheduledTimeouts: Set<number>;
					};
					pendingTimeoutsAfterSeek = internal._scheduledTimeouts.size;
					releasedSynchronously =
						internal._activeVoices.length === 1 &&
						internal._activeVoices[0].released;
					recordedReleaseTime =
						internal._activeVoices[0]?.releaseTime;
					poly.unsync();
					poly.triggerAttack("E4");
				});
			}, 0.5);
			expect(stopTime).to.be.greaterThan(seekNow);
			expect(pendingTimeoutsAfterSeek).to.equal(0);
			expect(releasedSynchronously).to.be.true;
			expect(recordedReleaseTime).to.equal(stopTime);
			expect(buffer.getRmsAtTime(0.05)).to.be.greaterThan(0.05);
			expect(buffer.getRmsAtTime(0.35)).to.be.greaterThan(0.05);
			expect(poly.activeVoices).to.equal(1);
			const remainingFrequencies = (
				poly as unknown as {
					_activeVoices: Array<{
						voice: Synth;
						released: boolean;
					}>;
				}
			)._activeVoices
				.filter((v) => !v.released)
				.map((v) => v.voice.frequency.getValueAtTime(0.35));
			expect(remainingFrequencies).to.have.lengthOf(1);
			expect(remainingFrequencies[0]).to.be.closeTo(329.63, 0.1);
			poly.dispose();
		});
	});

	context("API", () => {
		it("can be constructed with an options object", () => {
			const polySynth = new PolySynth(Synth, {
				envelope: {
					sustain: 0.3,
				},
			});
			expect(polySynth.get().envelope.sustain).to.equal(0.3);
			polySynth.dispose();
		});

		it("throws an error when used without a monophonic synth", () => {
			expect(() => {
				// @ts-ignore
				new PolySynth(PluckSynth);
			}).throws(Error);
		});

		it("can pass in the volume", () => {
			const polySynth = new PolySynth({
				volume: -12,
			});
			expect(polySynth.volume.value).to.be.closeTo(-12, 0.1);
			polySynth.dispose();
		});

		it("can get/set attributes", () => {
			const polySynth = new PolySynth();
			polySynth.set({
				envelope: { decay: 3 },
			});
			expect(polySynth.get().envelope.decay).to.equal(3);
			polySynth.dispose();
		});

		it("clears pending scheduled timeouts when disposed", async () => {
			await Offline((context) => {
				const scheduled = new Set<number>();
				const cleared = new Set<number>();
				const origSetTimeout = context.setTimeout.bind(context);
				const origClearTimeout = context.clearTimeout.bind(context);
				const poly = new PolySynth({ context });
				context.setTimeout = (cb, delay) => {
					const id = origSetTimeout(cb, delay);
					scheduled.add(id);
					return id;
				};
				context.clearTimeout = (id) => {
					cleared.add(id);
					return origClearTimeout(id);
				};
				try {
					poly.triggerAttackRelease("C4", 5, "+1");
					poly.triggerAttackRelease("E4", 5, "+2");
					expect(scheduled.size).to.equal(4);
					// Restore setTimeout before dispose so child ToneConstantSource teardown is not mixed in
					context.setTimeout = origSetTimeout;
					poly.dispose();
					for (const id of scheduled) {
						expect(cleared.has(id)).to.be.true;
					}
					expect(poly.activeVoices).to.equal(0);
				} finally {
					context.setTimeout = origSetTimeout;
					context.clearTimeout = origClearTimeout;
				}
			}, 0.1);
		});

		it("marks voices released on releaseAll so re-triggered notes release cleanly", async () => {
			let poly!: PolySynth;
			const buffer = await Offline(() => {
				poly = new PolySynth(Synth, {
					envelope: { release: 0.2 },
				}).toDestination();
				poly.triggerAttack("C4", 0);
				poly.releaseAll(0.1);
				// Re-trigger same pitch before first voice finishes its 0.2s release tail
				poly.triggerAttack("C4", 0.12);
				poly.triggerRelease("C4", 0.2);
			}, 1.5);
			// Audible during the re-triggered note
			expect(buffer.getRmsAtTime(0.16)).to.be.greaterThan(0.05);
			// Silent after 0.2s release of the second note (would ring forever without entry.released = true)
			expect(buffer.getRmsAtTime(0.6)).to.be.below(0.001);
			// Render lasted 1.5s (past 1s GC tick); disposing after Offline cleans up all voices cleanly
			poly.dispose();
			expect(poly.disposed).to.be.true;
			expect(poly.activeVoices).to.equal(0);
		});

		it("defers future releaseAll so future-queued attacks release instead of sticking", async () => {
			let poly!: PolySynth;
			const buffer = await Offline(() => {
				poly = new PolySynth(Synth, {
					envelope: { attack: 0.005, release: 0.05 },
				}).toDestination();
				poly.triggerAttack("C4", 0.1);
				poly.releaseAll(0.2);
			}, 0.5);
			expect(buffer.getTimeOfFirstSound()).to.be.closeTo(0.1, 0.01);
			expect(buffer.getRmsAtTime(0.15)).to.be.greaterThan(0.05);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.25, 0.015);
			expect(buffer.getRmsAtTime(0.35)).to.equal(0);
			expect(poly.activeVoices).to.equal(0);
			poly.dispose();

			// Same future timestamp executes in FIFO order (attack then releaseAll)
			let sameTimePoly!: PolySynth;
			const sameTimeBuffer = await Offline(() => {
				sameTimePoly = new PolySynth(Synth, {
					envelope: { attack: 0.005, release: 0.05 },
				}).toDestination();
				sameTimePoly.triggerAttack("C4", 0.2);
				sameTimePoly.releaseAll(0.2);
			}, 0.5);
			expect(sameTimeBuffer.getRmsAtTime(0.35)).to.equal(0);
			expect(sameTimePoly.activeVoices).to.equal(0);
			sameTimePoly.dispose();
		});

		it("does not re-trigger or extend release on already-released voices", async () => {
			const voiceOptions = {
				envelope: {
					attack: 0.005,
					decay: 0.01,
					sustain: 1,
					release: 1.0,
					releaseCurve: "linear" as const,
				},
			};
			const maxSampleDiff = (
				a: Float32Array,
				b: Float32Array
			): number => {
				let max = 0;
				for (let i = 0; i < a.length; i++) {
					const diff = Math.abs(a[i] - b[i]);
					if (diff > max) {
						max = diff;
					}
				}
				return max;
			};
			const maxAbsInRange = (
				samples: Float32Array,
				sampleRate: number,
				start: number,
				end: number
			): number => {
				const from = Math.floor(start * sampleRate);
				const to = Math.min(
					samples.length,
					Math.floor(end * sampleRate)
				);
				let max = 0;
				for (let i = from; i < to; i++) {
					const abs = Math.abs(samples[i]);
					if (abs > max) {
						max = abs;
					}
				}
				return max;
			};

			let basePoly!: PolySynth;
			const baseline = await Offline(() => {
				basePoly = new PolySynth(Synth, voiceOptions).toDestination();
				basePoly.triggerAttackRelease("C4", 0.05, 0);
			}, 1.2);
			basePoly.dispose();

			const deferredReleaseCalls: number[] = [];
			let deferredPoly!: PolySynth;
			const withDeferred = await Offline(() => {
				deferredPoly = new PolySynth(
					Synth,
					voiceOptions
				).toDestination();
				deferredPoly.triggerAttackRelease("C4", 0.05, 0);
				const voice = (
					deferredPoly as unknown as {
						_activeVoices: Array<{ voice: Synth }>;
					}
				)._activeVoices[0].voice;
				const origRelease = voice.envelope.triggerRelease.bind(
					voice.envelope
				);
				voice.envelope.triggerRelease = (time) => {
					deferredReleaseCalls.push(voice.toSeconds(time));
					return origRelease(time);
				};
				deferredPoly.releaseAll(0.5);
			}, 1.2);
			expect(deferredReleaseCalls).to.deep.equal([0.05]);
			expect(
				maxSampleDiff(baseline.toArray()[0], withDeferred.toArray()[0])
			).to.be.below(1e-6);
			expect(
				maxAbsInRange(
					withDeferred.toArray()[0],
					withDeferred.sampleRate,
					1.03,
					1.05
				)
			).to.be.below(0.03);
			expect(
				maxAbsInRange(
					withDeferred.toArray()[0],
					withDeferred.sampleRate,
					1.06,
					1.2
				)
			).to.equal(0);
			expect(deferredPoly.activeVoices).to.equal(0);
			deferredPoly.dispose();

			const immediateReleaseCalls: number[] = [];
			let immediatePoly!: PolySynth;
			const withImmediate = await Offline(() => {
				immediatePoly = new PolySynth(
					Synth,
					voiceOptions
				).toDestination();
				immediatePoly.triggerAttackRelease("C4", 0.05, 0);
				const voice = (
					immediatePoly as unknown as {
						_activeVoices: Array<{ voice: Synth }>;
					}
				)._activeVoices[0].voice;
				const origRelease = voice.envelope.triggerRelease.bind(
					voice.envelope
				);
				voice.envelope.triggerRelease = (time) => {
					immediateReleaseCalls.push(voice.toSeconds(time));
					return origRelease(time);
				};
				return atTime(0.5, () => {
					immediatePoly.releaseAll(0.5);
				});
			}, 1.2);
			expect(immediateReleaseCalls).to.deep.equal([0.05]);
			expect(
				maxSampleDiff(baseline.toArray()[0], withImmediate.toArray()[0])
			).to.be.below(1e-6);
			expect(immediatePoly.activeVoices).to.equal(0);
			immediatePoly.dispose();
		});

		it("shortens release when releaseAll is scheduled earlier than a note's release", async () => {
			let poly!: PolySynth;
			const buffer = await Offline(() => {
				poly = new PolySynth(Synth, {
					envelope: { attack: 0.005, release: 0.05 },
				}).toDestination();
				poly.triggerAttackRelease("C4", 1.0, 0);
				poly.releaseAll(0.1);
			}, 1.2);
			expect(buffer.getRmsAtTime(0.05)).to.be.greaterThan(0.05);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.15, 0.015);
			expect(buffer.getRmsAtTime(0.3)).to.equal(0);
			expect(poly.activeVoices).to.equal(0);
			poly.dispose();

			// Also shortens a voice whose triggerRelease already executed at a later timestamp
			const releaseCalls: number[] = [];
			let earlyPoly!: PolySynth;
			const earlyBuffer = await Offline(() => {
				earlyPoly = new PolySynth(Synth, {
					envelope: {
						attack: 0.005,
						decay: 0.01,
						sustain: 1,
						release: 0.2,
						releaseCurve: "linear",
					},
				}).toDestination();
				earlyPoly.triggerAttack("C4", 0);
				const voice = (
					earlyPoly as unknown as {
						_activeVoices: Array<{ voice: Synth }>;
					}
				)._activeVoices[0].voice;
				const origRelease = voice.envelope.triggerRelease.bind(
					voice.envelope
				);
				voice.envelope.triggerRelease = (time) => {
					releaseCalls.push(voice.toSeconds(time));
					return origRelease(time);
				};
				return atTime(0.2, () => {
					earlyPoly.triggerRelease("C4", 0.2);
					earlyPoly.releaseAll(0.1);
				});
			}, 0.5);
			expect(releaseCalls).to.deep.equal([0.2, 0.1]);
			expect(earlyBuffer.getTimeOfLastSound()).to.be.closeTo(0.3, 0.015);
			expect(earlyPoly.activeVoices).to.equal(0);
			earlyPoly.dispose();
		});

		it("cancels a deferred releaseAll timeout when disposed without throwing", async () => {
			await Offline((context) => {
				const scheduled = new Set<number>();
				const cleared = new Set<number>();
				const origSetTimeout = context.setTimeout.bind(context);
				const origClearTimeout = context.clearTimeout.bind(context);
				const poly = new PolySynth({ context });
				context.setTimeout = (cb, delay) => {
					const id = origSetTimeout(cb, delay);
					scheduled.add(id);
					return id;
				};
				context.clearTimeout = (id) => {
					cleared.add(id);
					return origClearTimeout(id);
				};
				try {
					poly.releaseAll(0.5);
					expect(scheduled.size).to.equal(1);
					context.setTimeout = origSetTimeout;
					expect(() => poly.dispose()).to.not.throw();
					for (const id of scheduled) {
						expect(cleared.has(id)).to.be.true;
					}
					expect(() => poly.releaseAll()).to.not.throw();
					expect(poly.activeVoices).to.equal(0);
				} finally {
					context.setTimeout = origSetTimeout;
					context.clearTimeout = origClearTimeout;
				}
			}, 0.6);
		});

		it("releases voices consistently across mixed Hertz, note name, and close-frequency inputs", async () => {
			const pairs: Array<[number | string, number | string]> = [
				[440, "A4"],
				["A4", 440],
				["440hz", 440],
				[261.63, "C4"],
			];
			for (const [attackNote, releaseNote] of pairs) {
				let poly!: PolySynth;
				const buffer = await Offline(() => {
					poly = new PolySynth(Synth, {
						envelope: {
							attack: 0.01,
							release: 0.05,
						},
					}).toDestination();
					poly.triggerAttack(attackNote, 0);
					poly.triggerRelease(releaseNote, 0.1);
				}, 0.4);
				expect(buffer.getRmsAtTime(0.05)).to.be.greaterThan(0.05);
				expect(buffer.getRmsAtTime(0.3)).to.be.below(0.001);
				expect(poly.activeVoices).to.equal(0);
				poly.dispose();
			}

			// Detuned voices sharing the same rounded MIDI note release by exact frequency first
			let microPoly!: PolySynth;
			const microBuffer = await Offline(() => {
				microPoly = new PolySynth(Synth, {
					envelope: {
						attack: 0.01,
						release: 0.05,
					},
				}).toDestination();
				microPoly.triggerAttack(440, 0);
				microPoly.triggerAttack(445, 0);
				microPoly.triggerRelease(445, 0.1);
			}, 0.4);
			expect(microBuffer.getRmsAtTime(0.3)).to.be.greaterThan(0.05);
			expect(microPoly.activeVoices).to.equal(1);
			const remainingFrequencies = (
				microPoly as unknown as {
					_activeVoices: Array<{
						voice: Synth;
						released: boolean;
					}>;
				}
			)._activeVoices
				.filter((v) => !v.released)
				.map((v) => v.voice.frequency.getValueAtTime(0.25));
			expect(remainingFrequencies).to.deep.equal([440]);
			microPoly.dispose();
		});
	});
});
