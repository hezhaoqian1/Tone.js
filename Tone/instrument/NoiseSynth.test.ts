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

		it("stops the underlying noise source on early release when sustain is 0", async () => {
			const onstopTimes: number[] = [];
			const buffer = await Offline(
				(context) => {
					const synth = new NoiseSynth({
						envelope: {
							attack: 0.01,
							decay: 0.4,
							sustain: 0,
							release: 0.01,
						},
					}).toDestination();
					const activeSources = (
						synth.noise as unknown as {
							_activeSources: Set<unknown>;
						}
					)._activeSources;
					synth.noise.onstop = () => {
						onstopTimes.push(context.currentTime);
					};
					synth.triggerAttackRelease(0.05, 0);
					return atTime(0.1, () => {
						expect(activeSources.size).to.equal(0);
					});
				},
				0.5,
				1,
				44100
			);
			let maxActiveSample = 0;
			buffer.forEachBetween(
				(sample) => {
					maxActiveSample = Math.max(
						maxActiveSample,
						Math.abs(sample)
					);
				},
				0.01,
				0.045
			);
			expect(maxActiveSample).to.be.greaterThan(0.01);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.08,
				0.48
			);
			expect(onstopTimes.length).to.equal(1);
			expect(onstopTimes[0]).to.be.closeTo(0.06, 0.02);

			const retriggerStopTimes: number[] = [];
			await Offline(
				(context) => {
					const synth = new NoiseSynth({
						envelope: {
							attack: 0.01,
							decay: 0.4,
							sustain: 0,
							release: 0.01,
						},
					}).toDestination();
					const activeSources = (
						synth.noise as unknown as {
							_activeSources: Set<unknown>;
						}
					)._activeSources;
					synth.noise.onstop = () => {
						retriggerStopTimes.push(context.currentTime);
					};
					synth.triggerAttackRelease(0.05, 0);
					synth.triggerAttackRelease(0.05, 0.1);
					return [
						atTime(0.12, () => {
							expect(activeSources.size).to.equal(1);
						}),
						atTime(0.2, () => {
							expect(activeSources.size).to.equal(0);
						}),
					];
				},
				0.6,
				1,
				44100
			);
			expect(retriggerStopTimes.length).to.equal(2);
			expect(retriggerStopTimes[0]).to.be.closeTo(0.06, 0.02);
			expect(retriggerStopTimes[1]).to.be.closeTo(0.16, 0.02);
		});

		it("stays audible across overlapping triggerAttack calls when noise.fadeIn exceeds the first note duration and sustain is 0", async () => {
			const onstopTimes: number[] = [];
			const buffer = await Offline(
				(context) => {
					const synth = new NoiseSynth({
						envelope: {
							attack: 0.01,
							decay: 0.09,
							sustain: 0,
						},
						noise: {
							fadeIn: 0.15,
						},
					}).toDestination();
					const activeSources = (
						synth.noise as unknown as {
							_activeSources: Set<unknown>;
						}
					)._activeSources;
					synth.noise.onstop = () => {
						onstopTimes.push(context.currentTime);
					};
					synth.triggerAttack(0);
					synth.triggerAttack(0.05);
					return atTime(0.18, () => {
						expect(activeSources.size).to.equal(0);
					});
				},
				0.25,
				1,
				44100
			);
			let maxAfterFirstStop = 0;
			buffer.forEachBetween(
				(sample) => {
					maxAfterFirstStop = Math.max(
						maxAfterFirstStop,
						Math.abs(sample)
					);
				},
				0.102,
				0.14
			);
			expect(maxAfterFirstStop).to.be.greaterThan(0.01);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.17,
				0.23
			);
			expect(onstopTimes.length).to.equal(1);
			expect(onstopTimes[0]).to.be.closeTo(0.15, 0.02);
		});
	});
});
