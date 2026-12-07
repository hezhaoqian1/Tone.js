import { expect, use } from "chai";
import sinon from "sinon";
import sinonChai from "sinon-chai";
use(sinonChai);

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { Offline } from "../../../test/helper/Offline.js";
import { OscillatorTests } from "../../../test/helper/OscillatorTests.js";
import { OutputAudio } from "../../../test/helper/OutputAudio.js";
import { SourceTests } from "../../../test/helper/SourceTests.js";
import { Context } from "../../core/context/Context.js";
import { OfflineContext } from "../../core/context/OfflineContext.js";
import { Signal } from "../../signal/Signal.js";
import { Oscillator } from "./Oscillator.js";
import {
	ToneOscillatorConstructorOptions,
	ToneOscillatorType,
} from "./OscillatorInterface.js";
import { ToneOscillatorNode } from "./ToneOscillatorNode.js";

describe("Oscillator", () => {
	// run the common tests
	BasicTests(Oscillator);
	SourceTests(Oscillator);
	OscillatorTests(Oscillator);

	afterEach(() => {
		sinon.restore();
	});

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const osc = new Oscillator().toDestination();
				osc.type = "square";
				osc.start(0).stop(0.2);
			},
			"oscillator.wav",
			0.1
		);
	});

	it("cleans up connections after stopping", async () => {
		const SignalPrototype = Signal.prototype;
		const connectSpy = sinon.spy(SignalPrototype, "connect");
		const disconnectSpy = sinon.spy(SignalPrototype, "disconnect");
		await new Promise<void>((done) => {
			const osc = new Oscillator({
				onstop: () => done(),
			}).toDestination();
			osc.start().stop("+0.05");

			// called with two connections: frequency and detune
			expect(connectSpy).to.have.been.callCount(2);
		});

		// called with two disconnections: frequency and detune
		expect(disconnectSpy).to.have.been.callCount(2);
	});

	context("Get/Set", () => {
		it("can be set with an options object", () => {
			const osc = new Oscillator();
			osc.set({
				detune: -21,
				frequency: 231,
				type: "square",
			});
			expect(osc.frequency.value).to.equal(231);
			expect(osc.detune.value).to.equal(-21);
			expect(osc.type).to.equal("square");
			osc.dispose();
		});

		it("can be get the values as an object", () => {
			const osc = new Oscillator(450, "square");
			expect(osc.get().frequency).to.equal(450);
			expect(osc.get().type).to.equal("square");
			osc.dispose();
		});
	});

	context("Phase Rotation", () => {
		it("can change the phase to 90", async () => {
			const buffer = await Offline(() => {
				const instance = new Oscillator({
					frequency: 1,
					phase: 90,
				});
				instance.toDestination();
				instance.start(0);
			}, 1);
			buffer.forEach((sample, time) => {
				if (time < 0.25) {
					expect(sample).to.be.within(-1, 0);
				} else if (time > 0.25 && time < 0.5) {
					expect(sample).to.be.within(0, 1);
				}
			});
		});

		it("can change the phase to -90", async () => {
			const buffer = await Offline(() => {
				const instance = new Oscillator({
					frequency: 1,
					phase: 270,
				});
				instance.toDestination();
				instance.start(0);
			}, 1);
			buffer.forEach((sample, time) => {
				if (time < 0.25) {
					expect(sample).to.be.within(0, 1);
				} else if (time > 0.25 && time < 0.5) {
					expect(sample).to.be.within(-1, 0);
				}
			});
		});
	});

	context("Periodic Wave Cache", () => {
		beforeEach(() => {
			// @ts-ignore
			Oscillator._periodicWaveCache = [];
		});

		it("can go past the cache max size of 100", () => {
			const osc = new Oscillator();
			for (let i = 0; i < 110; i++) {
				osc.phase = i;
			}
			// @ts-ignore
			expect(Oscillator._periodicWaveCache.length).to.equal(100);
			osc.dispose();
		});

		it("caches periodic waves by sample rate", () => {
			const createWave = sinon.spy(
				OfflineContext.prototype,
				"createPeriodicWave"
			);
			const context44k = new OfflineContext(1, 0.01, 44100);
			const context48k = new OfflineContext(1, 0.01, 48000);

			const osc1 = new Oscillator({
				context: context44k,
				phase: 90,
			});
			const osc2 = new Oscillator({
				context: context44k,
				phase: 90,
			});
			expect(createWave).to.have.been.calledOnce;

			const osc3 = new Oscillator({
				context: context48k,
				phase: 90,
			});
			expect(createWave).to.have.been.calledTwice;

			const osc4 = new Oscillator({
				context: context48k,
				phase: 90,
			});
			expect(createWave).to.have.been.calledTwice;

			osc1.dispose();
			osc2.dispose();
			osc3.dispose();
			osc4.dispose();
			context44k.dispose();
			context48k.dispose();
		});

		it("caches custom waveforms by sample rate", () => {
			const createWave = sinon.spy(
				OfflineContext.prototype,
				"createPeriodicWave"
			);
			const context44k = new OfflineContext(1, 0.01, 44100);
			const context48k = new OfflineContext(1, 0.01, 48000);

			const osc1 = new Oscillator({
				context: context44k,
				partials: [1, 2, 3],
				type: "custom",
			});
			const osc2 = new Oscillator({
				context: context44k,
				partials: [1, 2, 3],
				type: "custom",
			});
			expect(createWave).to.have.been.calledOnce;

			const osc3 = new Oscillator({
				context: context48k,
				partials: [1, 2, 3],
				type: "custom",
			});
			expect(createWave).to.have.been.calledTwice;

			const osc4 = new Oscillator({
				context: context48k,
				partials: [1, 2, 3],
				type: "custom",
			});
			expect(createWave).to.have.been.calledTwice;

			osc1.dispose();
			osc2.dispose();
			osc3.dispose();
			osc4.dispose();
			context44k.dispose();
			context48k.dispose();
		});

		it("preserves partialCount, partials, and waveform on custom periodic wave cache hit", async () => {
			const createWave = sinon.spy(
				OfflineContext.prototype,
				"createPeriodicWave"
			);
			const ctx = new OfflineContext(1, 0.01, 44100);
			let osc1: Oscillator | undefined;
			let osc2: Oscillator | undefined;
			let oscExplicit: Oscillator | undefined;
			try {
				osc1 = new Oscillator({
					context: ctx,
					partials: [1, 0.5, 0.25],
					type: "custom",
				});
				osc2 = new Oscillator({
					context: ctx,
					partials: [1, 0.5, 0.25],
					type: "custom",
				});
				expect(createWave.callCount).to.equal(1);
				expect(osc1.partialCount).to.equal(3);
				expect(osc1.partials).to.deep.equal([1, 0.5, 0.25]);
				expect(osc2.partialCount).to.equal(3);
				expect(osc2.partials).to.deep.equal([1, 0.5, 0.25]);

				const wave1 = await osc1.asArray(128);
				const wave2 = await osc2.asArray(128);
				let maxAmp2 = 0;
				let maxDiff = 0;
				for (let i = 0; i < wave1.length; i++) {
					maxAmp2 = Math.max(maxAmp2, Math.abs(wave2[i]));
					maxDiff = Math.max(maxDiff, Math.abs(wave1[i] - wave2[i]));
				}
				expect(maxAmp2).to.be.greaterThan(0.1);
				expect(maxDiff).to.be.lessThan(1e-6);

				osc2.type = "sine";
				expect(osc2.partialCount).to.equal(0);
				osc2.type = "custom";
				expect(osc2.partialCount).to.equal(3);
				expect(osc2.partials).to.deep.equal([1, 0.5, 0.25]);

				oscExplicit = new Oscillator({
					context: ctx,
					partialCount: 9,
					partials: [1, 0.5, 0.25],
					type: "custom",
				} as unknown as Partial<ToneOscillatorConstructorOptions>);
				expect(oscExplicit.partialCount).to.equal(3);
				expect(oscExplicit.partials).to.deep.equal([1, 0.5, 0.25]);
			} finally {
				osc1?.dispose();
				osc2?.dispose();
				oscExplicit?.dispose();
				ctx.dispose();
			}
		});

		it("updates partialCount when resizing custom partials onto a cached entry or empty partials", () => {
			const createWave = sinon.spy(
				OfflineContext.prototype,
				"createPeriodicWave"
			);
			const ctx = new OfflineContext(1, 0.01, 44100);
			let cachedEmpty: Oscillator | undefined;
			let cachedEmptyHit: Oscillator | undefined;
			let cachedTwo: Oscillator | undefined;
			let cachedFour: Oscillator | undefined;
			let osc: Oscillator | undefined;
			try {
				cachedEmpty = new Oscillator({
					context: ctx,
					partials: [],
					type: "custom",
				});
				cachedEmptyHit = new Oscillator({
					context: ctx,
					partials: [],
					type: "custom",
				});
				expect(createWave.callCount).to.equal(1);
				expect(cachedEmptyHit.partialCount).to.equal(0);
				expect(cachedEmptyHit.partials).to.deep.equal([]);

				cachedTwo = new Oscillator({
					context: ctx,
					partials: [1, 0.5],
					type: "custom",
				});
				cachedFour = new Oscillator({
					context: ctx,
					partials: [1, 0.5, 0, 0],
					type: "custom",
				});
				osc = new Oscillator({
					context: ctx,
					partials: [1, 0.5, 0.25],
					type: "custom",
				});
				expect(createWave.callCount).to.equal(4);

				osc.partialCount = 2;
				expect(createWave.callCount).to.equal(4);
				expect(osc.partialCount).to.equal(2);
				expect(osc.partials).to.deep.equal([1, 0.5]);

				osc.partialCount = 4;
				expect(createWave.callCount).to.equal(4);
				expect(osc.partialCount).to.equal(4);
				expect(osc.partials).to.deep.equal([1, 0.5, 0, 0]);

				osc.partialCount = 0;
				expect(createWave.callCount).to.equal(4);
				expect(osc.partialCount).to.equal(0);
				expect(osc.partials).to.deep.equal([]);
			} finally {
				cachedEmpty?.dispose();
				cachedEmptyHit?.dispose();
				cachedTwo?.dispose();
				cachedFour?.dispose();
				osc?.dispose();
				ctx.dispose();
			}
		});

		it("does not match non-custom cache entries for custom waveforms", () => {
			const createWave = sinon.spy(
				OfflineContext.prototype,
				"createPeriodicWave"
			);
			const ctx = new OfflineContext(1, 0.01, 44100);
			let sineOsc: Oscillator | undefined;
			let customOsc: Oscillator | undefined;
			try {
				sineOsc = new Oscillator({
					context: ctx,
					phase: 90,
					type: "sine",
				});
				expect(createWave.callCount).to.equal(1);
				expect(sineOsc.partialCount).to.equal(0);

				const customPartials = new Array<number>(2047).fill(0);
				customPartials[0] = 1;
				customOsc = new Oscillator({
					context: ctx,
					partials: customPartials,
					phase: 90,
					type: "custom",
				});
				expect(createWave.callCount).to.equal(2);
				expect(customOsc.partialCount).to.equal(2047);
				expect(customOsc.partials.length).to.equal(2047);
			} finally {
				sineOsc?.dispose();
				customOsc?.dispose();
				ctx.dispose();
			}
		});

		it("clones caller partials in constructor, setter, and cache so external mutation cannot poison the cache", async () => {
			const createWave = sinon.spy(
				OfflineContext.prototype,
				"createPeriodicWave"
			);
			const ctx = new OfflineContext(1, 0.01, 44100);
			let osc1: Oscillator | undefined;
			let oscMutated: Oscillator | undefined;
			let oscSame: Oscillator | undefined;
			let oscSet: Oscillator | undefined;
			let oscSetMutated: Oscillator | undefined;
			let oscEmpty: Oscillator | undefined;
			try {
				const ctorPartials = [1, 0.5];
				osc1 = new Oscillator({
					context: ctx,
					partials: ctorPartials,
					type: "custom",
				});
				expect(createWave.callCount).to.equal(1);

				ctorPartials[0] = 0;
				expect(osc1.partials).to.deep.equal([1, 0.5]);

				oscMutated = new Oscillator({
					context: ctx,
					partials: [0, 0.5],
					type: "custom",
				});
				expect(createWave.callCount).to.equal(2);
				expect(oscMutated.partialCount).to.equal(2);
				expect(oscMutated.partials).to.deep.equal([0, 0.5]);

				oscSame = new Oscillator({
					context: ctx,
					partials: [1, 0.5],
					type: "custom",
				});
				expect(createWave.callCount).to.equal(2);
				expect(oscSame.partialCount).to.equal(2);
				expect(oscSame.partials).to.deep.equal([1, 0.5]);

				const returnedPartials = oscSame.partials;
				returnedPartials[0] = 99;
				expect(oscSame.partials).to.deep.equal([1, 0.5]);

				const cacheEntries = (
					Oscillator as unknown as {
						_periodicWaveCache: Array<{ partials: number[] }>;
					}
				)._periodicWaveCache;
				const osc1Internal = (
					osc1 as unknown as { _partials: number[] }
				)._partials;
				const oscSameInternal = (
					oscSame as unknown as { _partials: number[] }
				)._partials;
				expect(osc1Internal === cacheEntries[0].partials).to.be.false;
				expect(oscSameInternal === cacheEntries[0].partials).to.be
					.false;
				expect(osc1Internal === oscSameInternal).to.be.false;

				const waveOrig = await oscSame.asArray(128);
				const waveMut = await oscMutated.asArray(128);
				let maxDiff = 0;
				for (let i = 0; i < waveOrig.length; i++) {
					maxDiff = Math.max(
						maxDiff,
						Math.abs(waveOrig[i] - waveMut[i])
					);
				}
				expect(maxDiff).to.be.greaterThan(0.1);

				const setterPartials = [1, 0.25];
				oscSet = new Oscillator({ context: ctx });
				oscSet.partials = setterPartials;
				const callsAfterSet = createWave.callCount;
				setterPartials[0] = 0;
				expect(oscSet.partials).to.deep.equal([1, 0.25]);

				oscSetMutated = new Oscillator({
					context: ctx,
					partials: [0, 0.25],
					type: "custom",
				});
				expect(createWave.callCount).to.equal(callsAfterSet + 1);
				expect(oscSetMutated.partials).to.deep.equal([0, 0.25]);

				const emptyPartials: number[] = [];
				oscEmpty = new Oscillator({ context: ctx });
				oscEmpty.partials = emptyPartials;
				emptyPartials.push(1, 0.5);
				oscEmpty.type = "custom";
				expect(oscEmpty.partialCount).to.equal(0);
				expect(oscEmpty.partials).to.deep.equal([]);
			} finally {
				osc1?.dispose();
				oscMutated?.dispose();
				oscSame?.dispose();
				oscSet?.dispose();
				oscSetMutated?.dispose();
				oscEmpty?.dispose();
				ctx.dispose();
			}
		});
	});

	context("Type", () => {
		it("can get and set the type", () => {
			const osc = new Oscillator({
				type: "sawtooth",
			});
			expect(osc.type).to.equal("sawtooth");
			osc.dispose();
		});

		it("can set the type after starting", () => {
			const osc = new Oscillator(110, "sawtooth10").start();
			expect(osc.type).to.equal("sawtooth10");
			osc.type = "sawtooth20";
			expect(osc.type).to.equal("sawtooth20");
			osc.dispose();
		});

		it("handles 4 basic types", () => {
			const osc = new Oscillator();
			const types: ToneOscillatorType[] = [
				"triangle",
				"sawtooth",
				"sine",
				"square",
			];
			for (const type of types) {
				osc.type = type;
				expect(osc.type).to.equal(type);
			}
			osc.dispose();
		});

		it("throws an error if invalid type is set", () => {
			const osc = new Oscillator();
			expect(() => {
				// @ts-ignore
				osc.type = "invalid";
			}).to.throw(Error);
			osc.dispose();
		});

		it("can set extended types", () => {
			const osc = new Oscillator();
			osc.type = "sine5";
			expect(osc.type).to.equal("sine5");
			osc.type = "triangle2";
			expect(osc.type).to.equal("triangle2");
			osc.dispose();
		});

		it("can get/set the baseType", () => {
			const osc = new Oscillator();
			osc.type = "sine5";
			expect(osc.baseType).to.equal("sine");
			osc.baseType = "triangle";
			expect(osc.type).to.equal("triangle5");
			expect(osc.partialCount).to.equal(5);
			osc.partialCount = 2;
			expect(osc.type).to.equal("triangle2");
			osc.baseType = "custom";
			expect(osc.type).to.equal("custom");
			osc.partials = [1, 2, 3];
			expect(osc.baseType).to.equal("custom");
			osc.baseType = "square";
			expect(osc.type).to.equal("square");
			osc.dispose();
		});
	});

	context("Partials", () => {
		it("can pass partials in the constructor", () => {
			const osc = new Oscillator({
				partials: [1, 0.3, 0.3],
				type: "custom",
			});
			expect(osc.type).to.equal("custom");
			expect(osc.partials[1]).to.equal(0.3);
			osc.dispose();
		});

		it("can set partials", () => {
			const osc = new Oscillator();
			osc.partials = [1, 0.2, 0.2, 0.2];
			expect(osc.type).to.equal("custom");
			expect(osc.partials[1]).to.equal(0.2);
			osc.dispose();
		});

		it("makes a sound with custom partials", () => {
			return OutputAudio(() => {
				const osc = new Oscillator().toDestination().start();
				osc.partials = [1, 0.2, 0.2, 0.2];
			});
		});

		it("outputs the partials of the given waveform", () => {
			const osc = new Oscillator();
			osc.type = "sine2";
			expect(osc.type).to.equal("sine2");
			expect(osc.partials.length).to.equal(2);
			expect(osc.partials).to.deep.equal([1, 1]);
			osc.dispose();
		});

		it("partialCount is 0 when set to max", () => {
			const osc = new Oscillator();
			expect(osc.partialCount).to.equal(0);
			osc.type = "square32";
			expect(osc.partialCount).to.equal(32);
			osc.type = "square";
			expect(osc.partialCount).to.equal(0);
			osc.dispose();
		});

		it("can pass in number of partials into constructor", () => {
			const osc = new Oscillator({
				partialCount: 3,
				type: "sine",
			});
			expect(osc.type).to.equal("sine3");
			expect(osc.partialCount).to.equal(3);
			osc.partialCount = 4;
			expect(osc.partialCount).to.equal(4);
			expect(osc.type).to.equal("sine4");
			osc.dispose();
		});
	});

	context("Synchronization", () => {
		it("can unsync the frequency from the Transport", async () => {
			const buffer = await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const osc = new Oscillator(2);
				osc.frequency.toDestination();
				osc.syncFrequency();
				transport.bpm.value = 240;
			});
			expect(buffer.value()).to.be.closeTo(4, 0.001);
		});

		it("can sync the frequency to the Transport", async () => {
			const buffer = await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const osc = new Oscillator(2);
				osc.frequency.toDestination();
				osc.syncFrequency();
				transport.bpm.value = 240;
				osc.unsyncFrequency();
			});
			expect(buffer.value()).to.be.closeTo(2, 0.001);
		});

		it("unsyncs frequency from Transport on dispose and is double-dispose safe", async () => {
			await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const osc = new Oscillator(2);
				osc.syncFrequency();
				expect(syncedSignals.length).to.equal(1);

				osc.dispose();
				expect(osc.disposed).to.be.true;
				expect(syncedSignals.length).to.equal(0);

				osc.dispose();
				expect(syncedSignals.length).to.equal(0);
			});
		});

		it("treats repeated syncFrequency and unsyncFrequency calls as idempotent", async () => {
			await Offline(({ transport }) => {
				const syncedSignals = (
					transport as unknown as {
						_syncedSignals: unknown[];
					}
				)._syncedSignals;
				const osc = new Oscillator(440);
				osc.syncFrequency();
				osc.syncFrequency();
				expect(syncedSignals.length).to.equal(1);
				osc.unsyncFrequency();
				osc.unsyncFrequency();
				expect(syncedSignals.length).to.equal(0);
				expect(osc.frequency.value).to.be.closeTo(440, 0.01);
				osc.dispose();
			}, 0.05);
		});
	});

	context("initialValue", () => {
		it("can get the initial value of a basic oscillator type", () => {
			const osc = new Oscillator(10, "sine");
			expect(osc.getInitialValue()).to.be.closeTo(0, 0.01);
			osc.dispose();
		});

		it("can get the initial value when the phase is rotated", () => {
			const osc = new Oscillator({
				phase: 90,
				type: "sine",
			});
			expect(osc.getInitialValue()).to.be.closeTo(-1, 0.01);
			osc.dispose();
		});

		it("can get the initial value of more complex types", () => {
			const osc = new Oscillator({
				partials: [0, 2, 4, 1, 3],
				phase: 145,
				type: "custom",
			});
			expect(osc.getInitialValue()).to.be.closeTo(-0.2, 0.05);
			osc.dispose();
		});

		it("returns 0 from getInitialValue for empty or all-zero custom partials", () => {
			const emptyOsc = new Oscillator({
				partials: [],
				type: "custom",
			});
			expect(emptyOsc.getInitialValue()).to.equal(0);
			emptyOsc.dispose();

			const zeroOsc = new Oscillator({
				partials: [0, 0, 0],
				phase: 90,
				type: "custom",
			});
			expect(zeroOsc.getInitialValue()).to.equal(0);
			zeroOsc.dispose();
		});
	});

	context("Multi-segment Scheduling & Disposal", () => {
		it("disposes all scheduled oscillator nodes and clears pending timeouts without throwing on tick", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			let osc: Oscillator | undefined;
			try {
				let fakeTime = 0;
				sinon.stub(ctx, "currentTime").get(() => fakeTime);
				sinon
					.stub(ctx, "now")
					.callsFake(() => fakeTime + ctx.lookAhead);

				const onstopSpy = sinon.spy();
				const timeoutMap = (
					ctx as unknown as {
						_timeoutMap: Map<number, unknown>;
					}
				)._timeoutMap;
				const initialTimeouts = timeoutMap.size;

				osc = new Oscillator({
					context: ctx,
					onstop: onstopSpy,
				});
				const oscInternal = osc as unknown as {
					_oscillator: ToneOscillatorNode | null;
				};

				osc.start(0).stop(0.2);
				const firstNode = oscInternal._oscillator;
				osc.start(0.3).stop(0.5);
				const secondNode = oscInternal._oscillator;

				expect(firstNode).to.not.be.null;
				expect(secondNode).to.not.be.null;
				expect(firstNode).to.not.equal(secondNode);
				expect(firstNode?.disposed).to.be.false;
				expect(secondNode?.disposed).to.be.false;
				expect(timeoutMap.size).to.equal(initialTimeouts + 2);

				osc.dispose();
				expect(osc.disposed).to.be.true;
				expect(firstNode?.disposed).to.be.true;
				expect(secondNode?.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);

				expect(() => {
					fakeTime = 0.35;
					ctx.emit("tick");
					fakeTime = 0.65;
					ctx.emit("tick");
				}).to.not.throw();
				expect(onstopSpy.called).to.be.false;

				osc.dispose();
				expect(osc.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);
			} finally {
				osc?.dispose();
				await ctx.close();
				ctx.dispose();
				sinon.restore();
			}
		});

		it("updates waveform type on all active scheduled oscillator nodes", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			let osc: Oscillator | undefined;
			try {
				sinon.stub(ctx, "currentTime").get(() => 0);
				sinon.stub(ctx, "now").callsFake(() => ctx.lookAhead);

				osc = new Oscillator({
					context: ctx,
					type: "sine",
				});
				const oscInternal = osc as unknown as {
					_oscillator: ToneOscillatorNode | null;
				};

				osc.start(0).stop(0.2);
				const firstNode = oscInternal._oscillator;
				osc.start(0.3).stop(0.5);
				const secondNode = oscInternal._oscillator;

				expect(firstNode).to.not.be.null;
				expect(secondNode).to.not.be.null;
				expect(firstNode).to.not.equal(secondNode);
				expect(firstNode?.type).to.equal("sine");
				expect(secondNode?.type).to.equal("sine");

				osc.type = "square";
				expect(firstNode?.type).to.equal("square");
				expect(secondNode?.type).to.equal("square");

				const firstWaveSpy = sinon.spy(
					firstNode as ToneOscillatorNode,
					"setPeriodicWave"
				);
				const secondWaveSpy = sinon.spy(
					secondNode as ToneOscillatorNode,
					"setPeriodicWave"
				);

				// uncached periodic wave
				osc.type = "sawtooth4";
				expect(firstWaveSpy.callCount).to.equal(1);
				expect(secondWaveSpy.callCount).to.equal(1);
				expect(firstNode?.type).to.equal("custom");
				expect(secondNode?.type).to.equal("custom");

				// switch back to basic type, then cached periodic wave
				osc.type = "square";
				expect(firstNode?.type).to.equal("square");
				expect(secondNode?.type).to.equal("square");
				osc.type = "sawtooth4";
				expect(firstWaveSpy.callCount).to.equal(2);
				expect(secondWaveSpy.callCount).to.equal(2);

				// phase rotation updates periodic wave on all active nodes
				osc.phase = 90;
				expect(firstWaveSpy.callCount).to.equal(3);
				expect(secondWaveSpy.callCount).to.equal(3);
			} finally {
				osc?.dispose();
				await ctx.close();
				ctx.dispose();
				sinon.restore();
			}
		});

		it("stops earlier segments without duplicate onstop callbacks on early stop", async () => {
			const onstopSpy = sinon.spy();
			const buffer = await Offline(() => {
				const osc = new Oscillator({
					frequency: 440,
					onstop: onstopSpy,
				}).toDestination();
				osc.start(0).stop(0.2).start(0.3).stop(0.5);
			}, 0.6);

			let maxFirstSegment = 0;
			buffer.forEachBetween(
				(sample) => {
					maxFirstSegment = Math.max(
						maxFirstSegment,
						Math.abs(sample)
					);
				},
				0.05,
				0.15
			);
			expect(maxFirstSegment).to.be.greaterThan(0.5);

			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.22,
				0.28
			);

			let maxSecondSegment = 0;
			buffer.forEachBetween(
				(sample) => {
					maxSecondSegment = Math.max(
						maxSecondSegment,
						Math.abs(sample)
					);
				},
				0.35,
				0.45
			);
			expect(maxSecondSegment).to.be.greaterThan(0.5);

			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.52,
				0.58
			);
			expect(onstopSpy.callCount).to.equal(2);

			const earlyOnstopSpy = sinon.spy();
			const earlyStopBuffer = await Offline(() => {
				const osc = new Oscillator({
					frequency: 440,
					onstop: earlyOnstopSpy,
				}).toDestination();
				osc.start(0).stop(0.5).start(0.75);
				osc.stop(0.2);
			}, 0.9);

			let maxBeforeEarlyStop = 0;
			earlyStopBuffer.forEachBetween(
				(sample) => {
					maxBeforeEarlyStop = Math.max(
						maxBeforeEarlyStop,
						Math.abs(sample)
					);
				},
				0.05,
				0.15
			);
			expect(maxBeforeEarlyStop).to.be.greaterThan(0.5);

			earlyStopBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.22,
				0.88
			);
			expect(earlyOnstopSpy.callCount).to.equal(1);

			const midOnstopSpy = sinon.spy();
			const midStopBuffer = await Offline(() => {
				const osc = new Oscillator({
					frequency: 440,
					onstop: midOnstopSpy,
				}).toDestination();
				osc.start(0).stop(0.2).start(0.3).stop(0.5);
				osc.stop(0.25);
			}, 0.6);

			let maxBeforeMidStop = 0;
			midStopBuffer.forEachBetween(
				(sample) => {
					maxBeforeMidStop = Math.max(
						maxBeforeMidStop,
						Math.abs(sample)
					);
				},
				0.05,
				0.15
			);
			expect(maxBeforeMidStop).to.be.greaterThan(0.5);

			midStopBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.22,
				0.58
			);
			expect(midOnstopSpy.callCount).to.equal(1);
		});

		it("restarts the active segment and disposes future segments across multi-segment schedules", async () => {
			const firstOnstopTimes: number[] = [];
			const firstBuffer = await Offline((context) => {
				const osc = new Oscillator({
					frequency: 440,
					onstop: () => firstOnstopTimes.push(context.currentTime),
				}).toDestination();
				osc.start(0).stop(0.2).start(0.3).stop(0.5);
				osc.restart(0.1);
				osc.stop(0.6);
			}, 0.7);

			let maxBeforeOldStop = 0;
			firstBuffer.forEachBetween(
				(sample) => {
					maxBeforeOldStop = Math.max(
						maxBeforeOldStop,
						Math.abs(sample)
					);
				},
				0.05,
				0.15
			);
			expect(maxBeforeOldStop).to.be.greaterThan(0.5);

			let maxAcrossOldGap = 0;
			firstBuffer.forEachBetween(
				(sample) => {
					maxAcrossOldGap = Math.max(
						maxAcrossOldGap,
						Math.abs(sample)
					);
				},
				0.22,
				0.28
			);
			expect(maxAcrossOldGap).to.be.greaterThan(0.5);

			let maxAfterOldGap = 0;
			firstBuffer.forEachBetween(
				(sample) => {
					maxAfterOldGap = Math.max(maxAfterOldGap, Math.abs(sample));
				},
				0.35,
				0.55
			);
			expect(maxAfterOldGap).to.be.greaterThan(0.5);

			firstBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.62,
				0.68
			);
			expect(firstOnstopTimes.length).to.equal(1);
			expect(firstOnstopTimes[0]).to.be.closeTo(0.6, 0.02);

			const secondOnstopTimes: number[] = [];
			const secondBuffer = await Offline((context) => {
				const osc = new Oscillator({
					frequency: 440,
					onstop: () => secondOnstopTimes.push(context.currentTime),
				}).toDestination();
				osc.start(0).stop(0.5).start(0.75);
				osc.stop(0.2);
				osc.restart(0.1);
				osc.stop(0.4);
			}, 0.9);

			let maxSecondFirstPart = 0;
			secondBuffer.forEachBetween(
				(sample) => {
					maxSecondFirstPart = Math.max(
						maxSecondFirstPart,
						Math.abs(sample)
					);
				},
				0.05,
				0.15
			);
			expect(maxSecondFirstPart).to.be.greaterThan(0.5);

			let maxSecondExtended = 0;
			secondBuffer.forEachBetween(
				(sample) => {
					maxSecondExtended = Math.max(
						maxSecondExtended,
						Math.abs(sample)
					);
				},
				0.22,
				0.35
			);
			expect(maxSecondExtended).to.be.greaterThan(0.5);

			secondBuffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.42,
				0.85
			);
			expect(secondOnstopTimes.length).to.equal(1);
			expect(secondOnstopTimes[0]).to.be.closeTo(0.4, 0.02);
		});
	});
});
