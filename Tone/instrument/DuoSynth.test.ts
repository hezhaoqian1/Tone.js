import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { InstrumentTest } from "../../test/helper/InstrumentTests.js";
import { MonophonicTest } from "../../test/helper/MonophonicTests.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { OfflineContext } from "../core/context/OfflineContext.js";
import { RecursivePartial } from "../core/util/Interface.js";
import { OmniOscillatorSynthOptions } from "../source/oscillator/OscillatorInterface.js";
import { DuoSynth } from "./DuoSynth.js";
import { PolySynth } from "./PolySynth.js";

describe("DuoSynth", () => {
	BasicTests(DuoSynth);
	MonophonicTest(DuoSynth, "C4");
	InstrumentTest(DuoSynth, "C4", {
		voice0: {
			oscillator: {
				type: "square",
			},
			envelope: {
				decay: 0.1,
				sustain: 0.5,
				release: 0.2,
			},
		},
		voice1: {
			oscillator: {
				type: "square",
			},
			envelope: {
				decay: 0.1,
				sustain: 0.5,
				release: 0.3,
			},
		},
	});

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const synth = new DuoSynth().toDestination();
				synth.triggerAttackRelease("C5", 0.1, 0.1);
			},
			"duoSynth.wav",
			0.07
		);
	});

	context("API", () => {
		it("can get and set voice0 attributes", () => {
			const duoSynth = new DuoSynth();
			duoSynth.voice0.oscillator.type = "triangle";
			expect(duoSynth.voice0.oscillator.type).to.equal("triangle");
			duoSynth.dispose();
		});

		it("can get and set voice1 attributes", () => {
			const duoSynth = new DuoSynth();
			duoSynth.voice1.envelope.attack = 0.24;
			expect(duoSynth.voice1.envelope.attack).to.equal(0.24);
			duoSynth.dispose();
		});

		it("can get and set harmonicity", () => {
			const duoSynth = new DuoSynth();
			duoSynth.harmonicity.value = 2;
			expect(duoSynth.harmonicity.value).to.equal(2);
			duoSynth.dispose();
		});

		it("can get and set vibratoRate", () => {
			const duoSynth = new DuoSynth();
			duoSynth.vibratoRate.value = 2;
			expect(duoSynth.vibratoRate.value).to.equal(2);
			duoSynth.dispose();
		});

		it("can be constructed with an options object", () => {
			const duoSynth = new DuoSynth({
				voice0: {
					filter: {
						rolloff: -24,
					},
				},
			});
			expect(duoSynth.voice0.filter.rolloff).to.equal(-24);
			duoSynth.dispose();
		});

		it("can get/set attributes", () => {
			const duoSynth = new DuoSynth();
			duoSynth.set({
				harmonicity: 1.5,
			});
			expect(duoSynth.get().harmonicity).to.equal(1.5);
			duoSynth.dispose();
		});
	});

	context("onsilence", () => {
		function simulateLookAhead(
			context: OfflineContext,
			lookAhead: number
		): void {
			context.lookAhead = lookAhead;
			context.now = () => context.currentTime + lookAhead;
		}

		function atCurrentTime(
			context: OfflineContext,
			when: number,
			callback: (time: number) => void
		): () => void {
			let invoked = false;
			return () => {
				if (!invoked && context.currentTime >= when) {
					invoked = true;
					callback(context.currentTime);
				}
			};
		}

		it("fires once when both voices share equal release times and only after both finish", async () => {
			const silenceTimes: number[] = [];
			let receivedDuoSynth = false;
			let voice0Stopped = false;
			let voice1Stopped = false;
			let voice0StoppedAtSilence = false;
			let voice1StoppedAtSilence = false;

			await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.25,
						},
					},
					voice1: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.25,
						},
					},
					onsilence: (instrument) => {
						receivedDuoSynth = instrument === duoSynth;
						silenceTimes.push(context.currentTime);
						voice0StoppedAtSilence = voice0Stopped;
						voice1StoppedAtSilence = voice1Stopped;
					},
				}).toDestination();
				const originalVoice0OnStop = duoSynth.voice0.oscillator.onstop;
				duoSynth.voice0.oscillator.onstop = (source) => {
					voice0Stopped = true;
					originalVoice0OnStop(source);
				};
				const originalVoice1OnStop = duoSynth.voice1.oscillator.onstop;
				duoSynth.voice1.oscillator.onstop = (source) => {
					voice1Stopped = true;
					originalVoice1OnStop(source);
				};
				duoSynth.triggerAttackRelease("C4", 0.1, 0);
			}, 0.55);

			expect(receivedDuoSynth).to.equal(true);
			expect(silenceTimes).to.have.lengthOf(1);
			expect(silenceTimes[0]).to.be.closeTo(0.35, 0.02);
			expect(voice0StoppedAtSilence).to.equal(true);
			expect(voice1StoppedAtSilence).to.equal(true);
		});

		it("waits for voice1 when voice1 release is longer than voice0 release and fires once", async () => {
			const silenceTimes: number[] = [];
			let receivedDuoSynth = false;
			let countAfterVoice0 = -1;
			let voice0State = "";
			let voice1State = "";

			const buffer = await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.05,
						},
					},
					voice1: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.25,
						},
					},
					onsilence: (instrument) => {
						receivedDuoSynth = instrument === duoSynth;
						silenceTimes.push(context.currentTime);
					},
				}).toDestination();
				duoSynth.triggerAttackRelease("C4", 0.1, 0);
				return atTime(0.2, () => {
					countAfterVoice0 = silenceTimes.length;
					voice0State = duoSynth.voice0.oscillator.state;
					voice1State = duoSynth.voice1.oscillator.state;
				});
			}, 0.55);

			expect(receivedDuoSynth).to.equal(true);
			expect(voice0State).to.equal("stopped");
			expect(voice1State).to.equal("started");
			expect(countAfterVoice0).to.equal(0);
			expect(silenceTimes).to.have.lengthOf(1);
			expect(silenceTimes[0]).to.be.closeTo(0.35, 0.02);
			expect(buffer.getRmsAtTime(0.2)).to.be.greaterThan(0.001);
			expect(buffer.getRmsAtTime(0.45)).to.be.closeTo(0, 1e-4);
		});

		it("waits for voice0 when voice0 release is longer than voice1 release and fires once", async () => {
			const silenceTimes: number[] = [];
			let countAfterVoice1 = -1;
			let voice0State = "";
			let voice1State = "";

			await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.25,
						},
					},
					voice1: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.05,
						},
					},
					onsilence: () => {
						silenceTimes.push(context.currentTime);
					},
				}).toDestination();
				duoSynth.triggerAttackRelease("C4", 0.1, 0);
				return atTime(0.2, () => {
					countAfterVoice1 = silenceTimes.length;
					voice0State = duoSynth.voice0.oscillator.state;
					voice1State = duoSynth.voice1.oscillator.state;
				});
			}, 0.55);

			expect(voice1State).to.equal("stopped");
			expect(voice0State).to.equal("started");
			expect(countAfterVoice1).to.equal(0);
			expect(silenceTimes).to.have.lengthOf(1);
			expect(silenceTimes[0]).to.be.closeTo(0.35, 0.02);
		});

		it("does not fire before release when voice0 sustain is 0 and voice1 sustains, keeping PolySynth voices releasable", async () => {
			const silenceTimes: number[] = [];
			let countWhileSustaining = -1;
			let voice0State = "";
			let voice1State = "";

			const duoBuffer = await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.01,
							decay: 0.04,
							sustain: 0,
							release: 0.05,
						},
					},
					voice1: {
						envelope: {
							attack: 0.01,
							decay: 0.04,
							sustain: 0.8,
							release: 0.1,
						},
					},
					onsilence: () => {
						silenceTimes.push(context.currentTime);
					},
				}).toDestination();
				duoSynth.triggerAttack("C4", 0);
				return [
					atTime(0.15, () => {
						countWhileSustaining = silenceTimes.length;
						voice0State = duoSynth.voice0.oscillator.state;
						voice1State = duoSynth.voice1.oscillator.state;
					}),
					atTime(0.25, () => {
						duoSynth.triggerRelease(0.25);
					}),
				];
			}, 0.55);

			expect(voice0State).to.equal("stopped");
			expect(voice1State).to.equal("started");
			expect(countWhileSustaining).to.equal(0);
			expect(silenceTimes).to.have.lengthOf(1);
			expect(silenceTimes[0]).to.be.closeTo(0.35, 0.02);
			expect(duoBuffer.getRmsAtTime(0.15)).to.be.greaterThan(0.01);
			expect(duoBuffer.getRmsAtTime(0.45)).to.be.closeTo(0, 1e-4);

			let activeBeforeRelease = -1;
			let activeAfterSingleRelease = -1;
			let activeAfterReleaseAll = -1;

			const polyBuffer = await Offline(() => {
				const poly = new PolySynth(DuoSynth, {
					voice0: {
						envelope: {
							attack: 0.01,
							decay: 0.04,
							sustain: 0,
							release: 0.05,
						},
					},
					voice1: {
						envelope: {
							attack: 0.01,
							decay: 0.04,
							sustain: 0.8,
							release: 0.1,
						},
					},
				}).toDestination();
				poly.triggerAttack(["C4", "E4"], 0);
				return [
					atTime(0.15, () => {
						activeBeforeRelease = poly.activeVoices;
					}),
					atTime(0.2, () => {
						poly.triggerRelease("C4", 0.2);
					}),
					atTime(0.35, () => {
						activeAfterSingleRelease = poly.activeVoices;
					}),
					atTime(0.4, () => {
						poly.releaseAll(0.4);
					}),
					atTime(0.55, () => {
						activeAfterReleaseAll = poly.activeVoices;
					}),
				];
			}, 0.7);

			expect(activeBeforeRelease).to.equal(2);
			expect(activeAfterSingleRelease).to.equal(1);
			expect(activeAfterReleaseAll).to.equal(0);
			expect(polyBuffer.getRmsAtTime(0.15)).to.be.greaterThan(0.01);
			expect(polyBuffer.getRmsAtTime(0.35)).to.be.greaterThan(0.01);
			expect(polyBuffer.getRmsAtTime(0.6)).to.be.closeTo(0, 1e-4);
		});

		it("fires once when a future zero-length voice1 is pruned before starting", async () => {
			for (const lookAhead of [0, 0.1]) {
				const silenceTimes: number[] = [];

				await Offline((context) => {
					if (lookAhead > 0) {
						simulateLookAhead(context, lookAhead);
					}
					const duoSynth = new DuoSynth({
						voice0: {
							envelope: {
								attack: 0.01,
								decay: 0.01,
								sustain: 0.8,
								release: 0.1,
							},
						},
						voice1: {
							envelope: {
								attack: 0,
								decay: 0,
								sustain: 0,
								release: 0.05,
							},
						},
						onsilence: () => {
							silenceTimes.push(context.currentTime);
						},
					}).toDestination();
					duoSynth.triggerAttackRelease("C4", 0.1, 0.2);
				}, 0.6);

				expect(silenceTimes).to.have.lengthOf(1);
				expect(silenceTimes[0]).to.be.closeTo(0.4, 0.02);
			}
		});

		it("handles future note scheduled mid-release under offline and simulated lookAhead", async () => {
			const offlineSilenceTimes: number[] = [];
			let offlineCountMidSecondTail = -1;

			await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.05,
						},
					},
					voice1: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.25,
						},
					},
					onsilence: () => {
						offlineSilenceTimes.push(context.currentTime);
					},
				}).toDestination();
				duoSynth.triggerAttackRelease("C4", 0.1, 0);
				return [
					atTime(0.2, () => {
						duoSynth.triggerAttackRelease("D4", 0.1, 0.5);
					}),
					atTime(0.7, () => {
						offlineCountMidSecondTail = offlineSilenceTimes.length;
					}),
				];
			}, 1.0);

			expect(offlineCountMidSecondTail).to.equal(1);
			expect(offlineSilenceTimes).to.have.lengthOf(2);
			expect(offlineSilenceTimes[0]).to.be.closeTo(0.35, 0.02);
			expect(offlineSilenceTimes[1]).to.be.closeTo(0.85, 0.02);

			const lookAheadSilenceTimes: number[] = [];
			let countDuringSecondTail = -1;
			let voice1StateDuringSecondTail = "";

			const lookAheadBuffer = await Offline((context) => {
				simulateLookAhead(context, 0.1);
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.05,
						},
					},
					voice1: {
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.12,
						},
					},
					onsilence: () => {
						lookAheadSilenceTimes.push(context.currentTime);
					},
				}).toDestination();
				duoSynth.triggerAttackRelease("C4", 0.05, 0.1);
				return [
					atCurrentTime(context, 0.22, () => {
						duoSynth.triggerAttackRelease("D4", 0.05, 0.35);
					}),
					atCurrentTime(context, 0.47, () => {
						countDuringSecondTail = lookAheadSilenceTimes.length;
						voice1StateDuringSecondTail =
							duoSynth.voice1.oscillator.state;
					}),
				];
			}, 0.7);

			expect(voice1StateDuringSecondTail).to.equal("stopped");
			expect(countDuringSecondTail).to.equal(1);
			expect(lookAheadSilenceTimes).to.have.lengthOf(2);
			expect(lookAheadSilenceTimes[0]).to.be.closeTo(0.27, 0.02);
			expect(lookAheadSilenceTimes[1]).to.be.closeTo(0.52, 0.02);
			expect(lookAheadBuffer.getRmsAtTime(0.47)).to.be.greaterThan(0.001);

			const retriggerSilenceTimes: number[] = [];
			let countMidRetriggerTail = -1;

			await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.05,
						},
					},
					voice1: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.25,
						},
					},
					onsilence: () => {
						retriggerSilenceTimes.push(context.currentTime);
					},
				}).toDestination();
				duoSynth.triggerAttackRelease("C4", 0.1, 0);
				return [
					atTime(0.2, () => {
						duoSynth.triggerAttackRelease("D4", 0.1, 0.2);
					}),
					atTime(0.4, () => {
						countMidRetriggerTail = retriggerSilenceTimes.length;
					}),
				];
			}, 0.75);

			expect(countMidRetriggerTail).to.equal(0);
			expect(retriggerSilenceTimes).to.have.lengthOf(1);
			expect(retriggerSilenceTimes[0]).to.be.closeTo(0.55, 0.02);
		});

		it("does not fire early on short pre-scheduled back-to-back notes at exact release end under simulated lookAhead", async () => {
			const silenceTimes: number[] = [];
			let countAtSecondStart = -1;
			let voice0StateAtSecondStart = "";

			const buffer = await Offline((context) => {
				simulateLookAhead(context, 0.1);
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.02,
						},
					},
					voice1: {
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.02,
						},
					},
					onsilence: () => {
						silenceTimes.push(context.currentTime);
					},
				}).toDestination();
				duoSynth.triggerAttackRelease("C4", 0.05, 0.1);
				duoSynth.triggerAttackRelease("D4", 0.05, 0.17);
				return atCurrentTime(context, 0.18, () => {
					countAtSecondStart = silenceTimes.length;
					voice0StateAtSecondStart = duoSynth.voice0.oscillator.state;
				});
			}, 0.4);

			expect(voice0StateAtSecondStart).to.equal("stopped");
			expect(countAtSecondStart).to.equal(0);
			expect(silenceTimes).to.have.lengthOf(1);
			expect(silenceTimes[0]).to.be.closeTo(0.24, 0.02);
			expect(buffer.getRmsAtTime(0.2)).to.be.greaterThan(0.001);
		});

		it("defers synchronous voice0 silence during attack until voice1 finishes", async () => {
			const silenceTimes: number[] = [];
			let simulatedAttackSilence = false;
			let countImmediatelyAfterAttack = -1;

			await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0,
							decay: 0,
							sustain: 0,
							release: 0.05,
						},
					},
					voice1: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.1,
						},
					},
					onsilence: () => {
						silenceTimes.push(context.currentTime);
					},
				}).toDestination();
				const originalStop = duoSynth.voice0.oscillator.stop.bind(
					duoSynth.voice0.oscillator
				);
				// Restore after the attack stop(0.2) so the subsequent no-op
				// release stop(0.35) obeys Source.stop's contract and does not
				// emit a spurious onsilence on an already-stopped oscillator.
				duoSynth.voice0.oscillator.stop = (time) => {
					duoSynth.voice0.oscillator.stop = originalStop;
					originalStop(time);
					simulatedAttackSilence = true;
					duoSynth.voice0.onsilence(duoSynth.voice0);
					return duoSynth.voice0.oscillator;
				};
				duoSynth.triggerAttackRelease("C4", 0.1, 0.2);
				countImmediatelyAfterAttack = silenceTimes.length;
			}, 0.55);

			expect(simulatedAttackSilence).to.equal(true);
			expect(countImmediatelyAfterAttack).to.equal(0);
			expect(silenceTimes).to.have.lengthOf(1);
			expect(silenceTimes[0]).to.be.closeTo(0.4, 0.02);

			const bothSilentTimes: number[] = [];
			let simulatedBothSilent = false;

			await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0,
							decay: 0,
							sustain: 0,
							release: 0.05,
						},
					},
					voice1: {
						envelope: {
							attack: 0,
							decay: 0,
							sustain: 0,
							release: 0.05,
						},
					},
					onsilence: () => {
						bothSilentTimes.push(context.currentTime);
					},
				}).toDestination();
				const originalStop = duoSynth.voice0.oscillator.stop.bind(
					duoSynth.voice0.oscillator
				);
				duoSynth.voice0.oscillator.stop = (time) => {
					duoSynth.voice0.oscillator.stop = originalStop;
					originalStop(time);
					simulatedBothSilent = true;
					duoSynth.voice0.onsilence(duoSynth.voice0);
					return duoSynth.voice0.oscillator;
				};
				duoSynth.triggerAttack("C4", 0.2);
			}, 0.35);

			expect(simulatedBothSilent).to.equal(true);
			expect(bothSilentTimes).to.have.lengthOf(1);

			const releaseSilenceTimes: number[] = [];
			let simulatedReleaseSilence = false;
			let countImmediatelyAfterRelease = -1;

			await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0,
						},
					},
					voice1: {
						envelope: {
							attack: 0.01,
							decay: 0.01,
							sustain: 0.8,
							release: 0.1,
						},
					},
					onsilence: () => {
						releaseSilenceTimes.push(context.currentTime);
					},
				}).toDestination();
				duoSynth.triggerAttack("C4", 0.2);
				const originalStop = duoSynth.voice0.oscillator.stop.bind(
					duoSynth.voice0.oscillator
				);
				duoSynth.voice0.oscillator.stop = (time) => {
					duoSynth.voice0.oscillator.stop = originalStop;
					originalStop(time);
					simulatedReleaseSilence = true;
					duoSynth.voice0.onsilence(duoSynth.voice0);
					return duoSynth.voice0.oscillator;
				};
				duoSynth.triggerRelease(0.2);
				countImmediatelyAfterRelease = releaseSilenceTimes.length;
			}, 0.45);

			expect(simulatedReleaseSilence).to.equal(true);
			expect(countImmediatelyAfterRelease).to.equal(0);
			expect(releaseSilenceTimes).to.have.lengthOf(1);
			expect(releaseSilenceTimes[0]).to.be.closeTo(0.3, 0.02);
		});

		it("handles re-entrant triggerAttack and dispose inside onsilence safely", async () => {
			const reentrantSilenceTimes: number[] = [];
			let triggeredSecondNote = false;

			await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.1,
						},
					},
					voice1: {
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.1,
						},
					},
					onsilence: () => {
						reentrantSilenceTimes.push(context.currentTime);
						if (!triggeredSecondNote) {
							triggeredSecondNote = true;
							duoSynth.triggerAttackRelease(
								"E4",
								0.05,
								context.currentTime
							);
						}
					},
				}).toDestination();
				duoSynth.triggerAttackRelease("C4", 0.05, 0);
			}, 0.5);

			expect(reentrantSilenceTimes).to.have.lengthOf(2);
			expect(reentrantSilenceTimes[0]).to.be.closeTo(0.15, 0.02);
			expect(reentrantSilenceTimes[1]).to.be.closeTo(0.3, 0.02);

			const disposeSilenceTimes: number[] = [];
			let disposedAfterSilence = false;

			await Offline((context) => {
				const duoSynth = new DuoSynth({
					voice0: {
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.1,
						},
					},
					voice1: {
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.1,
						},
					},
					onsilence: () => {
						disposeSilenceTimes.push(context.currentTime);
						duoSynth.dispose();
						disposedAfterSilence = duoSynth.disposed;
					},
				}).toDestination();
				duoSynth.triggerAttackRelease("C4", 0.05, 0);
				duoSynth.triggerAttackRelease("E4", 0.05, 0.25);
			}, 0.5);

			expect(disposedAfterSilence).to.equal(true);
			expect(disposeSilenceTimes).to.have.lengthOf(1);
			expect(disposeSilenceTimes[0]).to.be.closeTo(0.15, 0.02);
		});

		it("works across all OmniOscillator types and mid-note oscillator type changes", async () => {
			const oscillatorOptions: Array<
				RecursivePartial<OmniOscillatorSynthOptions>
			> = [
				{ type: "sine" },
				{ type: "amsine" },
				{ type: "fmsine" },
				{ type: "fatsawtooth" },
				{ type: "pulse" },
				{ type: "pwm" },
			];

			for (const oscillator of oscillatorOptions) {
				const silenceTimes: number[] = [];
				let countMidTail = -1;

				await Offline((context) => {
					const duoSynth = new DuoSynth({
						voice0: {
							oscillator,
							envelope: {
								attack: 0.01,
								decay: 0.01,
								sustain: 0.8,
								release: 0.05,
							},
						},
						voice1: {
							oscillator,
							envelope: {
								attack: 0.01,
								decay: 0.01,
								sustain: 0.8,
								release: 0.15,
							},
						},
						onsilence: () => {
							silenceTimes.push(context.currentTime);
						},
					}).toDestination();
					duoSynth.triggerAttackRelease("C4", 0.05, 0);
					return atTime(0.13, () => {
						countMidTail = silenceTimes.length;
					});
				}, 0.35);

				expect(countMidTail, `type=${oscillator.type}`).to.equal(0);
				expect(
					silenceTimes,
					`type=${oscillator.type}`
				).to.have.lengthOf(1);
				expect(
					silenceTimes[0],
					`type=${oscillator.type}`
				).to.be.closeTo(0.2, 0.02);
			}

			const switchSilenceTimes: number[] = [];
			let countAfterVoice0DuringSwitch = -1;

			await Offline((context) => {
				simulateLookAhead(context, 0.1);
				const duoSynth = new DuoSynth({
					voice0: {
						oscillator: { type: "sawtooth" },
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.05,
						},
					},
					voice1: {
						oscillator: { type: "sine" },
						envelope: {
							attack: 0.005,
							decay: 0.005,
							sustain: 0.8,
							release: 0.2,
						},
					},
					onsilence: () => {
						switchSilenceTimes.push(context.currentTime);
					},
				}).toDestination();
				duoSynth.triggerAttackRelease("C4", 0.05, 0.1);
				return [
					atCurrentTime(context, 0.15, () => {
						duoSynth.voice1.oscillator.type = "fmsine";
					}),
					atCurrentTime(context, 0.22, () => {
						countAfterVoice0DuringSwitch =
							switchSilenceTimes.length;
					}),
				];
			}, 0.55);

			expect(countAfterVoice0DuringSwitch).to.equal(0);
			expect(switchSilenceTimes).to.have.lengthOf(1);
			expect(switchSilenceTimes[0]).to.be.closeTo(0.35, 0.02);
		});
	});
});
