import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { InstrumentTest } from "../../test/helper/InstrumentTests.js";
import { MonophonicTest } from "../../test/helper/MonophonicTests.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { Frequency } from "../core/type/Frequency.js";
import { Seconds, Time } from "../core/type/Units.js";
import { Synth } from "./Synth.js";

describe("Synth", () => {
	BasicTests(Synth);
	InstrumentTest(Synth, "C4");
	MonophonicTest(Synth, "C4");

	it("matches a file basic", () => {
		return CompareToFile(
			() => {
				const synth = new Synth().toDestination();
				synth.triggerAttackRelease("C4", 0.1, 0.05);
			},
			"synth_basic.wav",
			0.3
		);
	});

	it("matches a file melody", () => {
		return CompareToFile(
			() => {
				const synth = new Synth().toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("E4", 0.1, 0.5);
				synth.triggerAttackRelease("G4", 0.5, 0.3);
				synth.triggerAttackRelease("B4", 0.5, 0.5, 0.2);
			},
			"synth_melody.wav",
			0.3
		);
	});

	context("API", () => {
		it("can get and set oscillator attributes", () => {
			const simple = new Synth();
			simple.oscillator.type = "triangle";
			expect(simple.oscillator.type).to.equal("triangle");
			simple.dispose();
		});

		it("can get and set envelope attributes", () => {
			const simple = new Synth();
			simple.envelope.attack = 0.24;
			expect(simple.envelope.attack).to.equal(0.24);
			simple.dispose();
		});

		it("can be constructed with an options object", () => {
			const simple = new Synth({
				envelope: {
					sustain: 0.3,
				},
				oscillator: {
					type: "sine",
				},
				volume: -5,
			});
			expect(simple.envelope.sustain).to.equal(0.3);
			expect(simple.oscillator.type).to.equal("sine");
			expect(simple.volume.value).to.be.closeTo(-5, 0.1);
			simple.dispose();
		});

		it("can get/set attributes", () => {
			const simple = new Synth();
			simple.set({
				envelope: {
					decay: 0.24,
				},
			});
			expect(simple.get().envelope.decay).to.equal(0.24);
			simple.dispose();
		});

		it("can get does not include omitted oscillator attributes", () => {
			const simple = new Synth();
			expect(simple.get().oscillator).to.not.have.key("frequency");
			expect(simple.get().oscillator).to.not.have.key("detune");
			expect(Object.keys(simple.get().oscillator)).to.include("type");
			simple.dispose();
		});

		it("can be trigged with a Tone.Frequency", async () => {
			const buffer = await Offline(() => {
				const synth = new Synth().toDestination();
				synth.triggerAttack(Frequency("C4"), 0);
			});
			expect(buffer.isSilent()).to.be.false;
		});

		it("is silent after triggerAttack if sustain is 0", async () => {
			const buffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0.1,
						decay: 0.1,
						sustain: 0,
					},
				}).toDestination();
				synth.triggerAttack("C4", 0);
			}, 0.5);
			expect(buffer.getTimeOfLastSound()).to.be.closeTo(0.2, 0.01);
		});
	});

	context("Transport sync", () => {
		it("is silent until the transport is started", async () => {
			const buffer = await Offline(({ transport }) => {
				const synth = new Synth().sync().toDestination();
				synth.triggerAttackRelease("C4", 0.5);
				transport.start(0.5);
			}, 1);
			expect(buffer.getTimeOfFirstSound()).is.closeTo(0.5, 0.1);
		});

		it("stops when the transport is stopped", async () => {
			const buffer = await Offline(({ transport }) => {
				const synth = new Synth({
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
				const synth = new Synth({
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
				const synth = new Synth({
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

		it("returns this from synced triggerAttack/triggerRelease and schedules triggerAttackRelease on Transport ticks", async () => {
			// 1. Chaining synced triggerAttack -> triggerRelease
			const chainBuf = await Offline(({ transport }) => {
				const synth = new Synth({
					envelope: { release: 0.01 },
				})
					.toDestination()
					.sync();
				const afterAttack = synth.triggerAttack("C4", 0);
				expect(afterAttack === synth).to.be.true;
				const afterRelease = afterAttack.triggerRelease("8n");
				expect(afterRelease === synth).to.be.true;
				transport.start(0);
			}, 0.5);
			expect(chainBuf.getRmsAtTime(0.1)).to.be.greaterThan(0.05);
			expect(chainBuf.getRmsAtTime(0.35)).to.equal(0);

			// 2. Omitted time at currentTime > 0 resolves to Transport tick 0, not AudioContext currentTime
			const omittedBuf = await Offline(({ transport }) => {
				const synth = new Synth({
					envelope: { release: 0.01 },
				})
					.toDestination()
					.sync();
				return atTime(0.2, () => {
					synth.triggerAttackRelease("C4", "8n");
					transport.start(0.25);
				});
			}, 0.65);
			expect(omittedBuf.getTimeOfFirstSound()).to.be.closeTo(0.25, 0.02);
			expect(omittedBuf.getRmsAtTime(0.55)).to.equal(0);

			// 3. Quantized "@4n" with delayed Transport start aligns to Transport grid (0.2 + 0.5 = 0.7s, not 0.9s)
			const quantBuf = await Offline(({ transport }) => {
				const synth = new Synth({
					envelope: { release: 0.01 },
				})
					.toDestination()
					.sync();
				transport.start(0.2);
				return atTime(0.3, () => {
					synth.triggerAttackRelease("C4", "16n", "@4n");
				});
			}, 1.0);
			expect(quantBuf.getTimeOfFirstSound()).to.be.closeTo(0.7, 0.02);

			// 4. Scheduling musical triggerAttackRelease at 0 BPM then raising BPM to 120
			const zeroBpmBuf = await Offline(({ transport }) => {
				transport.bpm.value = 0;
				const synth = new Synth({
					envelope: { release: 0.01 },
				})
					.toDestination()
					.sync();
				synth.triggerAttackRelease("C4", "4n", "4n");
				transport.bpm.value = 120;
				transport.start(0);
			}, 1.2);
			expect(zeroBpmBuf.getRmsAtTime(0.25)).to.equal(0);
			expect(zeroBpmBuf.getRmsAtTime(0.7)).to.be.greaterThan(0.05);
			expect(zeroBpmBuf.getRmsAtTime(1.1)).to.equal(0);
		});

		it("snaps floating-point rounding drift on synced release ticks to exact integer boundaries", async () => {
			// 1. With swing = 1 at default 120 BPM / 192 PPQ, 0.15 + 0.35 = 0.5s
			//    must land on downbeat tick 192 (0 swing) instead of swung bucket 191 (+2.727ms).
			const swungReleaseTimes: number[] = [];
			await Offline(({ transport }) => {
				transport.swing = 1;
				const synth = new Synth({
					envelope: { release: 0.01 },
				}).toDestination();
				const origTriggerRelease = synth.envelope.triggerRelease.bind(
					synth.envelope
				);
				synth.envelope.triggerRelease = (time) => {
					swungReleaseTimes.push(synth.toSeconds(time));
					return origTriggerRelease(time);
				};
				synth.sync();
				synth.triggerAttackRelease("C4", 0.35, 0.15);
				transport.start(0);
			}, 0.6);
			expect(swungReleaseTimes).to.have.lengthOf(1);
			expect(swungReleaseTimes[0]).to.be.closeTo(0.5, 1e-6);

			// 2. Freezing BPM to 0 at 0.499s (after tick 191 at 0.4974s, before beat 1 at 0.5s)
			//    must not prematurely release the note while Transport is frozen before tick 192.
			const frozenReleaseTimes: number[] = [];
			const frozenBuf = await Offline(({ transport }) => {
				const synth = new Synth({
					envelope: { release: 0.01 },
				})
					.toDestination()
					.sync();
				const origTriggerRelease = synth.envelope.triggerRelease.bind(
					synth.envelope
				);
				synth.envelope.triggerRelease = (time) => {
					frozenReleaseTimes.push(synth.toSeconds(time));
					return origTriggerRelease(time);
				};
				synth.triggerAttackRelease("C4", 0.35, 0.15);
				transport.start(0);
				return atTime(0.499, () => {
					transport.bpm.value = 0;
				});
			}, 0.7);
			expect(frozenReleaseTimes).to.have.lengthOf(0);
			expect(frozenBuf.getRmsAtTime(0.6)).to.be.greaterThan(0.05);

			// 3. Exact integer sums (0.3 + 0.7 = 1.0s -> tick 384; PPQ=100 "4t" + {"4t": 2} -> tick 200)
			//    snap to exact integers, while non-integer fractional release ticks (including at huge
			//    tick counts) are preserved without snapping.
			const scheduledReleaseTicks: number[] = [];
			await Offline(({ transport }) => {
				const synth = new Synth().toDestination().sync();
				const syncedTriggerRelease = synth.triggerRelease.bind(synth);
				synth.triggerRelease = (time) => {
					scheduledReleaseTicks.push(transport.toTicks(time));
					return syncedTriggerRelease(time);
				};
				synth.triggerAttackRelease("C4", 0.7, 0.3);
				synth.triggerAttackRelease("C4", "0.5i", 0);
				synth.triggerAttackRelease("C4", "0.5i", "1000000000000i");
				transport.PPQ = 100;
				synth.triggerAttackRelease("C4", { "4t": 2 }, "4t");
			}, 0.05);
			expect(scheduledReleaseTicks).to.deep.equal([
				384, 0.5, 1000000000000.5, 200,
			]);
		});
	});

	context("Portamento", () => {
		it("can play notes with a portamento", async () => {
			const buffer = await Offline(() => {
				const synth = new Synth({
					portamento: 0.1,
				});
				expect(synth.portamento).to.equal(0.1);
				synth.frequency.toDestination();
				synth.triggerAttack(440, 0);
				synth.triggerAttack(880, 0.1);
			}, 0.2);
			buffer.forEach((val, time) => {
				if (time < 0.1) {
					expect(val).to.be.closeTo(440, 1);
				} else if (time < 0.2) {
					expect(val).to.within(440, 880);
				} else {
					expect(val).to.be.closeTo(880, 1);
				}
			});
		});

		it("does not glide the first note when attack is 0", async () => {
			const c5 = Frequency("C5").toFrequency();
			const buffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0,
					},
					portamento: 0.2,
				});
				synth.frequency.toDestination();
				synth.triggerAttack("C5", 0);
			}, 0.25);
			buffer.forEach((val) => {
				expect(val).to.be.closeTo(c5, 1);
			});
		});

		it("does not glide a note triggered from silence after release when attack is 0", async () => {
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();
			const buffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: 0.2,
				});
				synth.frequency.toDestination();
				synth.triggerAttackRelease("C4", 0.05, 0);
				synth.triggerAttack("C5", 0.2);
			}, 0.45);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.195
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.205,
				0.45
			);
		});

		it("still glides legato notes when attack is 0", async () => {
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();
			const midFreq = Math.sqrt(c4 * c5);
			const buffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: 0.2,
				});
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("C5", 0.1);
			}, 0.35);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.095
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.within(c4 - 1, c5 + 1);
				},
				0.1,
				0.3
			);
			expect(Number(buffer.getValueAtTime(0.2))).to.be.closeTo(
				midFreq,
				5
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.305,
				0.35
			);
		});

		it("preserves portamento behavior when attack is greater than 0", async () => {
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();
			const g5 = Frequency("G5").toFrequency();
			const midFreq = Math.sqrt(c4 * c5);
			const buffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0.02,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: 0.2,
				});
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttackRelease("C5", 0.25, 0.1);
				synth.triggerAttack("G5", 0.5);
			}, 0.75);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.095
			);
			expect(Number(buffer.getValueAtTime(0.2))).to.be.closeTo(
				midFreq,
				5
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.305,
				0.495
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(g5, 1);
				},
				0.505,
				0.75
			);
		});

		it("cancels a pending portamento ramp when snapping a new note from silence", async () => {
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();
			const g3 = Frequency("G3").toFrequency();
			const expectedAt015 = c4 * Math.pow(c5 / c4, (0.15 - 0.05) / 0.5);
			const expectedAt024 = c4 * Math.pow(c5 / c4, (0.24 - 0.05) / 0.5);
			let synth!: Synth;
			const buffer = await Offline(() => {
				synth = new Synth({
					envelope: {
						attack: 0.01,
						decay: 0.01,
						release: 0.05,
						sustain: 1,
					},
					portamento: 0.5,
				});
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttackRelease("C5", 0.1, 0.05);
				synth.triggerAttack("G3", 0.25);
			}, 0.75);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.045
			);
			expect(Number(buffer.getValueAtTime(0.15))).to.be.closeTo(
				expectedAt015,
				2
			);
			expect(Number(buffer.getValueAtTime(0.24))).to.be.closeTo(
				expectedAt024,
				2
			);
			expect(synth.frequency.getValueAtTime(0.15)).to.be.closeTo(
				expectedAt015,
				0.5
			);
			expect(synth.frequency.getValueAtTime(0.24)).to.be.closeTo(
				expectedAt024,
				0.5
			);
			expect(synth.frequency.getValueAtTime(0.25)).to.be.closeTo(g3, 0.1);
			expect(synth.frequency.getValueAtTime(0.4)).to.be.closeTo(g3, 0.1);
			expect(synth.frequency.getValueAtTime(0.55)).to.be.closeTo(g3, 0.1);
			expect(synth.frequency.getValueAtTime(0.7)).to.be.closeTo(g3, 0.1);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(g3, 1);
				},
				0.255,
				0.7
			);
		});

		it("glides monotonically to the latest note on rapid legato retrigger", async () => {
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();
			const g3 = Frequency("G3").toFrequency();
			const pivotAt010 = c4 * Math.pow(c5 / c4, (0.1 - 0.05) / 0.4);
			const expectedAt030 =
				pivotAt010 * Math.pow(g3 / pivotAt010, (0.3 - 0.1) / 0.4);
			const expectedAt045 =
				pivotAt010 * Math.pow(g3 / pivotAt010, (0.45 - 0.1) / 0.4);
			let synth!: Synth;
			const buffer = await Offline(() => {
				synth = new Synth({
					envelope: {
						attack: 0.01,
						decay: 0.01,
						release: 0.05,
						sustain: 1,
					},
					portamento: 0.4,
				});
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("C5", 0.05);
				synth.triggerAttack("G3", 0.1);
			}, 0.6);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.045
			);
			expect(Number(buffer.getValueAtTime(0.1))).to.be.closeTo(
				pivotAt010,
				2
			);
			let prev = pivotAt010 + 1;
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.at.most(prev + 1e-3);
					expect(val).to.be.within(g3 - 1, pivotAt010 + 1);
					prev = val;
				},
				0.105,
				0.5
			);
			expect(Number(buffer.getValueAtTime(0.3))).to.be.closeTo(
				expectedAt030,
				2
			);
			expect(Number(buffer.getValueAtTime(0.45))).to.be.closeTo(
				expectedAt045,
				2
			);
			expect(synth.frequency.getValueAtTime(0.45)).to.be.closeTo(
				expectedAt045,
				0.5
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(g3, 1);
				},
				0.505,
				0.6
			);
		});

		it("supports musical notation portamento values on legato notes and snaps from silence", async () => {
			const asPortamento = (value: Time): Seconds =>
				value as unknown as Seconds;
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();
			const g5 = Frequency("G5").toFrequency();
			const midFreq = Math.sqrt(c4 * c5);

			// At default 120 BPM, "8n" = 0.25s
			const eighthBuffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0.01,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: asPortamento("8n"),
				});
				expect(synth.portamento).to.equal("8n");
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttackRelease("C5", 0.3, 0.1);
				synth.triggerAttack("G5", 0.55);
			}, 0.85);
			eighthBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.095
			);
			eighthBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.within(c4 - 1, c5 + 1);
				},
				0.1,
				0.35
			);
			expect(Number(eighthBuffer.getValueAtTime(0.225))).to.be.closeTo(
				midFreq,
				5
			);
			eighthBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.355,
				0.545
			);
			eighthBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(g5, 1);
				},
				0.555,
				0.85
			);

			// At default 120 BPM, "16n" = 0.125s
			const sixteenthBuffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0.01,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
				});
				synth.portamento = asPortamento("16n");
				expect(synth.portamento).to.equal("16n");
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("C5", 0.1);
			}, 0.3);
			sixteenthBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.095
			);
			sixteenthBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.within(c4 - 1, c5 + 1);
				},
				0.1,
				0.225
			);
			expect(
				Number(sixteenthBuffer.getValueAtTime(0.1625))
			).to.be.closeTo(midFreq, 5);
			sixteenthBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.23,
				0.3
			);
		});

		it("supports TimeObject and string seconds portamento values on legato notes", async () => {
			const asPortamento = (value: Time): Seconds =>
				value as unknown as Seconds;
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();
			const midFreq = Math.sqrt(c4 * c5);

			// TimeObject { "16n": 1 } = 0.125s at 120 BPM
			const objectBuffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0.01,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: asPortamento({ "16n": 1 }),
				});
				expect(JSON.stringify(synth.portamento)).to.equal('{"16n":1}');
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("C5", 0.1);
			}, 0.3);
			objectBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.095
			);
			objectBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.within(c4 - 1, c5 + 1);
				},
				0.1,
				0.225
			);
			expect(Number(objectBuffer.getValueAtTime(0.1625))).to.be.closeTo(
				midFreq,
				5
			);
			objectBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.23,
				0.3
			);

			// String seconds "0.2s" = 0.2s
			const stringSecondsBuffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0.01,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: asPortamento("0.2s"),
				});
				expect(synth.portamento).to.equal("0.2s");
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("C5", 0.1);
			}, 0.35);
			stringSecondsBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.095
			);
			stringSecondsBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.within(c4 - 1, c5 + 1);
				},
				0.1,
				0.3
			);
			expect(
				Number(stringSecondsBuffer.getValueAtTime(0.2))
			).to.be.closeTo(midFreq, 5);
			stringSecondsBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.305,
				0.35
			);
		});

		it("updates musical portamento duration when tempo changes", async () => {
			const asPortamento = (value: Time): Seconds =>
				value as unknown as Seconds;
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();
			const midFreq = Math.sqrt(c4 * c5);
			const buffer = await Offline(({ transport }) => {
				const synth = new Synth({
					envelope: {
						attack: 0.01,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: asPortamento("8n"),
				});
				synth.frequency.toDestination();
				// At 120 BPM, "8n" = 0.25s -> glide 0.1..0.35 (midpoint 0.225)
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("C5", 0.1);
				// At 240 BPM, "8n" = 0.125s -> glide 0.45..0.575 (midpoint 0.5125)
				return atTime(0.4, () => {
					transport.bpm.value = 240;
					synth.triggerAttack("C4", 0.45);
				});
			}, 0.7);
			expect(Number(buffer.getValueAtTime(0.225))).to.be.closeTo(
				midFreq,
				5
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.355,
				0.445
			);
			expect(Number(buffer.getValueAtTime(0.5125))).to.be.closeTo(
				midFreq,
				5
			);
			buffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0.58,
				0.7
			);
		});

		it("snaps immediately when portamento is zero-duration string or non-finite at 0 BPM", async () => {
			const asPortamento = (value: Time): Seconds =>
				value as unknown as Seconds;
			const c4 = Frequency("C4").toFrequency();
			const c5 = Frequency("C5").toFrequency();

			const zeroStringBuffer = await Offline(() => {
				const synth = new Synth({
					envelope: {
						attack: 0.01,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: asPortamento("0s"),
				});
				expect(synth.portamento).to.equal("0s");
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("C5", 0.1);
			}, 0.3);
			zeroStringBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.095
			);
			zeroStringBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.105,
				0.3
			);

			const zeroBpmBuffer = await Offline(({ transport }) => {
				transport.bpm.value = 0;
				const synth = new Synth({
					envelope: {
						attack: 0.01,
						decay: 0,
						release: 0.05,
						sustain: 1,
					},
					portamento: asPortamento("16n"),
				});
				synth.frequency.toDestination();
				synth.triggerAttack("C4", 0);
				synth.triggerAttack("C5", 0.1);
			}, 0.3);
			zeroBpmBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c4, 1);
				},
				0,
				0.095
			);
			zeroBpmBuffer.forEachBetween(
				(val) => {
					expect(val).to.be.closeTo(c5, 1);
				},
				0.105,
				0.3
			);
		});
	});
});
