import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { Gain } from "../../core/context/Gain.js";
import { OfflineContext } from "../../core/context/OfflineContext.js";
import { Signal } from "../../signal/Signal.js";
import { Oscillator } from "../../source/oscillator/Oscillator.js";
import { Merge } from "../channel/Merge.js";
import { BiquadFilter } from "./BiquadFilter.js";
import { Filter, FilterRollOff } from "./Filter.js";

describe("Filter", () => {
	BasicTests(Filter);

	context("Filtering", () => {
		it("can be constructed with a arguments", () => {
			const filter = new Filter(200, "highpass");
			expect(filter.frequency.value).to.be.closeTo(200, 0.001);
			expect(filter.type).to.equal("highpass");
			filter.dispose();
		});

		it("can be constructed with an object", () => {
			const filter = new Filter({
				frequency: 340,
				type: "bandpass",
			});
			expect(filter.frequency.value).to.be.closeTo(340, 0.001);
			expect(filter.type).to.equal("bandpass");
			filter.dispose();
		});

		it("can set/get values as an Object", () => {
			const filter = new Filter();
			const values = {
				Q: 2,
				frequency: 440,
				gain: -6,
				rolloff: -24 as FilterRollOff,
				type: "highpass" as BiquadFilterType,
			};
			filter.set(values);
			expect(filter.get()).to.include.keys([
				"type",
				"frequency",
				"rolloff",
				"Q",
				"gain",
			]);
			expect(filter.type).to.equal(values.type);
			expect(filter.frequency.value).to.equal(values.frequency);
			expect(filter.rolloff).to.equal(values.rolloff);
			expect(filter.Q.value).to.equal(values.Q);
			expect(filter.gain.value).to.be.closeTo(values.gain, 0.04);
			filter.dispose();
		});

		it("can get the frequency response curve", () => {
			const filter = new Filter();
			const curve = filter.getFrequencyResponse(32);
			expect(curve.length).to.equal(32);
			expect(curve[0]).be.closeTo(1, 0.01);
			expect(curve[5]).be.closeTo(0.5, 0.1);
			expect(curve[15]).be.closeTo(0, 0.01);
			expect(curve[31]).be.closeTo(0, 0.01);
			filter.dispose();
		});

		it("reaches 20Hz and 20kHz endpoints and handles len <= 1 in getFrequencyResponse", () => {
			const filter = new Filter({
				frequency: 20000,
				type: "peaking",
				Q: 10,
				gain: 6,
				rolloff: -24,
			});
			try {
				const expectedPeak = Math.pow(10, 12 / 20);
				for (const len of [2, 16, 128]) {
					const curve = filter.getFrequencyResponse(len);
					expect(curve.length).to.equal(len);
					expect(curve[0]).to.be.closeTo(1, 1e-3);
					expect(curve[len - 1]).to.be.closeTo(expectedPeak, 1e-3);
				}

				const single = filter.getFrequencyResponse(1);
				expect(single).to.be.instanceOf(Float32Array);
				expect(single.length).to.equal(1);
				expect(Number.isFinite(single[0])).to.be.true;
				expect(single[0]).to.be.closeTo(1, 1e-3);

				const empty = filter.getFrequencyResponse(0);
				expect(empty).to.be.instanceOf(Float32Array);
				expect(empty.length).to.equal(0);
			} finally {
				filter.dispose();
			}
		});

		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const filter = new Filter().toDestination();
				input.connect(filter);
			});
		});

		it("only accepts filter values -12, -24, -48 and -96", () => {
			const filter = new Filter();
			filter.rolloff = -12;
			expect(filter.rolloff).to.equal(-12);
			// @ts-ignore
			filter.rolloff = "-24";
			expect(filter.rolloff).to.equal(-24);
			filter.rolloff = -48;
			expect(filter.rolloff).to.equal(-48);
			filter.rolloff = -96;
			expect(filter.rolloff).to.equal(-96);
			expect(() => {
				// @ts-ignore
				filter.rolloff = -95;
			}).to.throw(Error);
			filter.dispose();
		});

		it("can set the basic filter types", () => {
			const filter = new Filter();
			const types: BiquadFilterType[] = [
				"lowpass",
				"highpass",
				"bandpass",
				"lowshelf",
				"highshelf",
				"notch",
				"allpass",
				"peaking",
			];
			for (const type of types) {
				filter.type = type;
				expect(filter.type).to.equal(type);
			}
			expect(() => {
				// @ts-ignore
				filter.type = "nontype";
			}).to.throw(Error);
			filter.dispose();
		});

		it("attenuates the incoming signal", async () => {
			const buffer = await Offline(() => {
				const filter = new Filter(700, "lowpass").toDestination();
				filter.Q.value = 0;
				const osc = new Oscillator(880).connect(filter);
				osc.start(0);
			}, 0.2);
			expect(buffer.getRmsAtTime(0.05)).to.be.within(0.37, 0.53);
			expect(buffer.getRmsAtTime(0.1)).to.be.within(0.37, 0.53);
		});

		it("preserves external frequency signal connections across rolloff switches", async () => {
			const buffer = await Offline(() => {
				const filter = new Filter(500, "lowpass", -12);
				const probe = new Gain(1).toDestination();
				filter.frequency.connect(probe);
				filter.rolloff = -24;
				filter.rolloff = -48;
				filter.rolloff = -12;
			}, 0.05);
			expect(buffer.getValueAtTime(0.02)).to.be.closeTo(500, 0.01);
		});

		it("updates attenuation cleanly across repeated rolloff switches", async () => {
			const renderRolloffSequence = async (
				sequence: FilterRollOff[]
			): Promise<number> => {
				const buffer = await Offline(() => {
					const filter = new Filter(
						700,
						"lowpass",
						-12
					).toDestination();
					filter.Q.value = 0;
					for (const rolloff of sequence) {
						filter.rolloff = rolloff;
					}
					const osc = new Oscillator(880).connect(filter);
					osc.start(0);
				}, 0.2);
				const rms = buffer.getRmsAtTime(0.1);
				return Array.isArray(rms) ? rms[0] : rms;
			};
			const rms12 = await renderRolloffSequence([-24, -48, -96, -12]);
			const rms48 = await renderRolloffSequence([-24, -96, -48]);
			expect(rms12).to.be.within(0.37, 0.53);
			expect(rms48).to.be.lessThan(rms12);
			expect(rms48).to.be.greaterThan(0);
		});

		it("disposes cleanly when called twice after repeated rolloff switches", () => {
			const filter = new Filter(1000, "lowpass", -12);
			const sequence: FilterRollOff[] = [-24, -48, -96, -12];
			for (let i = 0; i < 8; i++) {
				filter.rolloff = sequence[i % sequence.length];
			}
			filter.dispose();
			filter.dispose();
			expect(filter.disposed).to.be.true;
		});

		it("disposes replaced BiquadFilter stages on rolloff transitions and double dispose", () => {
			try {
				const biquadDisposeSpy = sinon.spy(
					BiquadFilter.prototype,
					"dispose"
				);
				const filter = new Filter(1000, "lowpass", -12);
				expect(biquadDisposeSpy.callCount).to.equal(0);
				filter.rolloff = -24;
				expect(biquadDisposeSpy.callCount).to.equal(1);
				filter.rolloff = -48;
				expect(biquadDisposeSpy.callCount).to.equal(3);
				filter.rolloff = -12;
				expect(biquadDisposeSpy.callCount).to.equal(6);
				filter.dispose();
				expect(filter.disposed).to.be.true;
				expect(biquadDisposeSpy.callCount).to.equal(7);
				filter.dispose();
				expect(filter.disposed).to.be.true;
				expect(biquadDisposeSpy.callCount).to.equal(7);
			} finally {
				sinon.restore();
			}
		});

		it("preserves external connections on frequency, detune, Q, and gain while disposing old BiquadFilter stages", async () => {
			let frequencyProbe!: Signal<"frequency">;
			let detuneProbe!: Signal<"cents">;
			let qProbe!: Signal<"positive">;
			let gainProbe!: Signal<"decibels">;
			try {
				const biquadDisposeSpy = sinon.spy(
					BiquadFilter.prototype,
					"dispose"
				);
				const buffer = await Offline(
					() => {
						const filter = new Filter({
							Q: 2.5,
							detune: 35,
							frequency: 500,
							gain: -6,
							rolloff: -12,
							type: "peaking",
						});
						const merge = new Merge(4).toDestination();
						frequencyProbe = new Signal(100, "frequency");
						detuneProbe = new Signal(10, "cents");
						qProbe = new Signal(1, "positive");
						gainProbe = new Signal({
							convert: false,
							units: "decibels",
							value: 2,
						});
						filter.frequency.connect(frequencyProbe);
						frequencyProbe.connect(merge, 0, 0);
						filter.detune.connect(detuneProbe);
						detuneProbe.connect(merge, 0, 1);
						filter.Q.connect(qProbe);
						qProbe.connect(merge, 0, 2);
						filter.gain.connect(gainProbe);
						gainProbe.connect(merge, 0, 3);

						filter.rolloff = -24;
						expect(biquadDisposeSpy.callCount).to.equal(1);
						filter.rolloff = -48;
						expect(biquadDisposeSpy.callCount).to.equal(3);
						filter.rolloff = -12;
						expect(biquadDisposeSpy.callCount).to.equal(6);
					},
					0.05,
					4
				);
				const values = buffer.getValueAtTime(0.02) as number[];
				expect(values[0]).to.be.closeTo(500, 0.01);
				expect(values[1]).to.be.closeTo(35, 0.01);
				expect(values[2]).to.be.closeTo(2.5, 0.01);
				expect(values[3]).to.be.closeTo(-6, 0.01);
				expect(frequencyProbe.overridden).to.be.true;
				expect(detuneProbe.overridden).to.be.true;
				expect(qProbe.overridden).to.be.true;
				expect(gainProbe.overridden).to.be.true;
			} finally {
				sinon.restore();
			}
		});

		it("disposes cleanly even if parameter signals were disconnected externally", () => {
			try {
				const biquadDisposeSpy = sinon.spy(
					BiquadFilter.prototype,
					"dispose"
				);
				const filter = new Filter(1000, "lowpass", -12);
				filter.frequency.disconnect();
				filter.detune.disconnect();
				filter.rolloff = -48;
				expect(biquadDisposeSpy.callCount).to.equal(1);
				filter.frequency.disconnect();
				filter.Q.disconnect();
				filter.gain.disconnect();
				filter.dispose();
				expect(filter.disposed).to.be.true;
				expect(filter.frequency.disposed).to.be.true;
				expect(filter.detune.disposed).to.be.true;
				expect(filter.Q.disposed).to.be.true;
				expect(filter.gain.disposed).to.be.true;
				expect(biquadDisposeSpy.callCount).to.equal(4);
				filter.dispose();
				expect(filter.disposed).to.be.true;
				expect(biquadDisposeSpy.callCount).to.equal(4);
			} finally {
				sinon.restore();
			}
		});

		it("does not rebuild internal filters when rolloff is set to the same value", () => {
			const filter = new Filter({
				frequency: 400,
				type: "lowpass",
				Q: 8,
				rolloff: -24,
			});
			try {
				const createSpy = sinon.spy(
					filter.context,
					"createBiquadFilter"
				);
				const disposeSpy = sinon.spy(BiquadFilter.prototype, "dispose");
				filter.rolloff = -24;
				filter.rolloff = "-24" as unknown as FilterRollOff;
				filter.set(filter.get());
				expect(createSpy.callCount).to.equal(0);
				expect(disposeSpy.callCount).to.equal(0);
				expect(filter.rolloff).to.equal(-24);
			} finally {
				sinon.restore();
				filter.dispose();
			}
		});

		it("preserves continuous audio without clicking when set(get()) runs mid-render", async () => {
			const sampleRate = 44100;
			const duration = 0.1;
			const suspendTime = (128 * 17) / sampleRate;

			const renderWithMidSet = async (
				invokeSameSet: boolean
			): Promise<Float32Array> => {
				const nativeCtx = new window.OfflineAudioContext(
					1,
					Math.round(duration * sampleRate),
					sampleRate
				);
				const context = new OfflineContext(nativeCtx);
				const osc = new Oscillator({
					context,
					frequency: 220,
					type: "sawtooth",
				});
				const f = new Filter({
					context,
					frequency: 400,
					type: "lowpass",
					Q: 8,
					rolloff: -24,
				});
				try {
					osc.connect(f);
					f.connect(context.destination);
					osc.start(0);
					const suspendPromise = invokeSameSet
						? nativeCtx.suspend(suspendTime).then(() => {
								try {
									f.set(f.get());
								} finally {
									void nativeCtx.resume();
								}
							})
						: Promise.resolve();
					const [rendered] = await Promise.all([
						nativeCtx.startRendering(),
						suspendPromise,
					]);
					return rendered.getChannelData(0);
				} finally {
					osc.dispose();
					f.dispose();
					context.dispose();
				}
			};

			const refSamples = await renderWithMidSet(false);
			const setSamples = await renderWithMidSet(true);
			let maxDiff = 0;
			for (let i = 0; i < refSamples.length; i++) {
				maxDiff = Math.max(
					maxDiff,
					Math.abs(refSamples[i] - setSamples[i])
				);
			}
			expect(maxDiff).to.equal(0);
		});
	});
});
