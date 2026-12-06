import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { atTime, Offline } from "../../../test/helper/Offline.js";
import { OscillatorTests } from "../../../test/helper/OscillatorTests.js";
import { OutputAudio } from "../../../test/helper/OutputAudio.js";
import { SourceTests } from "../../../test/helper/SourceTests.js";
import { Merge } from "../../component/channel/Merge.js";
import { Context } from "../../core/context/Context.js";
import { Signal } from "../../signal/Signal.js";
import { AMOscillator } from "./AMOscillator.js";
import { FatOscillator } from "./FatOscillator.js";
import { FMOscillator } from "./FMOscillator.js";
import { OmniOscillator, OmniOscillatorOptions } from "./OmniOscillator.js";
import { Oscillator } from "./Oscillator.js";
import { OmniOscillatorType } from "./OscillatorInterface.js";
import { PulseOscillator } from "./PulseOscillator.js";
import { PWMOscillator } from "./PWMOscillator.js";

describe("OmniOscillator", () => {
	// run the common tests
	BasicTests(OmniOscillator);
	SourceTests(OmniOscillator);
	OscillatorTests(OmniOscillator);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const osc = new OmniOscillator(220, "fmsquare").toDestination();
				osc.start(0.1).stop(0.2);
			},
			"omniOscillator.wav",
			1.6
		);
	});

	context("Sound", () => {
		it("makes a sound", () => {
			return OutputAudio(() => {
				const osc = new OmniOscillator();
				osc.toDestination();
				osc.start(0);
			});
		});

		it("makes a sound when set to square", () => {
			return OutputAudio(() => {
				const osc = new OmniOscillator(440, "square");
				osc.toDestination();
				osc.start();
			});
		});

		it("makes a sound when set to pulse", () => {
			return OutputAudio(() => {
				const osc = new OmniOscillator(440, "pulse");
				osc.toDestination();
				osc.start();
			});
		});

		it("makes a sound when set to pwm", () => {
			return OutputAudio(() => {
				const osc = new OmniOscillator(440, "pwm");
				osc.toDestination();
				osc.start();
			});
		});

		it("makes a sound when set to fm", () => {
			return OutputAudio(() => {
				const osc = new OmniOscillator(440, "fmsquare");
				osc.toDestination();
				osc.start();
			});
		});

		it("makes a sound when set to am", () => {
			return OutputAudio(() => {
				const osc = new OmniOscillator(440, "amsine");
				osc.toDestination();
				osc.start();
			});
		});

		it("makes a sound when set to fat", () => {
			return OutputAudio(() => {
				const osc = new OmniOscillator(440, "fatsawtooth");
				osc.toDestination();
				osc.start();
			});
		});

		it("can switch type after playing", () => {
			return OutputAudio(() => {
				const osc = new OmniOscillator(440, "amsine");
				osc.toDestination();
				osc.start();
				osc.type = "fmsine";
			});
		});

		it("preserves a pending scheduled stop when switching type while started", async () => {
			const onstopSpy = sinon.spy();
			const buffer = await Offline(() => {
				const omni = new OmniOscillator(440, "sine").toDestination();
				omni.onstop = onstopSpy;
				omni.start(0).stop(0.1);
				return atTime(0.05, () => {
					omni.type = "fmsine";
				});
			}, 0.25);
			expect(buffer.getRmsAtTime(0.07) as number).to.be.greaterThan(0.05);
			buffer.forEachBetween(
				(sample) => {
					expect(Math.abs(sample)).to.be.lessThan(1e-4);
				},
				0.15,
				0.24
			);
			expect(onstopSpy.callCount).to.equal(1);
		});
	});

	context("Type", () => {
		it("can get and set the type", () => {
			const osc = new OmniOscillator({
				type: "sawtooth",
			});
			expect(osc.type).to.equal("sawtooth");
			osc.dispose();
		});

		it("handles various types", () => {
			const osc = new OmniOscillator();
			const types: OmniOscillatorType[] = [
				"triangle3",
				"sine",
				"pulse",
				"pwm",
				"amsine4",
				"fatsquare2",
				"fmsawtooth",
			];
			types.forEach((type) => {
				osc.type = type;
				expect(osc.type).to.equal(type);
			});
			osc.dispose();
		});

		it("throws an error if invalid type is set", () => {
			const osc = new OmniOscillator();
			expect(() => {
				// @ts-ignore
				osc.type = "invalid";
			}).to.throw(Error);
			osc.dispose();
		});

		it("can set extended types", () => {
			const osc = new OmniOscillator();
			osc.type = "sine5";
			expect(osc.type).to.equal("sine5");
			osc.type = "triangle2";
			expect(osc.type).to.equal("triangle2");
			osc.dispose();
		});

		it("can set the modulation frequency only when type is pwm", () => {
			const omni = new OmniOscillator<PWMOscillator>();
			omni.type = "pwm";
			expect(() => {
				omni.modulationFrequency.value = 0.2;
			}).to.not.throw(Error);
			omni.type = "pulse";
			expect(() => {
				omni.modulationFrequency.value = 0.2;
			}).to.throw(Error);
			omni.dispose();
		});

		it("can set the modulation width only when type is pulse", () => {
			const omni = new OmniOscillator<PulseOscillator>();
			omni.type = "pulse";
			expect(() => {
				omni.width.value = 0.2;
			}).to.not.throw(Error);
			omni.type = "sine";
			expect(() => {
				omni.width.value = 0.2;
			}).to.throw(Error);
			omni.dispose();
		});

		it("can be set to an FM oscillator", () => {
			const omni = new OmniOscillator<FMOscillator>();
			omni.set({
				modulationIndex: 2,
				type: "fmsquare2",
			});
			expect(omni.type).to.equal("fmsquare2");
			expect(omni.modulationIndex.value).to.equal(2);
			omni.dispose();
		});

		it("can be set to an AM oscillator", () => {
			const omni = new OmniOscillator();
			omni.set({
				type: "amsquare",
			});
			omni.modulationType = "sawtooth2";
			expect(omni.type).to.equal("amsquare");
			expect(omni.modulationType).to.equal("sawtooth2");
			omni.dispose();
		});

		it("can be set to an FatOscillator", () => {
			const omni = new OmniOscillator({
				count: 4,
				spread: 25,
				type: "fatsquare2",
			});
			expect(omni.type).to.equal("fatsquare2");
			expect(omni.count).to.equal(4);
			expect(omni.spread).to.equal(25);
			omni.dispose();
		});

		it("can get/set the partialCount", () => {
			const omni = new OmniOscillator({
				type: "square2",
			});
			expect(omni.partialCount).to.equal(2);
			omni.partialCount = 3;
			expect(omni.partialCount).to.equal(3);
			expect(omni.type).to.equal("square3");
			omni.dispose();
		});

		it("can get/set the basic parameters", () => {
			const omni = new OmniOscillator({
				type: "square",
				detune: 20,
				volume: -20,
				frequency: 200,
			});
			expect(omni.get().detune).to.be.closeTo(20, 0.1);
			expect(omni.get().volume).to.be.closeTo(-20, 0.1);
			expect(omni.get().type).to.equal("square");
			expect(omni.get().frequency).to.be.closeTo(200, 1);
			omni.dispose();
		});

		it("can get/set the sourceType", () => {
			const omni = new OmniOscillator({
				type: "fatsquare3",
			});
			expect(omni.type).to.equal("fatsquare3");
			expect(omni.sourceType).to.equal("fat");
			omni.sourceType = "oscillator";
			expect(omni.sourceType).to.equal("oscillator");
			expect(omni.type).to.equal("square3");
			omni.sourceType = "pulse";
			expect(omni.sourceType).to.equal("pulse");
			expect(omni.type).to.equal("pulse");
			omni.sourceType = "fm";
			expect(omni.sourceType).to.equal("fm");
			expect(omni.type).to.equal("fmsine");
			omni.sourceType = "pwm";
			expect(omni.sourceType).to.equal("pwm");
			expect(omni.type).to.equal("pwm");
			omni.sourceType = "am";
			expect(omni.sourceType).to.equal("am");
			expect(omni.type).to.equal("amsine");
			omni.sourceType = "fat";
			expect(omni.type).to.equal("fatsine");
			omni.dispose();
		});

		it("can get/set the baseType", () => {
			const omni = new OmniOscillator({
				type: "fatsquare3",
			});
			expect(omni.type).to.equal("fatsquare3");
			expect(omni.sourceType).to.equal("fat");
			expect(omni.baseType).to.equal("square");
			expect(omni.partialCount).to.equal(3);
			omni.partialCount = 2;
			expect(omni.type).to.equal("fatsquare2");
			omni.type = "amsine";
			expect(omni.baseType).to.equal("sine");
			omni.baseType = "square";
			expect(omni.type).to.equal("amsquare");
			omni.type = "pwm";
			expect(omni.baseType).to.equal("pwm");
			omni.type = "triangle4";
			expect(omni.baseType).to.equal("triangle");
			omni.baseType = "square";
			expect(omni.type).to.equal("square4");
			omni.dispose();
		});

		it("can set a FM oscillator with partials", () => {
			const omni = new OmniOscillator<FMOscillator>({
				detune: 4,
				harmonicity: 2,
				partials: [2, 1, 2, 2],
				phase: 120,
				type: "fmcustom",
				volume: -2,
			});
			expect(omni.volume.value).to.be.closeTo(-2, 0.01);
			expect(omni.detune.value).to.be.closeTo(4, 0.01);
			expect(omni.phase).to.be.closeTo(120, 0.01);
			expect(omni.type).to.be.equal("fmcustom");
			expect(omni.partials).to.deep.equal([2, 1, 2, 2]);
			expect(omni.harmonicity.value).be.closeTo(2, 0.01);
			omni.dispose();
		});

		it("setting/getting values when the wrong type is set has no effect", () => {
			const omni = new OmniOscillator(440, "sine");
			omni.set({
				harmonicity: 3,
				modulationIndex: 4,
			});
			omni.spread = 40;
			expect(omni.spread).to.be.undefined;
			omni.count = 5;
			expect(omni.count).to.be.undefined;
			omni.modulationType = "sine";
			expect(omni.modulationType).to.be.undefined;
			expect(omni.modulationIndex).to.be.undefined;
			expect(omni.harmonicity).to.be.undefined;
			omni.dispose();
		});
	});

	context("Disposal", () => {
		it("preserves external frequency and detune signal connections across a full type switch cycle", async () => {
			const onstopSpy = sinon.spy();
			let frequencyProbe!: Signal<"frequency">;
			let detuneProbe!: Signal<"cents">;
			const buffer = await Offline(
				() => {
					const omni = new OmniOscillator({
						detune: 25,
						frequency: 440,
						type: "sine",
					});
					omni.onstop = onstopSpy;
					const merge = new Merge().toDestination();
					frequencyProbe = new Signal(100, "frequency");
					detuneProbe = new Signal(10, "cents");
					omni.frequency.connect(frequencyProbe);
					frequencyProbe.connect(merge, 0, 0);
					omni.detune.connect(detuneProbe);
					detuneProbe.connect(merge, 0, 1);
					const types: OmniOscillatorType[] = [
						"amsine",
						"fmsine",
						"fatsine",
						"pulse",
						"pwm",
						"sine",
					];
					for (const type of types) {
						omni.type = type;
					}
					omni.start(0);
					for (const type of types) {
						omni.type = type;
					}
				},
				0.05,
				2
			);
			const values = buffer.getValueAtTime(0.02) as number[];
			expect(values[0]).to.be.closeTo(440, 0.01);
			expect(values[1]).to.be.closeTo(25, 0.01);
			expect(frequencyProbe.overridden).to.be.true;
			expect(detuneProbe.overridden).to.be.true;
			expect(onstopSpy.called).to.be.false;
		});

		it("cancels pending disposal timeouts, disposes old sub-oscillators synchronously, and avoids spurious onstop on early and double dispose", async () => {
			let omni!: OmniOscillator<Oscillator>;
			try {
				const oscDisposeSpy = sinon.spy(
					Oscillator.prototype,
					"dispose"
				);
				const amDisposeSpy = sinon.spy(
					AMOscillator.prototype,
					"dispose"
				);
				const fmDisposeSpy = sinon.spy(
					FMOscillator.prototype,
					"dispose"
				);
				const fatDisposeSpy = sinon.spy(
					FatOscillator.prototype,
					"dispose"
				);
				const pulseDisposeSpy = sinon.spy(
					PulseOscillator.prototype,
					"dispose"
				);
				const pwmDisposeSpy = sinon.spy(
					PWMOscillator.prototype,
					"dispose"
				);
				const onstopSpy = sinon.spy();

				await Offline((context) => {
					omni = new OmniOscillator<Oscillator>(440, "sine");
					omni.onstop = onstopSpy;
					omni.start(0);

					const setTimeoutSpy = sinon.spy(context, "setTimeout");
					const clearTimeoutSpy = sinon.spy(context, "clearTimeout");

					omni.type = "amsine";
					omni.type = "fmsine";
					omni.type = "fatsine";
					omni.type = "pulse";
					omni.type = "pwm";

					expect(setTimeoutSpy.returnValues.length).to.be.at.least(5);
					expect(oscDisposeSpy.callCount).to.equal(0);
					expect(amDisposeSpy.callCount).to.equal(0);
					expect(fmDisposeSpy.callCount).to.equal(0);
					expect(fatDisposeSpy.callCount).to.equal(0);
					expect(pulseDisposeSpy.callCount).to.equal(0);
					expect(pwmDisposeSpy.callCount).to.equal(0);

					omni.dispose();
					expect(omni.disposed).to.be.true;
					for (const id of setTimeoutSpy.returnValues) {
						expect(clearTimeoutSpy.calledWith(id)).to.be.true;
					}
					expect(amDisposeSpy.callCount).to.equal(1);
					expect(fmDisposeSpy.callCount).to.equal(1);
					expect(fatDisposeSpy.callCount).to.equal(1);
					expect(pulseDisposeSpy.callCount).to.equal(2);
					expect(pwmDisposeSpy.callCount).to.equal(1);
					expect(oscDisposeSpy.callCount).to.equal(11);

					omni.dispose();
					expect(amDisposeSpy.callCount).to.equal(1);
					expect(fmDisposeSpy.callCount).to.equal(1);
					expect(fatDisposeSpy.callCount).to.equal(1);
					expect(pulseDisposeSpy.callCount).to.equal(2);
					expect(pwmDisposeSpy.callCount).to.equal(1);
					expect(oscDisposeSpy.callCount).to.equal(11);
				}, 0.1);

				expect(omni.disposed).to.be.true;
				expect(amDisposeSpy.callCount).to.equal(1);
				expect(fmDisposeSpy.callCount).to.equal(1);
				expect(fatDisposeSpy.callCount).to.equal(1);
				expect(pulseDisposeSpy.callCount).to.equal(2);
				expect(pwmDisposeSpy.callCount).to.equal(1);
				expect(oscDisposeSpy.callCount).to.equal(11);
				expect(onstopSpy.called).to.be.false;
			} finally {
				sinon.restore();
			}
		});

		it("disposes replaced sub-oscillators synchronously without scheduling timeouts when stopped", () => {
			try {
				const amDisposeSpy = sinon.spy(
					AMOscillator.prototype,
					"dispose"
				);
				const fmDisposeSpy = sinon.spy(
					FMOscillator.prototype,
					"dispose"
				);
				const omni = new OmniOscillator(440, "amsine");
				const setTimeoutSpy = sinon.spy(omni.context, "setTimeout");

				omni.type = "fmsine";
				expect(amDisposeSpy.callCount).to.equal(1);
				expect(setTimeoutSpy.callCount).to.equal(0);

				omni.type = "sine";
				expect(fmDisposeSpy.callCount).to.equal(1);
				expect(setTimeoutSpy.callCount).to.equal(0);

				omni.dispose();
				omni.dispose();
				expect(omni.disposed).to.be.true;
			} finally {
				sinon.restore();
			}
		});

		it("disposes cleanly even if frequency or detune was disconnected externally", async () => {
			let omni!: OmniOscillator<Oscillator>;
			try {
				const oscDisposeSpy = sinon.spy(
					Oscillator.prototype,
					"dispose"
				);
				await Offline((context) => {
					omni = new OmniOscillator<Oscillator>(440, "sine");
					omni.start(0);
					const setTimeoutSpy = sinon.spy(context, "setTimeout");
					const clearTimeoutSpy = sinon.spy(context, "clearTimeout");

					omni.type = "amsine";
					omni.frequency.disconnect();
					omni.detune.disconnect();
					omni.dispose();

					expect(omni.disposed).to.be.true;
					expect(oscDisposeSpy.callCount).to.equal(3);
					for (const id of setTimeoutSpy.returnValues) {
						expect(clearTimeoutSpy.calledWith(id)).to.be.true;
					}
				}, 0.05);
			} finally {
				sinon.restore();
			}
		});

		it("defers old oscillator disposal until after lookAhead + blockTime on a live context", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			let omni: OmniOscillator<Oscillator> | undefined;
			try {
				let fakeTime = 1.0;
				sinon.stub(ctx, "currentTime").get(() => fakeTime);
				sinon
					.stub(ctx, "now")
					.callsFake(() => fakeTime + ctx.lookAhead);

				const onstopSpy = sinon.spy();
				omni = new OmniOscillator<Oscillator>({
					context: ctx,
					frequency: 440,
					onstop: onstopSpy,
					type: "sine",
				}).start(1.0);
				const oldOsc = (
					omni as unknown as {
						_oscillator: { readonly disposed: boolean };
					}
				)._oscillator;
				const setTimeoutSpy = sinon.spy(ctx, "setTimeout");

				omni.type = "fmsine";

				expect(setTimeoutSpy.lastCall.args[1]).to.be.closeTo(
					0.1 + omni.blockTime,
					1e-9
				);
				expect(oldOsc.disposed).to.be.false;

				fakeTime = 1.05;
				ctx.emit("tick");
				expect(oldOsc.disposed).to.be.false;

				fakeTime = 1.1;
				ctx.emit("tick");
				expect(oldOsc.disposed).to.be.false;

				fakeTime = 1.1 + omni.blockTime + 0.001;
				ctx.emit("tick");
				expect(oldOsc.disposed).to.be.true;
				expect(onstopSpy.called).to.be.false;
			} finally {
				omni?.dispose();
				await ctx.close();
				ctx.dispose();
				sinon.restore();
			}
		});

		it("schedules disposal with blockTime delay when lookAhead is 0 in Offline", async () => {
			let oldOsc!: { readonly disposed: boolean };
			try {
				await Offline((context) => {
					const omni = new OmniOscillator<Oscillator>({
						context,
						frequency: 440,
						type: "sine",
					});
					omni.start(0);
					oldOsc = (
						omni as unknown as {
							_oscillator: { readonly disposed: boolean };
						}
					)._oscillator;

					const setTimeoutSpy = sinon.spy(context, "setTimeout");
					omni.type = "fmsine";

					expect(context.lookAhead).to.equal(0);
					expect(setTimeoutSpy.lastCall.args[1]).to.be.closeTo(
						omni.blockTime,
						1e-9
					);
					expect(oldOsc.disposed).to.be.false;
				}, 0.05);
				expect(oldOsc.disposed).to.be.true;
			} finally {
				sinon.restore();
			}
		});
	});

	context("LookAhead", () => {
		async function renderWithAndWithoutLookAhead(
			options: Partial<OmniOscillatorOptions>,
			duration = 0.15
		) {
			const reference = await Offline(() => {
				new OmniOscillator(options).toDestination().start(0);
			}, duration);
			const withLookAhead = await Offline((ctx) => {
				ctx.lookAhead = 0.1;
				ctx.now = () => ctx.currentTime + ctx.lookAhead;
				new OmniOscillator(options).toDestination().start(0);
			}, duration);
			const refSamples = reference.toArray()[0];
			const lookAheadSamples = withLookAhead.toArray()[0];
			expect(lookAheadSamples.length).to.equal(refSamples.length);
			let maxDiff = 0;
			for (let i = 0; i < refSamples.length; i++) {
				maxDiff = Math.max(
					maxDiff,
					Math.abs(lookAheadSamples[i] - refSamples[i])
				);
			}
			return { reference, withLookAhead, maxDiff };
		}

		it("initializes pulse width immediately under lookAhead without a jump at 0.10s", async () => {
			const { reference, withLookAhead, maxDiff } =
				await renderWithAndWithoutLookAhead({
					frequency: 200,
					type: "pulse",
					width: 0.8,
				});
			expect(reference.isSilent()).to.be.false;
			expect(maxDiff).to.be.lessThan(1e-4);

			const samples = withLookAhead.toArray()[0];
			const positiveRatio = (startTime: number, endTime: number) => {
				const startIdx = Math.floor(
					startTime * withLookAhead.sampleRate
				);
				const endIdx = Math.floor(endTime * withLookAhead.sampleRate);
				let positive = 0;
				for (let i = startIdx; i < endIdx; i++) {
					if (samples[i] > 0) {
						positive++;
					}
				}
				return positive / (endIdx - startIdx);
			};
			const earlyRatio = positiveRatio(0.01, 0.09);
			const lateRatio = positiveRatio(0.105, 0.145);
			expect(earlyRatio).to.be.greaterThan(0.8);
			expect(Math.abs(earlyRatio - lateRatio)).to.be.lessThan(0.05);
		});

		it("initializes fmsine harmonicity and modulationIndex immediately under lookAhead without a spectral burst at 0.10s", async () => {
			const { reference, withLookAhead, maxDiff } =
				await renderWithAndWithoutLookAhead({
					frequency: 200,
					harmonicity: 3,
					modulationIndex: 20,
					type: "fmsine",
				});
			expect(reference.isSilent()).to.be.false;
			expect(maxDiff).to.be.lessThan(1e-4);

			const samples = withLookAhead.toArray()[0];
			const meanAbsSlope = (startTime: number, endTime: number) => {
				const startIdx = Math.max(
					1,
					Math.floor(startTime * withLookAhead.sampleRate)
				);
				const endIdx = Math.floor(endTime * withLookAhead.sampleRate);
				let sum = 0;
				for (let i = startIdx; i < endIdx; i++) {
					sum += Math.abs(samples[i] - samples[i - 1]);
				}
				return sum / (endIdx - startIdx);
			};
			const earlySlope = meanAbsSlope(0.01, 0.09);
			const lateSlope = meanAbsSlope(0.105, 0.145);
			expect(earlySlope).to.be.greaterThan(0.1);
			expect(Math.abs(earlySlope - lateSlope) / lateSlope).to.be.lessThan(
				0.05
			);
		});

		it("initializes pwm modulationFrequency immediately under lookAhead", async () => {
			const { reference, maxDiff } = await renderWithAndWithoutLookAhead({
				frequency: 200,
				modulationFrequency: 8,
				type: "pwm",
			});
			expect(reference.isSilent()).to.be.false;
			expect(maxDiff).to.be.lessThan(1e-4);
		});

		it("initializes amsine harmonicity immediately under lookAhead", async () => {
			const { reference, maxDiff } = await renderWithAndWithoutLookAhead({
				frequency: 200,
				harmonicity: 3,
				type: "amsine",
			});
			expect(reference.isSilent()).to.be.false;
			expect(maxDiff).to.be.lessThan(1e-4);
		});

		it("initializes fatsawtooth spread immediately under lookAhead", async () => {
			const { reference, maxDiff } = await renderWithAndWithoutLookAhead({
				frequency: 200,
				spread: 40,
				type: "fatsawtooth",
			});
			expect(reference.isSilent()).to.be.false;
			expect(maxDiff).to.be.lessThan(1e-4);
		});

		it("initializes replacement sub-oscillator options on set() under lookAhead and preserves same-sourceType settings on live switch", async () => {
			const reference = await Offline(() => {
				const osc = new OmniOscillator(200, "sine").toDestination();
				osc.set({
					type: "pulse",
					width: 0.8,
				});
				osc.start(0);
			}, 0.15);
			const withLookAhead = await Offline((ctx) => {
				ctx.lookAhead = 0.1;
				ctx.now = () => ctx.currentTime + ctx.lookAhead;
				const osc = new OmniOscillator(200, "sine").toDestination();
				osc.set({
					type: "pulse",
					width: 0.8,
				});
				osc.start(0);
			}, 0.15);
			const refSamples = reference.toArray()[0];
			const lookAheadSamples = withLookAhead.toArray()[0];
			let maxDiff = 0;
			for (let i = 0; i < refSamples.length; i++) {
				maxDiff = Math.max(
					maxDiff,
					Math.abs(lookAheadSamples[i] - refSamples[i])
				);
			}
			expect(reference.isSilent()).to.be.false;
			expect(maxDiff).to.be.lessThan(1e-4);

			const fm = new OmniOscillator<FMOscillator>({
				harmonicity: 3,
				modulationIndex: 12,
				modulationType: "triangle",
				phase: 90,
				type: "fmsquare2",
			});
			fm.type = "fmsine";
			expect(fm.type).to.equal("fmsine");
			expect(fm.phase).to.be.closeTo(90, 0.01);
			expect(fm.harmonicity.value).to.be.closeTo(3, 0.01);
			expect(fm.modulationIndex.value).to.be.closeTo(12, 0.01);
			expect(fm.modulationType).to.equal("triangle");

			fm.type = "fmsquare2";
			const cloned = new OmniOscillator<FMOscillator>(440, "sine");
			cloned.set(fm.get());
			expect(cloned.type).to.equal("fmsquare2");
			expect(cloned.partialCount).to.equal(2);
			expect(cloned.harmonicity.value).to.be.closeTo(3, 0.01);
			fm.dispose();
			cloned.dispose();
		});

		it("preserves partialCount and partials for repeated custom OmniOscillator instances and pulse-to-custom set()", async () => {
			const partials = [1, 0.5, 0.25];
			const osc1 = new OmniOscillator({ partials, type: "custom" });
			const osc2 = new OmniOscillator({ partials, type: "custom" });
			const fromGet = new OmniOscillator(440, "pulse");
			const switched = new OmniOscillator(440, "pulse");
			try {
				expect(osc1.partialCount).to.equal(3);
				expect(osc1.partials).to.deep.equal(partials);
				expect(osc2.partialCount).to.equal(3);
				expect(osc2.partials).to.deep.equal(partials);

				const waveform = await osc2.asArray(128);
				expect(waveform.some((sample) => Math.abs(sample) > 1e-3)).to.be
					.true;

				fromGet.set(osc2.get());
				expect(fromGet.type).to.equal("custom");
				expect(fromGet.partialCount).to.equal(3);
				expect(fromGet.partials).to.deep.equal(partials);

				osc2.set(osc2.get());
				expect(osc2.partialCount).to.equal(3);
				expect(osc2.partials).to.deep.equal(partials);

				switched.set({ type: "custom", partials });
				expect(switched.type).to.equal("custom");
				expect(switched.partialCount).to.equal(3);
				expect(switched.partials).to.deep.equal(partials);
			} finally {
				osc1.dispose();
				osc2.dispose();
				fromGet.dispose();
				switched.dispose();
			}
		});

		it("preserves explicit partialCount and key-order precedence on set() across sourceType switches", () => {
			const osc = new OmniOscillator(440, "pulse");
			const constructed = new OmniOscillator({
				partialCount: 3,
				type: "sine",
			});
			try {
				expect(constructed.type).to.equal("sine3");
				expect(constructed.partialCount).to.equal(3);

				osc.set({
					type: "fmcustom",
					partials: [1, 0.5],
					partialCount: 4,
				} as unknown as Partial<OmniOscillatorOptions>);
				expect(osc.type).to.equal("fmcustom");
				expect(osc.partialCount).to.equal(4);
				expect(osc.partials).to.deep.equal([1, 0.5, 0, 0]);

				osc.set({
					type: "custom",
					partials: [1, 0.25],
					partialCount: 4,
				} as unknown as Partial<OmniOscillatorOptions>);
				expect(osc.type).to.equal("custom");
				expect(osc.partialCount).to.equal(4);
				expect(osc.partials).to.deep.equal([1, 0.25, 0, 0]);

				osc.type = "pulse";
				osc.set({
					type: "square2",
					partialCount: 0,
				} as unknown as Partial<OmniOscillatorOptions>);
				expect(osc.type).to.equal("square");
				expect(osc.partialCount).to.equal(0);

				osc.type = "pulse";
				osc.set({
					partialCount: 4,
					type: "square2",
				} as unknown as Partial<OmniOscillatorOptions>);
				expect(osc.type).to.equal("square2");
				expect(osc.partialCount).to.equal(2);

				osc.type = "pulse";
				osc.set({
					partialCount: 4,
					type: "sine",
				});
				expect(osc.type).to.equal("sine");
				expect(osc.partialCount).to.equal(0);
			} finally {
				osc.dispose();
				constructed.dispose();
			}
		});
	});
});
