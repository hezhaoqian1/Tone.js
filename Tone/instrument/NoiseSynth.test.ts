import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { InstrumentTest } from "../../test/helper/InstrumentTests.js";
import { atTime, Offline } from "../../test/helper/Offline.js";
import { NoiseSynth } from "./NoiseSynth.js";

describe("NoiseSynth", () => {
	BasicTests(NoiseSynth);

	InstrumentTest(NoiseSynth, undefined, {
		envelope: {
			decay: 0.1,
			release: 0.2,
			sustain: 0.5,
		},
	});

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const synth = new NoiseSynth({
					envelope: {
						attack: 0.01,
						decay: 0.4,
					},
				}).toDestination();
				synth.triggerAttack(0);
				synth.triggerAttack(0.3);
			},
			"noiseSynth.wav",
			4
		);
	});

	it("matches another file", () => {
		return CompareToFile(
			() => {
				const synth = new NoiseSynth({
					envelope: {
						attack: 0.01,
						decay: 0.4,
					},
				}).toDestination();
				synth.triggerAttackRelease(0.1, 0);
			},
			"noiseSynthRelease.wav",
			4
		);
	});

	context("API", () => {
		it("can get and set noise type", () => {
			const noiseSynth = new NoiseSynth();
			noiseSynth.noise.type = "pink";
			expect(noiseSynth.noise.type).to.equal("pink");
			noiseSynth.dispose();
		});

		it("can get and set envelope attributes", () => {
			const noiseSynth = new NoiseSynth();
			noiseSynth.envelope.attack = 0.24;
			expect(noiseSynth.envelope.attack).to.equal(0.24);
			noiseSynth.dispose();
		});

		it("can be constructed with an options object", () => {
			const noiseSynth = new NoiseSynth({
				envelope: {
					sustain: 0.3,
				},
			});
			expect(noiseSynth.envelope.sustain).to.equal(0.3);
			noiseSynth.dispose();
		});

		it("can get/set attributes", () => {
			const noiseSynth = new NoiseSynth();
			noiseSynth.set({
				envelope: {
					decay: 0.24,
				},
			});
			expect(noiseSynth.get().envelope.decay).to.equal(0.24);
			noiseSynth.dispose();
		});

		it("releases sustained notes on Transport stop, pause, and loopEnd when synced", async () => {
			const stopBuffer = await Offline(({ transport }) => {
				const synth = new NoiseSynth({
					envelope: {
						attack: 0.01,
						decay: 0.01,
						sustain: 0.8,
						release: 0.05,
					},
				})
					.toDestination()
					.sync();
				synth.triggerAttack(0);
				transport.start(0);
				transport.stop(0.15);
			}, 0.4);
			expect(stopBuffer.getRmsAtTime(0.08)).to.be.above(0.05);
			expect(stopBuffer.getRmsAtTime(0.3)).to.equal(0);

			const pauseBuffer = await Offline(({ transport }) => {
				const synth = new NoiseSynth({
					envelope: {
						attack: 0.01,
						decay: 0.01,
						sustain: 0.8,
						release: 0.05,
					},
				})
					.toDestination()
					.sync();
				synth.triggerAttack(0);
				transport.start(0);
				transport.pause(0.15);
			}, 0.4);
			expect(pauseBuffer.getRmsAtTime(0.08)).to.be.above(0.05);
			expect(pauseBuffer.getRmsAtTime(0.3)).to.equal(0);

			const loopBuffer = await Offline(({ transport }) => {
				const synth = new NoiseSynth({
					envelope: {
						attack: 0.01,
						decay: 0.01,
						sustain: 0.8,
						release: 0.05,
					},
				})
					.toDestination()
					.sync();
				synth.triggerAttack(0.02);
				transport.loop = true;
				transport.loopStart = 0.08;
				transport.loopEnd = 0.2;
				transport.start(0);
			}, 0.45);
			expect(loopBuffer.getRmsAtTime(0.12)).to.be.above(0.05);
			expect(loopBuffer.getRmsAtTime(0.35)).to.equal(0);
		});

		it("supports chaining and Transport-tick triggerAttackRelease when synced", async () => {
			// 1. Chaining + 0 BPM scheduling
			const zeroBpmBuf = await Offline(({ transport }) => {
				transport.bpm.value = 0;
				const synth = new NoiseSynth({
					envelope: {
						attack: 0.005,
						decay: 0.01,
						sustain: 0.8,
						release: 0.01,
					},
				})
					.toDestination()
					.sync();
				expect(synth.triggerAttack(0).triggerRelease("8n") === synth).to
					.be.true;
				synth.triggerAttackRelease("4n", "4n");
				transport.bpm.value = 120;
				transport.start(0);
			}, 1.2);
			expect(zeroBpmBuf.getRmsAtTime(0.1)).to.be.greaterThan(0.05);
			expect(zeroBpmBuf.getRmsAtTime(0.35)).to.equal(0);
			expect(zeroBpmBuf.getRmsAtTime(0.7)).to.be.greaterThan(0.05);
			expect(zeroBpmBuf.getRmsAtTime(1.1)).to.equal(0);

			// 2. Omitted time at currentTime > 0 resolves to Transport tick 0
			const omittedBuf = await Offline(({ transport }) => {
				const synth = new NoiseSynth({
					envelope: {
						attack: 0.005,
						decay: 0.01,
						sustain: 0.8,
						release: 0.01,
					},
				})
					.toDestination()
					.sync();
				return atTime(0.2, () => {
					synth.triggerAttackRelease("8n");
					transport.start(0.25);
				});
			}, 0.65);
			expect(omittedBuf.getTimeOfFirstSound()).to.be.closeTo(0.25, 0.02);
		});
	});
});
