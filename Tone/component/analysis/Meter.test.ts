import { expect } from "chai";
import sinon from "sinon";

import { BasicTests, warns } from "../../../test/helper/Basic.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { OfflineContext } from "../../core/context/OfflineContext.js";
import { getContext } from "../../core/Global.js";
import { gainToDb } from "../../core/type/Conversions.js";
import { Oscillator } from "../../source/oscillator/Oscillator.js";
import { Merge } from "../channel/Merge.js";
import { DCMeter } from "./DCMeter.js";
import { FFT } from "./FFT.js";
import { Meter } from "./Meter.js";
import { MeterBase } from "./MeterBase.js";
import { Waveform } from "./Waveform.js";

describe("Meter", () => {
	BasicTests(Meter);

	context("Metering", () => {
		it("handles getter/setter as Object", () => {
			const meter = new Meter();
			const values = {
				smoothing: 0.2,
			};
			meter.set(values);
			expect(meter.get().smoothing).to.equal(0.2);
			meter.dispose();
		});

		it("can be constructed with the smoothing", () => {
			const meter = new Meter(0.5);
			expect(meter.smoothing).to.equal(0.5);
			meter.dispose();
		});

		it("returns an array of channels if channels > 1", () => {
			const meter = new Meter({
				channelCount: 4,
			});
			expect(meter.getValue().length).to.equal(4);
			meter.dispose();
		});

		it("can be constructed with an object", () => {
			const meter = new Meter({
				smoothing: 0.3,
			});
			expect(meter.smoothing).to.equal(0.3);
			meter.dispose();
		});

		it("passes the audio through", () => {
			return PassAudio((input) => {
				const meter = new Meter().toDestination();
				input.connect(meter);
			});
		});

		it("warns of deprecated method", () => {
			warns(() => {
				const meter = new Meter().toDestination();
				meter.getLevel();
				meter.dispose();
			});
		});

		it("can get the rms level of the incoming signal", (done) => {
			const meter = new Meter();
			const osc = new Oscillator().connect(meter).start();
			osc.volume.value = -6;
			setTimeout(() => {
				expect(meter.getValue()).to.be.closeTo(-9, 1);
				meter.dispose();
				osc.dispose();
				done();
			}, 400);
		});

		it("returns 0 below a threshold", (done) => {
			const meter = new Meter({
				normalRange: true,
			});
			const osc = new Oscillator().connect(meter).start();
			osc.volume.value = -101;
			setTimeout(() => {
				expect(meter.getValue()).to.equal(0);
				meter.dispose();
				osc.dispose();
				done();
			}, 400);
		});

		it("can get the values in normal range", (done) => {
			const meter = new Meter({
				normalRange: true,
			});
			const osc = new Oscillator().connect(meter).start();
			osc.volume.value = -6;
			setTimeout(() => {
				expect(meter.getValue()).to.be.closeTo(0.35, 0.15);
				meter.dispose();
				osc.dispose();
				done();
			}, 400);
		});

		it("can get the rms levels for multiple channels", (done) => {
			const meter = new Meter({
				channelCount: 2,
				smoothing: 0.5,
			});
			const merge = new Merge().connect(meter);
			const osc0 = new Oscillator().connect(merge, 0, 0).start();
			const osc1 = new Oscillator().connect(merge, 0, 1).start();
			osc0.volume.value = -6;
			osc1.volume.value = -18;
			setTimeout(() => {
				const values = meter.getValue();
				expect(values).to.have.lengthOf(2);
				expect(values[0]).to.be.closeTo(-9, 1);
				expect(values[1]).to.be.closeTo(-21, 1);
				meter.dispose();
				merge.dispose();
				osc0.dispose();
				osc1.dispose();
				done();
			}, 400);
		});

		it("allocates a single analyser, channel splitter, and gain for mono default", () => {
			const context = getContext();
			let meter: Meter | undefined;
			try {
				const createAnalyserSpy = sinon.spy(context, "createAnalyser");
				const createChannelSplitterSpy = sinon.spy(
					context,
					"createChannelSplitter"
				);
				const createGainSpy = sinon.spy(context, "createGain");
				meter = new Meter();
				expect(createAnalyserSpy.callCount).to.equal(1);
				expect(createChannelSplitterSpy.callCount).to.equal(1);
				expect(createChannelSplitterSpy.firstCall.args[0]).to.equal(1);
				expect(createGainSpy.callCount).to.equal(1);
				expect(meter.channels).to.equal(1);
				expect(meter.input).to.equal(meter.output);
				expect(typeof meter.getValue()).to.equal("number");
				const analyserDisconnectSpy = sinon.spy(
					createAnalyserSpy.returnValues[0],
					"disconnect"
				);
				const splitterDisconnectSpy = sinon.spy(
					createChannelSplitterSpy.returnValues[0],
					"disconnect"
				);
				const gainDisconnectSpy = sinon.spy(
					createGainSpy.returnValues[0],
					"disconnect"
				);
				meter.dispose();
				expect(meter.disposed).to.equal(true);
				expect(analyserDisconnectSpy.called).to.equal(true);
				expect(splitterDisconnectSpy.called).to.equal(true);
				expect(gainDisconnectSpy.called).to.equal(true);
				const analyserCalls = analyserDisconnectSpy.callCount;
				const splitterCalls = splitterDisconnectSpy.callCount;
				const gainCalls = gainDisconnectSpy.callCount;
				meter.dispose();
				expect(meter.disposed).to.equal(true);
				expect(analyserDisconnectSpy.callCount).to.equal(analyserCalls);
				expect(splitterDisconnectSpy.callCount).to.equal(splitterCalls);
				expect(gainDisconnectSpy.callCount).to.equal(gainCalls);
			} finally {
				try {
					if (meter && !meter.disposed) {
						meter.dispose();
					}
				} finally {
					sinon.restore();
				}
			}
		});

		it("allocates two analyzers and a single splitter and gain for stereo channelCount", () => {
			const context = getContext();
			let meter: Meter<number> | undefined;
			try {
				const createAnalyserSpy = sinon.spy(context, "createAnalyser");
				const createChannelSplitterSpy = sinon.spy(
					context,
					"createChannelSplitter"
				);
				const createGainSpy = sinon.spy(context, "createGain");
				meter = new Meter({
					channelCount: 2,
				});
				expect(createAnalyserSpy.callCount).to.equal(2);
				expect(createChannelSplitterSpy.callCount).to.equal(1);
				expect(createChannelSplitterSpy.firstCall.args[0]).to.equal(2);
				expect(createGainSpy.callCount).to.equal(1);
				expect(meter.channels).to.equal(2);
				expect(meter.input).to.equal(meter.output);
				const values = meter.getValue();
				expect(values).to.be.an("array").with.lengthOf(2);
				const analyserDisconnectSpies =
					createAnalyserSpy.returnValues.map((node) =>
						sinon.spy(node, "disconnect")
					);
				const splitterDisconnectSpy = sinon.spy(
					createChannelSplitterSpy.returnValues[0],
					"disconnect"
				);
				const gainDisconnectSpy = sinon.spy(
					createGainSpy.returnValues[0],
					"disconnect"
				);
				meter.dispose();
				expect(meter.disposed).to.equal(true);
				analyserDisconnectSpies.forEach((disconnectSpy) => {
					expect(disconnectSpy.called).to.equal(true);
				});
				expect(splitterDisconnectSpy.called).to.equal(true);
				expect(gainDisconnectSpy.called).to.equal(true);
				const analyserCalls = analyserDisconnectSpies.map(
					(disconnectSpy) => disconnectSpy.callCount
				);
				const splitterCalls = splitterDisconnectSpy.callCount;
				const gainCalls = gainDisconnectSpy.callCount;
				meter.dispose();
				expect(meter.disposed).to.equal(true);
				analyserDisconnectSpies.forEach((disconnectSpy, index) => {
					expect(disconnectSpy.callCount).to.equal(
						analyserCalls[index]
					);
				});
				expect(splitterDisconnectSpy.callCount).to.equal(splitterCalls);
				expect(gainDisconnectSpy.callCount).to.equal(gainCalls);
			} finally {
				try {
					if (meter && !meter.disposed) {
						meter.dispose();
					}
				} finally {
					sinon.restore();
				}
			}
		});

		it("allocates nodes only on a custom context and falls back to mono when channelCount is undefined", () => {
			const defaultContext = getContext();
			const customContext = new OfflineContext(2, 0.1, 44100);
			let stereoMeter: Meter<number> | undefined;
			let fallbackMeter: Meter<number> | undefined;
			try {
				const defaultAnalyserSpy = sinon.spy(
					defaultContext,
					"createAnalyser"
				);
				const defaultSplitterSpy = sinon.spy(
					defaultContext,
					"createChannelSplitter"
				);
				const defaultGainSpy = sinon.spy(defaultContext, "createGain");
				const customAnalyserSpy = sinon.spy(
					customContext,
					"createAnalyser"
				);
				const customSplitterSpy = sinon.spy(
					customContext,
					"createChannelSplitter"
				);
				const customGainSpy = sinon.spy(customContext, "createGain");

				stereoMeter = new Meter({
					context: customContext,
					channelCount: 2,
				});
				expect(stereoMeter.context).to.equal(customContext);
				expect(defaultAnalyserSpy.callCount).to.equal(0);
				expect(defaultSplitterSpy.callCount).to.equal(0);
				expect(defaultGainSpy.callCount).to.equal(0);
				expect(customAnalyserSpy.callCount).to.equal(2);
				expect(customSplitterSpy.callCount).to.equal(1);
				expect(customSplitterSpy.firstCall.args[0]).to.equal(2);
				expect(customGainSpy.callCount).to.equal(1);
				expect(stereoMeter.channels).to.equal(2);
				expect(stereoMeter.getValue())
					.to.be.an("array")
					.with.lengthOf(2);
				stereoMeter.dispose();
				expect(stereoMeter.disposed).to.equal(true);

				fallbackMeter = new Meter({
					channelCount: undefined,
				});
				expect(defaultAnalyserSpy.callCount).to.equal(1);
				expect(defaultSplitterSpy.callCount).to.equal(1);
				expect(defaultSplitterSpy.firstCall.args[0]).to.equal(1);
				expect(defaultGainSpy.callCount).to.equal(1);
				expect(fallbackMeter.channels).to.equal(1);
				expect(typeof fallbackMeter.getValue()).to.equal("number");
				fallbackMeter.dispose();
				expect(fallbackMeter.disposed).to.equal(true);
			} finally {
				try {
					if (stereoMeter && !stereoMeter.disposed) {
						stereoMeter.dispose();
					}
					if (fallbackMeter && !fallbackMeter.disposed) {
						fallbackMeter.dispose();
					}
					if (!customContext.disposed) {
						customContext.dispose();
					}
				} finally {
					sinon.restore();
				}
			}
		});

		it("does not include channelCount in MeterBase.getDefaults() or mono subclass serialization", () => {
			const defaults = MeterBase.getDefaults();
			expect("channelCount" in defaults).to.equal(false);
			expect(Object.keys(defaults)).to.not.include("channelCount");

			const dcMeter = new DCMeter();
			const waveform = new Waveform();
			const fft = new FFT();
			try {
				expect("channelCount" in dcMeter.get()).to.equal(false);
				expect("channelCount" in waveform.get()).to.equal(false);
				expect("channelCount" in fft.get()).to.equal(false);
			} finally {
				dcMeter.dispose();
				waveform.dispose();
				fft.dispose();
			}
		});

		it("preserves smoothing release decay when input drops to silence before clamping below minValue", () => {
			const meter = new Meter({ smoothing: 0.8, normalRange: true });
			const stereoMeter = new Meter({
				smoothing: 0.5,
				normalRange: true,
				channelCount: 2,
			});
			try {
				const loud = new Float32Array(256).fill(0.5);
				const silent = new Float32Array(256).fill(0);
				const monoAnalyser = (
					meter as unknown as {
						_analyser: { getValue: () => Float32Array };
					}
				)._analyser;
				const monoStub = sinon.stub(monoAnalyser, "getValue");
				monoStub.onFirstCall().returns(loud);
				monoStub.returns(silent);

				expect(meter.getValue()).to.be.closeTo(0.5, 1e-6);
				expect(meter.getValue()).to.be.closeTo(0.4, 1e-6);
				expect(meter.getValue()).to.be.closeTo(0.32, 1e-6);
				let decayed = 0;
				for (let i = 0; i < 50; i++) {
					decayed = meter.getValue();
				}
				expect(decayed).to.equal(0);

				const stereoAnalyser = (
					stereoMeter as unknown as {
						_analyser: { getValue: () => Float32Array[] };
					}
				)._analyser;
				const stereoStub = sinon.stub(stereoAnalyser, "getValue");
				stereoStub.onFirstCall().returns([loud, silent]);
				stereoStub.returns([silent, silent]);

				const firstStereo = stereoMeter.getValue();
				expect(firstStereo[0]).to.be.closeTo(0.5, 1e-6);
				expect(firstStereo[1]).to.equal(0);
				const secondStereo = stereoMeter.getValue();
				expect(secondStereo[0]).to.be.closeTo(0.25, 1e-6);
				expect(secondStereo[1]).to.equal(0);
			} finally {
				sinon.restore();
				meter.dispose();
				stereoMeter.dispose();
			}
		});

		it("recovers immediately on subsequent valid frames after a transient NaN frame", () => {
			const meter = new Meter({ smoothing: 0.8, normalRange: true });
			const dbMeter = new Meter({ smoothing: 0.8, normalRange: false });
			const stereoMeter = new Meter({
				smoothing: 0.5,
				normalRange: true,
				channelCount: 2,
			});
			try {
				const loud = new Float32Array(256).fill(0.5);
				const quiet = new Float32Array(256).fill(0.25);
				const nanFrame = new Float32Array(256).fill(0.5);
				nanFrame[0] = NaN;

				const monoAnalyser = (
					meter as unknown as {
						_analyser: { getValue: () => Float32Array };
					}
				)._analyser;
				const monoStub = sinon.stub(monoAnalyser, "getValue");
				monoStub.onCall(0).returns(loud);
				monoStub.onCall(1).returns(nanFrame);
				monoStub.returns(quiet);

				expect(meter.getValue()).to.be.closeTo(0.5, 1e-6);
				expect(Number.isNaN(meter.getValue())).to.equal(true);
				expect(meter.getValue()).to.be.closeTo(0.4, 1e-6);
				expect(meter.getValue()).to.be.closeTo(0.32, 1e-6);

				const dbAnalyser = (
					dbMeter as unknown as {
						_analyser: { getValue: () => Float32Array };
					}
				)._analyser;
				const dbStub = sinon.stub(dbAnalyser, "getValue");
				dbStub.onCall(0).returns(nanFrame);
				dbStub.returns(loud);

				expect(Number.isNaN(dbMeter.getValue())).to.equal(true);
				expect(dbMeter.getValue()).to.be.closeTo(gainToDb(0.5), 1e-6);

				const stereoAnalyser = (
					stereoMeter as unknown as {
						_analyser: { getValue: () => Float32Array[] };
					}
				)._analyser;
				const stereoStub = sinon.stub(stereoAnalyser, "getValue");
				stereoStub.onCall(0).returns([loud, loud]);
				stereoStub.onCall(1).returns([nanFrame, quiet]);
				stereoStub.returns([quiet, quiet]);

				const firstStereo = stereoMeter.getValue();
				expect(firstStereo[0]).to.be.closeTo(0.5, 1e-6);
				expect(firstStereo[1]).to.be.closeTo(0.5, 1e-6);
				const transientStereo = stereoMeter.getValue();
				expect(Number.isNaN(transientStereo[0])).to.equal(true);
				expect(transientStereo[1]).to.be.closeTo(0.25, 1e-6);
				const recoveredStereo = stereoMeter.getValue();
				expect(recoveredStereo[0]).to.be.closeTo(0.25, 1e-6);
				expect(recoveredStereo[1]).to.be.closeTo(0.25, 1e-6);
			} finally {
				sinon.restore();
				meter.dispose();
				dbMeter.dispose();
				stereoMeter.dispose();
			}
		});

		it("recovers immediately after transient Infinity frames with smoothing zero or positive", () => {
			const zeroSmoothingMeter = new Meter({
				smoothing: 0,
				normalRange: true,
			});
			const smoothedMeter = new Meter({
				smoothing: 0.8,
				normalRange: true,
			});
			try {
				const loud = new Float32Array(256).fill(0.5);
				const quiet = new Float32Array(256).fill(0.25);
				const positiveInfinityFrame = new Float32Array(256).fill(0);
				positiveInfinityFrame[0] = Infinity;
				const negativeInfinityFrame = new Float32Array(256).fill(0);
				negativeInfinityFrame[0] = -Infinity;

				const zeroAnalyser = (
					zeroSmoothingMeter as unknown as {
						_analyser: { getValue: () => Float32Array };
					}
				)._analyser;
				const zeroStub = sinon.stub(zeroAnalyser, "getValue");
				zeroStub.onCall(0).returns(positiveInfinityFrame);
				zeroStub.onCall(1).returns(quiet);
				zeroStub.onCall(2).returns(negativeInfinityFrame);
				zeroStub.returns(quiet);

				expect(zeroSmoothingMeter.getValue()).to.equal(Infinity);
				expect(zeroSmoothingMeter.getValue()).to.be.closeTo(0.25, 1e-6);
				expect(zeroSmoothingMeter.getValue()).to.equal(Infinity);
				expect(zeroSmoothingMeter.getValue()).to.be.closeTo(0.25, 1e-6);

				const smoothedAnalyser = (
					smoothedMeter as unknown as {
						_analyser: { getValue: () => Float32Array };
					}
				)._analyser;
				const smoothedStub = sinon.stub(smoothedAnalyser, "getValue");
				smoothedStub.onCall(0).returns(loud);
				smoothedStub.onCall(1).returns(positiveInfinityFrame);
				smoothedStub.returns(quiet);

				expect(smoothedMeter.getValue()).to.be.closeTo(0.5, 1e-6);
				expect(smoothedMeter.getValue()).to.equal(Infinity);
				expect(smoothedMeter.getValue()).to.be.closeTo(0.4, 1e-6);

				(smoothedMeter as unknown as { _rms: number[] })._rms[0] =
					Infinity;
				smoothedMeter.smoothing = 0;
				expect(smoothedMeter.getValue()).to.be.closeTo(0.25, 1e-6);
			} finally {
				sinon.restore();
				zeroSmoothingMeter.dispose();
				smoothedMeter.dispose();
			}
		});
	});
});
