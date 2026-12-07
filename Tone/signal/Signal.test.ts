import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { ConstantOutput } from "../../test/helper/ConstantOutput.js";
import { Offline } from "../../test/helper/Offline.js";
import { SignalConnectAndDisconnect } from "../../test/helper/SignalTests.js";
import { Volume } from "../component/channel/Volume.js";
import { AmplitudeEnvelope } from "../component/envelope/AmplitudeEnvelope.js";
import { Envelope } from "../component/envelope/Envelope.js";
import { FrequencyEnvelope } from "../component/envelope/FrequencyEnvelope.js";
import { FeedbackCombFilter } from "../component/filter/FeedbackCombFilter.js";
import { Context } from "../core/context/Context.js";
import { Gain } from "../core/context/Gain.js";
import { Param } from "../core/context/Param.js";
import { connect } from "../core/context/ToneAudioNode.js";
import { getContext } from "../core/Global.js";
import { dbToGain } from "../core/type/Conversions.js";
import { LFO } from "../source/oscillator/LFO.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { ToneOscillatorNode } from "../source/oscillator/ToneOscillatorNode.js";
import { Scale } from "./Scale.js";
import { ScaleExp } from "./ScaleExp.js";
import { connectSignal, disconnectSignal, Signal } from "./Signal.js";
import { WaveShaper } from "./WaveShaper.js";
import { Zero } from "./Zero.js";

describe("Signal", () => {
	BasicTests(Signal);
	SignalConnectAndDisconnect(Signal);

	context("Signal Rate Value", () => {
		it("has 1 input and 1 output", () => {
			const signal = new Signal();
			expect(signal.numberOfInputs).to.equal(1);
			expect(signal.numberOfOutputs).to.equal(1);
			signal.dispose();
		});

		it("can be created with an options object", () => {
			const signal = new Signal({
				units: "positive",
				value: 0.2,
			});
			expect(signal.value).to.be.closeTo(0.2, 0.001);
			expect(signal.units).to.equal("positive");
			signal.dispose();
		});

		it("can start with a value initially", () => {
			const signal = new Signal(2);
			expect(signal.value).to.equal(2);
			signal.dispose();
		});

		it("can set a value", () => {
			const signal = new Signal(0);
			signal.value = 10;
			expect(signal.value).to.equal(10);
			signal.dispose();
		});

		it("outputs a constant signal", () => {
			return ConstantOutput((context) => {
				const sig = new Signal(2.5).toDestination();
			}, 2.5);
		});

		it("takes on another signal's value when connected", () => {
			return ConstantOutput((context) => {
				const sigA = new Signal(1).toDestination();
				const sigB = new Signal(3);
				sigB.connect(sigA);
			}, 3);
		});

		it("scheduling anything on the connected signal doesn't change the output", () => {
			return ConstantOutput((context) => {
				const sigA = new Signal(1).toDestination();
				sigA.setValueAtTime(10, 0);
				const sigB = new Signal(3);
				sigB.setValueAtTime(4, 0);
				sigB.connect(sigA);
			}, 4);
		});

		it("takes the first signals value when many values are chained", () => {
			return ConstantOutput((context) => {
				const sigA = new Signal(3).toDestination();
				const sigB = new Signal(1).connect(sigA);
				const sigC = new Signal(2).connect(sigB);
			}, 2);
		});
	});

	context("Scheduling", () => {
		afterEach((done) => {
			setTimeout(() => done(), 100);
		});

		it("can be scheduled to set a value in the future", async () => {
			const buffer = await Offline((context) => {
				const sig = new Signal(0).toDestination();
				sig.setValueAtTime(2, 0.2);
			}, 0.25);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.001);
			expect(buffer.getValueAtTime(0.19)).to.be.closeTo(0, 0.001);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(2, 0.001);
			expect(buffer.getValueAtTime(0.24)).to.be.closeTo(2, 0.001);
		});

		it("can linear ramp from the current value to another value in the future", async () => {
			const buffer = await Offline((context) => {
				const sig = new Signal(0).toDestination();
				sig.setValueAtTime(0, 0);
				sig.linearRampToValueAtTime(1, 0.1);
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.001);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(0.5, 0.001);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.001);
		});

		it("can set a ramp point and then ramp from there", async () => {
			const buffer = await Offline((context) => {
				const sig = new Signal(0).toDestination();
				sig.setRampPoint(0);
				sig.linearRampToValueAtTime(1, 1);
				sig.setRampPoint(0.5);
				sig.linearRampToValueAtTime(0, 1);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.001);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0.5, 0.001);
			expect(buffer.getValueAtTime(1)).to.be.closeTo(0, 0.001);
		});

		it("can schedule multiple automations", async () => {
			const buffer = await Offline((context) => {
				const sig = new Signal(0).toDestination();
				sig.setValueAtTime(0, 0);
				sig.linearRampToValueAtTime(0.5, 0.5);
				sig.linearRampToValueAtTime(0, 1);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.001);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(0.25, 0.001);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0.5, 0.001);
			expect(buffer.getValueAtTime(0.75)).to.be.closeTo(0.25, 0.001);
			expect(buffer.getValueAtTime(1)).to.be.closeTo(0, 0.001);
		});

		it("can schedule multiple automations from a connected signal", async () => {
			const buffer = await Offline((context) => {
				const output = new Signal(1).toDestination();
				const sig = new Signal(0).connect(output);
				sig.setValueAtTime(0, 0);
				sig.linearRampToValueAtTime(0.5, 0.5);
				sig.linearRampToValueAtTime(0, 1);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.001);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(0.25, 0.001);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0.5, 0.001);
			expect(buffer.getValueAtTime(0.75)).to.be.closeTo(0.25, 0.001);
			expect(buffer.getValueAtTime(1)).to.be.closeTo(0, 0.001);
		});

		it("can schedule multiple automations from a connected signal through a multiple nodes", async () => {
			const buffer = await Offline(() => {
				const output = new Signal(0).toDestination();
				const proxy = new Signal(0).connect(output);
				const gain = new Gain(1).connect(proxy);
				const sig = new Signal(0).connect(gain);
				sig.setValueAtTime(0, 0);
				sig.linearRampToValueAtTime(0.5, 0.5);
				sig.linearRampToValueAtTime(0, 1);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.1, 0.01);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(0.25, 0.01);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0.5, 0.01);
			expect(buffer.getValueAtTime(0.75)).to.be.closeTo(0.25, 0.01);
			expect(buffer.getValueAtTime(1)).to.be.closeTo(0, 0.01);
		});

		it("can cancel an automation", () => {
			return ConstantOutput(() => {
				const sig = new Signal(1).toDestination();
				sig.setValueAtTime(4, 0.1);
				sig.exponentialRampToValueAtTime(3, 0.2);
				sig.cancelScheduledValues(0);
			}, 1);
		});

		it("can cancel and hold a linear automation curve", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(0).toDestination();
				sig.linearRampTo(2, 1);
				sig.cancelAndHoldAtTime(0.5);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.1);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(0.5, 0.1);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(1, 0.1);
			expect(buffer.getValueAtTime(0.75)).to.be.closeTo(1, 0.1);
		});

		it("can cancel and hold an exponential automation curve", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(1).toDestination();
				sig.exponentialRampTo(2, 1);
				sig.cancelAndHoldAtTime(0.5);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(1, 0.1);
			expect(buffer.getValueAtTime(0.25)).to.be.closeTo(1.2, 0.1);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(1.4, 0.1);
			expect(buffer.getValueAtTime(0.75)).to.be.closeTo(1.4, 0.1);
		});

		it("can set a linear ramp from the current time", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(0).toDestination();
				sig.linearRampTo(2, 0.3);
			}, 0.5);
			buffer.forEach((sample, time) => {
				if (time > 0.3) {
					expect(sample).to.be.closeTo(2, 0.02);
				}
			});
		});

		it("can set an linear ramp in the future", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(1).toDestination();
				sig.linearRampTo(50, 0.3, 0.2);
			}, 0.7);
			buffer.forEach((sample, time) => {
				if (time >= 0.6) {
					expect(sample).to.be.closeTo(50, 0.5);
				} else if (time < 0.2) {
					expect(sample).to.closeTo(1, 0.01);
				}
			});
		});

		it("can set a exponential approach ramp from the current time", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(0).toDestination();
				sig.targetRampTo(1, 0.3);
			}, 0.5);
			expect(buffer.getValueAtTime(0)).to.be.below(0.0001);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(1, 0.02);
		});

		it("can set an exponential approach ramp in the future", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(1).toDestination();
				sig.targetRampTo(50, 0.3, 0.2);
			}, 0.7);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(1, 0.0001);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(1, 0.0001);
			expect(buffer.getValueAtTime(0.6)).to.be.closeTo(50, 0.5);
		});

		it("can set an exponential ramp from the current time", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(1).toDestination();
				sig.exponentialRampTo(50, 0.4);
			}, 0.6);
			buffer.forEach((sample, time) => {
				if (time >= 0.4) {
					expect(sample).to.be.closeTo(50, 0.5);
				} else if (time < 0.39) {
					expect(sample).to.be.lessThan(50);
				}
			});
		});

		it("can set an exponential ramp in the future", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(1).toDestination();
				sig.exponentialRampTo(50, 0.3, 0.2);
			}, 0.8);
			buffer.forEach((sample, time) => {
				if (time >= 0.6) {
					expect(sample).to.be.closeTo(50, 0.5);
				} else if (time < 0.2) {
					expect(sample).to.equal(1);
				}
			});
		});

		it("rampTo ramps from the current value", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(3).toDestination();
				sig.rampTo(0.2, 0.1);
			}, 0.4);
			buffer.forEach((sample, time) => {
				if (time >= 0.1) {
					expect(sample).to.be.closeTo(0.2, 0.1);
				} else {
					expect(sample).to.be.greaterThan(0.2);
				}
			});
		});

		it("rampTo ramps from the current value at a specific time", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(0).toDestination();
				sig.rampTo(2, 0.1, 0.4);
			}, 0.6);
			buffer.forEach((sample, time) => {
				if (time < 0.4) {
					expect(sample).to.be.closeTo(0, 0.1);
				} else if (time > 0.5) {
					expect(sample).to.be.closeTo(2, 0.1);
				}
			});
		});

		it("can set a value curve", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(0).toDestination();
				sig.setValueCurveAtTime([0, 1, 0.5, 0.2], 0, 1);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.33 / 2)).to.be.closeTo(0.5, 0.01);
			expect(buffer.getValueAtTime(0.33)).to.be.closeTo(1, 0.02);
			expect(buffer.getValueAtTime(0.66)).to.be.closeTo(0.5, 0.02);
			expect(buffer.getValueAtTime(0.99)).to.be.closeTo(0.2, 0.02);
		});

		it("can set a value curve in the future", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(0).toDestination();
				sig.setValueCurveAtTime([0, 1, 0.5, 0.2], 0.5, 1);
			}, 1.5);
			expect(buffer.getValueAtTime(0 + 0.5)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.33 / 2 + 0.5)).to.be.closeTo(
				0.5,
				0.01
			);
			expect(buffer.getValueAtTime(0.33 + 0.5)).to.be.closeTo(1, 0.02);
			expect(buffer.getValueAtTime(0.66 + 0.5)).to.be.closeTo(0.5, 0.02);
			expect(buffer.getValueAtTime(0.99 + 0.5)).to.be.closeTo(0.2, 0.02);
		});

		it("can set an exponential approach", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(0).toDestination();
				sig.exponentialApproachValueAtTime(2, 0.1, 0.5);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(1.9, 0.1);
			expect(buffer.getValueAtTime(0.6)).to.be.closeTo(2, 0.01);
		});

		it("can set a target at time", async () => {
			const buffer = await Offline(() => {
				const sig = new Signal(0).toDestination();
				sig.setTargetAtTime(2, 0.1, 0.1);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.6)).to.be.closeTo(2, 0.1);
		});
	});

	context("Units", () => {
		it("can be created with specific units", () => {
			const signal = new Signal(0, "bpm");
			expect(signal.units).to.equal("bpm");
			signal.dispose();
		});

		it("can evaluate the given units", () => {
			const signal = new Signal(2, "time");
			signal.value = 0.5;
			expect(signal.value).to.be.closeTo(0.5, 0.001);
			signal.dispose();
		});

		it("converts the given units when passed in the constructor", () => {
			return ConstantOutput(() => {
				const signal = new Signal({
					units: "decibels",
					value: -10,
				}).toDestination();
			}, 0.315);
		});

		it("can be set to not convert the given units in constructor", () => {
			return ConstantOutput(() => {
				const signal = new Signal({
					convert: false,
					units: "decibels",
					value: -10,
				}).toDestination();
			}, -10);
		});

		it("can be set to not convert the given units in member", () => {
			return ConstantOutput(() => {
				const signal = new Signal({
					units: "decibels",
				}).toDestination();
				signal.convert = false;
				signal.value = -10;
			}, -10);
		});

		it("converts Frequency units", () => {
			const signal = new Signal("50hz", "frequency");
			expect(signal.value).to.be.closeTo(50, 0.01);
			signal.dispose();
		});

		it("converts Time units", () => {
			const signal = new Signal("4n", "time");
			expect(signal.value).to.be.closeTo(0.5, 0.01);
			signal.dispose();
		});

		it("converts NormalRange units", () => {
			expect(() => {
				new Signal(2, "normalRange");
			}).to.throw(RangeError);
			const signal = new Signal(1, "normalRange");
			expect(signal.value).to.be.closeTo(1, 0.01);
			expect(signal.minValue).to.be.equal(0);
			expect(signal.maxValue).to.be.equal(1);
			signal.dispose();
		});

		it("converts AudioRange units", () => {
			expect(() => {
				new Signal(-2, "audioRange");
			}).to.throw(RangeError);
			const signal = new Signal(-1, "audioRange");
			expect(signal.value).to.be.closeTo(-1, 0.01);
			expect(signal.minValue).to.be.equal(-1);
			expect(signal.maxValue).to.be.equal(1);
			signal.dispose();
		});

		it("converts Positive units", () => {
			expect(() => {
				new Signal(-2, "positive");
			}).to.throw(RangeError);
			const signal = new Signal(100, "positive");
			expect(signal.value).to.be.closeTo(100, 0.01);
			expect(signal.minValue).to.be.equal(0);
			signal.dispose();
		});
	});

	context("Transport Syncing", () => {
		it("maintains its original value after being synced to the transport", () => {
			return ConstantOutput(({ transport }) => {
				const sig = new Signal(3).toDestination();
				transport.syncSignal(sig);
			}, 3);
		});

		it("keeps the ratio when the bpm changes", () => {
			return ConstantOutput(({ transport }) => {
				transport.bpm.value = 120;
				const sig = new Signal(5).toDestination();
				transport.syncSignal(sig);
				transport.bpm.value = 240;
			}, 10);
		});

		it("keeps the ratio of a time signal when the bpm changes", () => {
			return ConstantOutput(({ transport }) => {
				transport.bpm.value = 120;
				const sig = new Signal("4n", "time").toDestination();
				transport.syncSignal(sig);
				transport.bpm.value = 240;
			}, 0.25);
		});

		it("outputs 0 when the signal is 0", () => {
			return ConstantOutput(({ transport }) => {
				transport.bpm.value = 120;
				const sig = new Signal(0).toDestination();
				transport.syncSignal(sig);
				transport.bpm.value = 240;
			}, 0);
		});

		it("can ramp along with the bpm", async () => {
			const buffer = await Offline(({ transport }) => {
				transport.bpm.value = 120;
				const sig = new Signal(2).toDestination();
				transport.syncSignal(sig);
				transport.bpm.rampTo(240, 0.5);
			});
			buffer.forEach((sample, time) => {
				if (time >= 0.5) {
					expect(sample).to.be.closeTo(4, 0.04);
				} else if (time < 0.4) {
					expect(sample).to.be.within(1.95, 3);
				}
			});
		});

		it("returns to the original value when unsynced", () => {
			return ConstantOutput(({ transport }) => {
				transport.bpm.value = 120;
				const sig = new Signal(5).toDestination();
				transport.syncSignal(sig);
				transport.bpm.value = 240;
				transport.unsyncSignal(sig);
			}, 5);
		});
	});

	context("connectSignal/disconnectSignal", () => {
		it("can connect a Signal to an AudioNode", () => {
			return ConstantOutput((context) => {
				const sig = new Signal({
					value: 3,
					context,
				});
				const gain = new Gain({
					gain: 0.5,
					context,
				}).toDestination();
				connectSignal(sig, gain);
			}, 1.5);
		});

		it("can connect a Signal to a Param", () => {
			return ConstantOutput((context) => {
				const sig = new Signal({
					value: 3,
					context,
				});
				const scalar = new Signal({
					value: 2,
					context,
				});
				const gain = new Gain({
					gain: 0.5,
					context,
				}).toDestination();
				connectSignal(sig, gain);
				connectSignal(scalar, gain.gain);
				// gain of 0.5 is overridden
				expect(gain.gain.value).to.equal(0);
			}, 6);
		});

		it("can connect a Signal to a Signal", () => {
			return ConstantOutput((context) => {
				const sig = new Signal({
					value: 3,
					context,
				});
				const output = new Signal({
					value: 0.5,
					context,
				}).toDestination();

				connectSignal(sig, output);
				expect(output.overridden).to.be.true;
			}, 3);
		});

		it("can disconnect a Signal from an AudioNode", () => {
			return ConstantOutput((context) => {
				const sig = new Signal({
					value: 3,
					context,
				});
				const gain = new Gain({
					gain: 0.5,
					context,
				}).toDestination();
				connectSignal(sig, gain);
				disconnectSignal(sig, gain);
			}, 0);
		});

		it("can disconnect a Signal from a Param", () => {
			return ConstantOutput((context) => {
				const sig = new Signal({
					value: 3,
					context,
				});
				const scalar = new Signal({
					value: 2,
					context,
				});
				const gain = new Gain({
					gain: 0.5,
					context,
				}).toDestination();
				connectSignal(sig, gain);
				connectSignal(scalar, gain.gain);
				// gain of 0.5 is overridden
				expect(gain.gain.value).to.equal(0);

				disconnectSignal(scalar, gain.gain);
				// the original value is restored
				expect(gain.gain.value).to.equal(0.5);
			}, 1.5);
		});

		it("can disconnect a Signal from a Signal", () => {
			return ConstantOutput((context) => {
				const sig = new Signal({
					value: 3,
					context,
				});
				const output = new Signal({
					value: 2,
					context,
				}).toDestination();

				connectSignal(sig, output);
				expect(output.overridden).to.be.true;
				expect(output.value).to.equal(0);

				disconnectSignal(sig, output);
				expect(output.value).to.equal(2);
				expect(output.overridden).to.be.false;
			}, 2);
		});

		it("can disconnect from all the connected nodes", async () => {
			await ConstantOutput(async (context) => {
				// initially destination is 2
				const output0 = new Signal(1).toDestination();
				const output1 = new Signal(1).toDestination();

				// both should now equal 0
				const sig = new Signal(0).connect(output0).connect(output1);

				// disconnect from both
				sig.disconnect();
			}, 2);
		});

		it("can disconnect from a specific node", async () => {
			await ConstantOutput(() => {
				// initially destination is 3
				const output0 = new Signal(1).toDestination();
				const output1 = new Signal(2).toDestination();

				const sig = new Signal(3);
				sig.connect(output0);
				sig.connect(output1);

				// output0 goes back to 1 after disconnecting
				sig.disconnect(output0);
			}, 4); // 1 + 3
		});

		it("disconnects every input when no input is passed in", async () => {
			await ConstantOutput(() => {
				// initially destination is 1
				const output = new Signal(1).toDestination();

				// overwrites it with 0
				const sig = new Signal(0).connect(output, 0);

				// disconnects the signal and goes back to 1
				sig.disconnect(output);
			}, 1);
		});

		it("disconnects every output when no output is passed in", async () => {
			await ConstantOutput(() => {
				// initially destination is 1
				const output = new Signal(1).toDestination();

				// overwrites it with 0
				const sig = new Signal(0).connect(output, undefined, 0);

				// disconnects the signal and goes back to 1
				sig.disconnect(output);
			}, 1);
		});

		it("disconnects everything if no destination is passed in", () => {
			return ConstantOutput((context) => {
				const sig = new Signal({
					value: 3,
					context,
				});
				const output = new Signal({
					value: 2,
					context,
				}).toDestination();

				// overridden with value of 3
				connectSignal(sig, output);
				expect(output.overridden).to.be.true;

				// disconnect goes back to 2
				sig.disconnect();
				expect(output.overridden).to.be.false;
			}, 2);
		});

		it("can connect multiple times with no affect", () => {
			return ConstantOutput((context) => {
				const sig = new Signal({
					value: 3,
					context,
				});
				const output = new Signal({
					value: 2,
					context,
				}).toDestination();

				connectSignal(sig, output);
				expect(output.overridden).to.be.true;

				// no affect when called again
				connectSignal(sig, output);
			}, 3);
		});

		it("disconnecting multiple times throws an error", () => {
			return ConstantOutput((context) => {
				const sig = new Signal({
					value: 3,
					context,
				});
				const output = new Signal({
					value: 2,
					context,
				}).toDestination();

				connectSignal(sig, output);

				disconnectSignal(sig, output);
				expect(() => disconnectSignal(sig, output)).to.throw(Error);
			}, 2);
		});

		it("restores connected Oscillator.frequency, ToneOscillatorNode.frequency, and Gain.gain on dispose() without prior disconnect()", () => {
			const osc = new Oscillator(440);
			const oscNode = new ToneOscillatorNode({ frequency: 440 });
			const gain = new Gain(0.5);
			const modFreq = new Signal(880, "frequency").connect(osc.frequency);
			const modParam = new Signal(880, "frequency").connect(
				oscNode.frequency
			);
			const modGain = new Signal(2).connect(gain.gain);

			expect(osc.frequency.overridden).to.be.true;
			expect(osc.frequency.value).to.equal(0);
			expect(oscNode.frequency.overridden).to.be.true;
			expect(oscNode.frequency.value).to.equal(0);
			expect(gain.gain.overridden).to.be.true;
			expect(gain.gain.value).to.equal(0);

			// Attempts to write while overridden should not trap value at 0 after dispose()
			osc.frequency.value = 123;
			expect(osc.frequency.value).to.equal(0);

			modFreq.dispose();
			modParam.dispose();
			modGain.dispose();

			expect(osc.frequency.overridden).to.be.false;
			expect(osc.frequency.value).to.be.closeTo(440, 0.01);
			expect(oscNode.frequency.overridden).to.be.false;
			expect(oscNode.frequency.value).to.be.closeTo(440, 0.01);
			expect(gain.gain.overridden).to.be.false;
			expect(gain.gain.value).to.be.closeTo(0.5, 0.01);

			osc.frequency.value = 500;
			oscNode.frequency.value = 500;
			gain.gain.value = 0.75;
			expect(osc.frequency.value).to.be.closeTo(500, 0.01);
			expect(oscNode.frequency.value).to.be.closeTo(500, 0.01);
			expect(gain.gain.value).to.be.closeTo(0.75, 0.01);

			// Double dispose must not throw or overwrite subsequently updated values
			modFreq.dispose();
			modParam.dispose();
			modGain.dispose();
			expect(osc.frequency.value).to.be.closeTo(500, 0.01);
			expect(oscNode.frequency.value).to.be.closeTo(500, 0.01);
			expect(gain.gain.value).to.be.closeTo(0.75, 0.01);

			osc.dispose();
			oscNode.dispose();
			gain.dispose();
		});

		it("restores downstream Signal audio output when modulating Signal is disposed without disconnect()", () => {
			return ConstantOutput((context) => {
				const output = new Signal({
					context,
					value: 2,
				}).toDestination();
				const mod = new Signal({
					context,
					value: 5,
				}).connect(output);

				expect(output.overridden).to.be.true;
				expect(output.value).to.equal(0);

				mod.dispose();
				expect(output.overridden).to.be.false;
				expect(output.value).to.equal(2);
			}, 2);
		});

		it("handles already-disposed destinations and native AudioParams cleanly on dispose()", () => {
			const targetSignal = new Signal(3);
			const targetGain = new Gain(0.5);
			const nativeGain = getContext().createGain();
			nativeGain.gain.value = 0.5;
			const mod = new Signal(7)
				.connect(targetSignal)
				.connect(targetGain.gain)
				.connect(nativeGain.gain);

			targetSignal.dispose();
			targetGain.dispose();

			expect(() => mod.dispose()).to.not.throw();
			expect(() => mod.dispose()).to.not.throw();
			expect(mod.disposed).to.be.true;

			nativeGain.disconnect();
		});

		it("restores initial value when connected twice to the same destination and disposed", () => {
			const target = new Signal(4);
			const mod = new Signal(9);
			mod.connect(target);
			mod.connect(target);
			expect(target.overridden).to.be.true;
			expect(target.value).to.equal(0);

			mod.dispose();
			expect(target.overridden).to.be.false;
			expect(target.value).to.equal(4);
			target.dispose();
		});

		it("preserves overridden state and audio output during multi-signal fan-in forward disposal", async () => {
			await ConstantOutput((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				const sigA = new Signal({
					context,
					value: 1,
				}).connect(target);
				const sigB = new Signal({
					context,
					value: 2,
				}).connect(target);

				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);

				sigA.dispose();
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);
			}, 2);

			await ConstantOutput((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				const sigA = new Signal({
					context,
					value: 1,
				}).connect(target);
				const sigB = new Signal({
					context,
					value: 2,
				}).connect(target);

				sigA.dispose();
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);

				sigB.dispose();
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(4);
			}, 4);
		});

		it("preserves overridden state during multi-signal fan-in reverse disposal and partial disconnect", async () => {
			// Reverse disposal: sigB then sigA
			await ConstantOutput((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				const sigA = new Signal({
					context,
					value: 1,
				}).connect(target);
				const sigB = new Signal({
					context,
					value: 2,
				}).connect(target);

				sigB.dispose();
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);
			}, 1);

			const targetRev = new Signal(4);
			const sigRevA = new Signal(1).connect(targetRev);
			const sigRevB = new Signal(2).connect(targetRev);

			sigRevB.dispose();
			expect(targetRev.overridden).to.be.true;
			expect(targetRev.value).to.equal(0);

			sigRevA.dispose();
			expect(targetRev.overridden).to.be.false;
			expect(targetRev.value).to.equal(4);
			targetRev.dispose();

			// Partial disconnect: sigA.disconnect(target) while sigB stays connected
			await ConstantOutput((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				const sigA = new Signal({
					context,
					value: 1,
				}).connect(target);
				const sigB = new Signal({
					context,
					value: 2,
				}).connect(target);

				sigA.disconnect(target);
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);
			}, 2);

			const targetDisc = new Signal(4);
			const sigDiscA = new Signal(1).connect(targetDisc);
			const sigDiscB = new Signal(2).connect(targetDisc);
			sigDiscA.connect(targetDisc);

			sigDiscA.disconnect(targetDisc);
			expect(targetDisc.overridden).to.be.true;
			expect(targetDisc.value).to.equal(0);

			sigDiscB.disconnect(targetDisc);
			expect(targetDisc.overridden).to.be.false;
			expect(targetDisc.value).to.equal(4);

			sigDiscA.dispose();
			sigDiscB.dispose();
			targetDisc.dispose();
		});

		it("restores connected Oscillator.frequency and Gain.gain when Envelope, LFO, or Scale is disposed without prior disconnect()", () => {
			const cases = [
				{
					name: "Envelope",
					createFreqSource: () => new Envelope(),
					createGainSource: () => new Envelope(),
				},
				{
					name: "LFO",
					createFreqSource: () => new LFO(4, 200, 800),
					createGainSource: () => new LFO(4, 0, 1),
				},
				{
					name: "Scale",
					createFreqSource: () => new Scale(200, 800),
					createGainSource: () => new Scale(0, 1),
				},
			];

			for (const testCase of cases) {
				const osc = new Oscillator(440);
				const gain = new Gain(0.5);
				const freqSource = testCase
					.createFreqSource()
					.connect(osc.frequency);
				const gainSource = testCase
					.createGainSource()
					.connect(gain.gain);

				expect(osc.frequency.overridden, testCase.name).to.be.true;
				expect(osc.frequency.value, testCase.name).to.equal(0);
				expect(gain.gain.overridden, testCase.name).to.be.true;
				expect(gain.gain.value, testCase.name).to.equal(0);

				freqSource.dispose();
				gainSource.dispose();

				expect(osc.frequency.overridden, testCase.name).to.be.false;
				expect(osc.frequency.value, testCase.name).to.be.closeTo(
					440,
					0.01
				);
				expect(gain.gain.overridden, testCase.name).to.be.false;
				expect(gain.gain.value, testCase.name).to.be.closeTo(0.5, 0.01);

				osc.frequency.value = 500;
				gain.gain.value = 0.75;
				expect(osc.frequency.value, testCase.name).to.be.closeTo(
					500,
					0.01
				);
				expect(gain.gain.value, testCase.name).to.be.closeTo(
					0.75,
					0.01
				);

				// Double dispose must not throw or clobber updated values
				expect(
					() => freqSource.dispose(),
					testCase.name
				).to.not.throw();
				expect(
					() => gainSource.dispose(),
					testCase.name
				).to.not.throw();
				expect(osc.frequency.value, testCase.name).to.be.closeTo(
					500,
					0.01
				);
				expect(gain.gain.value, testCase.name).to.be.closeTo(
					0.75,
					0.01
				);

				osc.dispose();
				gain.dispose();
			}
		});

		it("rolls back override ref-count if underlying connect() throws", () => {
			// Failed connect as first connection must leave target un-overridden
			const soloTarget = new Signal(4);
			const badSig = new Signal(2);
			expect(() => badSig.connect(soloTarget, 99)).to.throw();
			expect(soloTarget.overridden).to.be.false;
			expect(soloTarget.value).to.equal(4);
			badSig.dispose();
			expect(soloTarget.value).to.equal(4);
			soloTarget.dispose();

			// Failed fan-in connect must not leak ref-count or clobber value on dispose
			const target = new Signal(4);
			const sigA = new Signal(1).connect(target);
			const sigB = new Signal(2);

			expect(() => sigB.connect(target, 99)).to.throw();
			expect(target.overridden).to.be.true;
			expect(target.value).to.equal(0);

			sigA.dispose();
			expect(target.overridden).to.be.false;
			expect(target.value).to.equal(4);

			sigB.dispose();
			expect(target.overridden).to.be.false;
			expect(target.value).to.equal(4);
			target.dispose();
		});

		it("reference-counts native AudioParam fan-in across dispose()", async () => {
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				nativeGain.gain.value = 4;
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const modA = new Signal({ context, value: 1 }).connect(
					nativeGain.gain
				);
				const modB = new Signal({ context, value: 2 }).connect(
					nativeGain.gain
				);

				modA.dispose();
			}, 2);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				nativeGain.gain.value = 4;
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const modA = new Signal({ context, value: 1 }).connect(
					nativeGain.gain
				);
				const modB = new Signal({ context, value: 2 }).connect(
					nativeGain.gain
				);

				modA.dispose();
				modB.dispose();
			}, 4);
		});

		it("reference-counts aliased fan-in between Signal and Signal.input (Param)", async () => {
			await ConstantOutput((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				const sigA = new Signal({ context, value: 1 }).connect(target);
				const sigB = new Signal({ context, value: 2 }).connect(
					target.input
				);

				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);

				sigA.dispose();
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);
			}, 2);

			await ConstantOutput((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				const sigA = new Signal({ context, value: 1 }).connect(target);
				const sigB = new Signal({ context, value: 2 }).connect(
					target.input
				);

				sigA.dispose();
				sigB.dispose();
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(4);
			}, 4);

			// Single source connected to both Signal and Signal.input must restore on disconnect(target)
			await ConstantOutput((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				const sigA = new Signal({ context, value: 1 });
				sigA.connect(target);
				sigA.connect(target.input);

				sigA.disconnect(target);
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(4);
			}, 4);
		});

		it("reference-counts aliased fan-in between Param and Param.input (AudioParam) in both orders", async () => {
			// Param first, then Param.input (AudioParam)
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gain = new Gain({ context, gain: 4 }).toDestination();
				carrier.connect(gain);

				const sigA = new Signal({ context, value: 1 }).connect(
					gain.gain
				);
				const sigB = new Signal({ context, value: 2 }).connect(
					gain.gain.input
				);

				expect(gain.gain.overridden).to.be.true;
				expect(gain.gain.value).to.equal(0);

				sigA.dispose();
				expect(gain.gain.overridden).to.be.true;
				expect(gain.gain.value).to.equal(0);
			}, 2);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gain = new Gain({ context, gain: 4 }).toDestination();
				carrier.connect(gain);

				const sigA = new Signal({ context, value: 1 }).connect(
					gain.gain
				);
				const sigB = new Signal({ context, value: 2 }).connect(
					gain.gain.input
				);

				sigA.dispose();
				sigB.dispose();
				expect(gain.gain.overridden).to.be.false;
				expect(gain.gain.value).to.equal(4);
			}, 4);

			// Reverse: Param.input (AudioParam) first, then Param second; dispose Param first
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gain = new Gain({ context, gain: 4 }).toDestination();
				carrier.connect(gain);

				const sigA = new Signal({ context, value: 1 }).connect(
					gain.gain.input
				);
				const sigB = new Signal({ context, value: 2 }).connect(
					gain.gain
				);

				expect(gain.gain.overridden).to.be.true;
				expect(gain.gain.value).to.equal(0);

				sigB.dispose();
				expect(gain.gain.overridden).to.be.true;
				expect(gain.gain.value).to.equal(0);
			}, 1);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gain = new Gain({ context, gain: 4 }).toDestination();
				carrier.connect(gain);

				const sigA = new Signal({ context, value: 1 }).connect(
					gain.gain.input
				);
				const sigB = new Signal({ context, value: 2 }).connect(
					gain.gain
				);

				sigB.dispose();
				sigA.dispose();
				expect(gain.gain.overridden).to.be.false;
				expect(gain.gain.value).to.equal(4);
			}, 4);
		});

		it("preserves scheduled automation on destination when connect() throws", async () => {
			const buffer = await Offline((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				target.setValueAtTime(4, 0);
				target.setValueAtTime(8, 0.05);

				const badSig = new Signal({ context, value: 1 });
				expect(() => badSig.connect(target, 99)).to.throw();
				expect(target.overridden).to.be.false;
				expect(target.getValueAtTime(0.06)).to.equal(8);
			}, 0.1);

			expect(buffer.getValueAtTime(0.01)).to.be.closeTo(4, 0.01);
			expect(buffer.getValueAtTime(0.06)).to.be.closeTo(8, 0.01);

			// If setValueAtTime(0, 0) fails due to minValue > 0, disconnect and restore original value
			const rangedTarget = new Signal({ value: 10, minValue: 5 });
			const rangedMod = new Signal(2);
			expect(() => rangedMod.connect(rangedTarget)).to.throw();
			expect(rangedTarget.overridden).to.be.false;
			expect(rangedTarget.value).to.equal(10);
			rangedMod.dispose();
			rangedTarget.dispose();
		});

		it("cleans up AudioParam override ref-count regardless of inputNum on disconnect()", async () => {
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gain = new Gain({ context, gain: 4 }).toDestination();
				carrier.connect(gain);

				const sig = new Signal({ context, value: 1 });
				sig.connect(gain.gain, 0, 0);
				sig.connect(gain.gain, 0, 1);

				sig.disconnect(gain.gain, 0, 0);
				expect(gain.gain.overridden).to.be.false;
				expect(gain.gain.value).to.equal(4);
			}, 4);

			const gain = new Gain(0.5);
			const env = new Envelope().connect(gain.gain, 0, 1);
			const lfo = new LFO(4, 0, 1).connect(gain.gain, 0, 1);
			const scale = new Scale(0, 1).connect(gain.gain, 0, 1);

			env.disconnect(gain.gain);
			expect(gain.gain.overridden).to.be.true;
			lfo.disconnect(gain.gain);
			expect(gain.gain.overridden).to.be.true;
			scale.disconnect(gain.gain);
			expect(gain.gain.overridden).to.be.false;
			expect(gain.gain.value).to.be.closeTo(0.5, 0.01);

			// No-arg disconnect() on SignalOperator, Envelope, and LFO
			scale.connect(gain.gain);
			env.connect(gain.gain);
			lfo.connect(gain.gain);
			expect(gain.gain.overridden).to.be.true;
			scale.disconnect();
			expect(gain.gain.overridden).to.be.true;
			env.disconnect();
			expect(gain.gain.overridden).to.be.true;
			lfo.disconnect();
			expect(gain.gain.overridden).to.be.false;
			expect(gain.gain.value).to.be.closeTo(0.5, 0.01);

			env.dispose();
			lfo.dispose();
			scale.dispose();
			gain.dispose();
		});

		it("restores audio output and handles mixed fan-in across Signal, Envelope, FrequencyEnvelope, AmplitudeEnvelope, LFO, and SignalOperators", async () => {
			// Mixed fan-in audio verification with Envelope, LFO, Scale, Signal
			await ConstantOutput((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				const sig = new Signal({ context, value: 1 }).connect(target);
				const env = new Envelope({
					context,
					attack: 0,
					sustain: 1,
				}).connect(target);
				env.triggerAttack(0);
				const lfo = new LFO({
					context,
					frequency: 4,
					min: 10,
					max: 20,
				})
					.start(0)
					.connect(target);
				const scaleInput = new Signal({ context, value: 0.5 });
				const scale = new Scale({
					context,
					min: 10,
					max: 20,
				}).connect(target);
				scaleInput.connect(scale);

				// Dispose LFO, Scale, Envelope — only sig (value 1) remains
				lfo.dispose();
				expect(target.overridden).to.be.true;
				scale.dispose();
				expect(target.overridden).to.be.true;
				env.dispose();
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);
			}, 1);

			await ConstantOutput((context) => {
				const target = new Signal({
					context,
					value: 4,
				}).toDestination();
				const sig = new Signal({ context, value: 1 }).connect(target);
				const env = new Envelope({
					context,
					attack: 0,
					sustain: 1,
				}).connect(target);
				env.triggerAttack(0);
				const lfo = new LFO({
					context,
					frequency: 4,
					min: 10,
					max: 20,
				})
					.start(0)
					.connect(target);
				const scale = new Scale({
					context,
					min: 10,
					max: 20,
				}).connect(target);

				lfo.dispose();
				scale.dispose();
				env.dispose();
				sig.dispose();
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(4);
			}, 4);

			// No-arg disconnect() on sigA while fanned-in on target1 and sole driver of target2
			await ConstantOutput((context) => {
				const target1 = new Signal({
					context,
					value: 4,
				}).toDestination();
				const target2 = new Signal({
					context,
					value: 3,
				}).toDestination();
				const sigA = new Signal({ context, value: 1 })
					.connect(target1)
					.connect(target2);
				const sigB = new Signal({ context, value: 2 }).connect(target1);

				sigA.disconnect();
				expect(target1.overridden).to.be.true;
				expect(target1.value).to.equal(0);
				expect(target2.overridden).to.be.false;
				expect(target2.value).to.equal(3);
			}, 5); // target1 outputs sigB (2) + target2 restored (3) = 5

			// Additional subclasses: FrequencyEnvelope, AmplitudeEnvelope, ScaleExp, WaveShaper, Zero
			const osc = new Oscillator(440);
			const freqEnv = new FrequencyEnvelope().connect(osc.frequency);
			const ampEnv = new AmplitudeEnvelope().connect(osc.frequency);
			const scaleExp = new ScaleExp(100, 200, 2).connect(osc.frequency);
			const waveShaper = new WaveShaper((v) => v).connect(osc.frequency);
			const zero = new Zero().connect(osc.frequency);

			expect(osc.frequency.overridden).to.be.true;
			expect(osc.frequency.value).to.equal(0);

			freqEnv.dispose();
			freqEnv.dispose();
			expect(osc.frequency.overridden).to.be.true;
			ampEnv.dispose();
			ampEnv.dispose();
			expect(osc.frequency.overridden).to.be.true;
			scaleExp.dispose();
			scaleExp.dispose();
			expect(osc.frequency.overridden).to.be.true;
			waveShaper.dispose();
			waveShaper.dispose();
			expect(osc.frequency.overridden).to.be.true;
			zero.dispose();
			zero.dispose();

			expect(osc.frequency.overridden).to.be.false;
			expect(osc.frequency.value).to.be.closeTo(440, 0.01);
			osc.dispose();
		});

		it("preserves active AudioParam override when Param promotion fails on minValue rollback", async () => {
			// Distinct signal failing promotion on a Param with minValue > 0
			await ConstantOutput((context) => {
				const nativeGain = context.createGain();
				nativeGain.gain.value = 10;
				const carrier = new Signal({ context, value: 1 });
				connect(carrier, nativeGain);
				connect(nativeGain, context.destination);
				const param = new Param({
					context,
					minValue: 5,
					param: nativeGain.gain,
					value: 10,
				});
				const sigA = new Signal({ context, value: 1 }).connect(
					nativeGain.gain
				);
				const sigB = new Signal({ context, value: 2 });

				expect(() => sigB.connect(param)).to.throw(RangeError);
				expect(param.overridden).to.be.false;
				expect(param.value).to.equal(10);
				expect(sigA.disposed).to.be.false;
			}, 1);

			// Same source failing promotion keeps its AudioParam override and restores on dispose
			await ConstantOutput((context) => {
				const nativeGain = context.createGain();
				nativeGain.gain.value = 10;
				const carrier = new Signal({ context, value: 1 });
				connect(carrier, nativeGain);
				connect(nativeGain, context.destination);
				const param = new Param({
					context,
					minValue: 5,
					param: nativeGain.gain,
					value: 10,
				});
				const sigA = new Signal({ context, value: 1 }).connect(
					nativeGain.gain
				);

				expect(() => sigA.connect(param)).to.throw(RangeError);
				expect(param.overridden).to.be.false;
				expect(param.value).to.equal(10);
			}, 1);

			await ConstantOutput((context) => {
				const nativeGain = context.createGain();
				nativeGain.gain.value = 10;
				const carrier = new Signal({ context, value: 1 });
				connect(carrier, nativeGain);
				connect(nativeGain, context.destination);
				const param = new Param({
					context,
					minValue: 5,
					param: nativeGain.gain,
					value: 10,
				});
				const sigA = new Signal({ context, value: 1 }).connect(
					nativeGain.gain
				);

				expect(() => sigA.connect(param)).to.throw(RangeError);
				sigA.dispose();
			}, 10);
		});

		it("reference-counts swappable Signal, Param, and raw AudioParam across context resume", async () => {
			const ctx = new Context({ clockSource: "offline" });
			let target: Signal | undefined;
			let sigA: Signal | undefined;
			let sigB: Signal | undefined;
			let sigC: Signal | undefined;
			try {
				expect(ctx.state).to.equal("suspended");
				target = new Signal({ context: ctx, value: 4 });
				const targetParam = target.input as Param;
				const placeholderOffset = targetParam._getNativeParam();

				sigA = new Signal({ context: ctx, value: 1 }).connect(target);
				sigB = new Signal({ context: ctx, value: 2 }).connect(
					target.input
				);
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);

				await ctx.resume();
				const rawOffset = targetParam._getNativeParam();
				expect(rawOffset).to.not.equal(placeholderOffset);

				const rawSetValueSpy = sinon.spy(rawOffset, "setValueAtTime");
				const rawCancelSpy = sinon.spy(
					rawOffset,
					"cancelScheduledValues"
				);

				sigC = new Signal({ context: ctx, value: 3 }).connect(
					rawOffset
				);

				sigA.dispose();
				sigB.dispose();
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);
				expect(rawSetValueSpy.calledWith(4)).to.be.false;
				expect(rawSetValueSpy.lastCall?.calledWithExactly(0, 0)).to.be
					.true;

				const cancelCountBeforeFinalDispose = rawCancelSpy.callCount;
				sigC.dispose();
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(4);
				expect(rawCancelSpy.callCount).to.be.greaterThan(
					cancelCountBeforeFinalDispose
				);
				expect(rawCancelSpy.lastCall?.calledWithExactly(0)).to.be.true;
				expect(rawSetValueSpy.lastCall?.calledWithExactly(4, 0)).to.be
					.true;
			} finally {
				sinon.restore();
				sigA?.dispose();
				sigB?.dispose();
				sigC?.dispose();
				target?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("isolates override state across FeedbackCombFilter params sharing a dummy AudioParam", async () => {
			const comb = new FeedbackCombFilter({
				delayTime: 0.1,
				resonance: 0.5,
			});
			const sigA = new Signal(0.05);
			const sigB = new Signal(0.8);
			try {
				expect(comb.delayTime._getNativeParam()).to.equal(
					comb.resonance._getNativeParam()
				);

				sigA.connect(comb.delayTime);
				expect(comb.delayTime.overridden).to.be.true;
				expect(comb.delayTime.value).to.equal(0);
				expect(comb.resonance.overridden).to.be.false;
				expect(comb.resonance.value).to.be.closeTo(0.5, 0.001);

				sigB.connect(comb.resonance);
				expect(comb.delayTime.overridden).to.be.true;
				expect(comb.delayTime.value).to.equal(0);
				expect(comb.resonance.overridden).to.be.true;
				expect(comb.resonance.value).to.equal(0);

				sigA.dispose();
				expect(comb.delayTime.overridden).to.be.false;
				expect(comb.delayTime.value).to.be.closeTo(0.1, 0.001);
				expect(comb.resonance.overridden).to.be.true;
				expect(comb.resonance.value).to.equal(0);

				sigB.dispose();
				expect(comb.delayTime.overridden).to.be.false;
				expect(comb.delayTime.value).to.be.closeTo(0.1, 0.001);
				expect(comb.resonance.overridden).to.be.false;
				expect(comb.resonance.value).to.be.closeTo(0.5, 0.001);
			} finally {
				sigA.dispose();
				sigB.dispose();
				comb.dispose();
			}

			// Verify dual modulation also survives worklet onReady() swap and overrides feedback cleanly
			let postReadyComb: FeedbackCombFilter | undefined;
			let postReadySigDelay: Signal | undefined;
			let postReadySigResonance: Signal | undefined;
			try {
				const buffer = await Offline((context) => {
					postReadyComb = new FeedbackCombFilter({
						context,
						delayTime: 0.2,
						resonance: 0.5,
					}).toDestination();
					postReadySigDelay = new Signal({
						context,
						value: 0.1,
					}).connect(postReadyComb.delayTime);
					postReadySigResonance = new Signal({
						context,
						value: 0.25,
					}).connect(postReadyComb.resonance);
					const pulse = new Signal({ context, value: 0 }).connect(
						postReadyComb
					);
					pulse.setValueAtTime(1, 0);
					pulse.setValueAtTime(0, 0.1);
				}, 0.35);

				expect(buffer.getValueAtTime(0.12)).to.be.closeTo(1, 0.01);
				expect(buffer.getValueAtTime(0.22)).to.be.closeTo(0.25, 0.01);
				expect(postReadyComb!.delayTime.overridden).to.be.true;
				expect(postReadyComb!.resonance.overridden).to.be.true;
				expect(postReadyComb!.delayTime._getNativeParam()).to.not.equal(
					postReadyComb!.resonance._getNativeParam()
				);

				postReadySigDelay!.dispose();
				postReadySigResonance!.dispose();
				expect(postReadyComb!.delayTime.overridden).to.be.false;
				expect(postReadyComb!.delayTime.value).to.be.closeTo(
					0.2,
					0.001
				);
				expect(postReadyComb!.resonance.overridden).to.be.false;
				expect(postReadyComb!.resonance.value).to.be.closeTo(
					0.5,
					0.001
				);
			} finally {
				postReadySigDelay?.dispose();
				postReadySigResonance?.dispose();
				postReadyComb?.dispose();
			}
		});

		it("does not leak pre-swap placeholder AudioParam override ref-count across context resume", async () => {
			const ctx = new Context({ clockSource: "offline" });
			let target: Signal | undefined;
			let sigA: Signal | undefined;
			let sigOld: Signal | undefined;
			try {
				expect(ctx.state).to.equal("suspended");
				target = new Signal({ context: ctx, value: 4 });
				const targetParam = target.input as Param;
				const placeholderOffset = targetParam._getNativeParam();

				sigA = new Signal({ context: ctx, value: 1 }).connect(target);
				sigOld = new Signal({ context: ctx, value: 2 }).connect(
					placeholderOffset
				);
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);

				await ctx.resume();
				const rawOffset = targetParam._getNativeParam();
				expect(rawOffset).to.not.equal(placeholderOffset);

				const rawSetValueSpy = sinon.spy(rawOffset, "setValueAtTime");
				const rawCancelSpy = sinon.spy(
					rawOffset,
					"cancelScheduledValues"
				);
				const placeholderSetValueSpy = sinon.spy(
					placeholderOffset,
					"setValueAtTime"
				);
				const placeholderCancelSpy = sinon.spy(
					placeholderOffset,
					"cancelScheduledValues"
				);

				sigA.dispose();
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(4);
				expect(rawCancelSpy.calledWithExactly(0)).to.be.true;
				expect(rawSetValueSpy.lastCall?.calledWithExactly(4, 0)).to.be
					.true;

				const rawSetValueCallCount = rawSetValueSpy.callCount;
				sigOld.dispose();
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(4);
				expect(rawSetValueSpy.callCount).to.equal(rawSetValueCallCount);
				expect(placeholderCancelSpy.calledWithExactly(0)).to.be.true;
				expect(placeholderSetValueSpy.lastCall?.calledWithExactly(4, 0))
					.to.be.true;
			} finally {
				sinon.restore();
				sigA?.dispose();
				sigOld?.dispose();
				target?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("preserves pre-existing raw AudioParam override across Param.setParam() and restores on dispose", async () => {
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const dummyGain = context.createGain();
				const realGain = context.createGain();
				realGain.gain.value = 1;
				carrier.connect(realGain);
				connect(realGain, context.destination);

				const swappable = new Param({
					context,
					param: dummyGain.gain,
					swappable: true,
					value: 4,
				});
				const sigC = new Signal({ context, value: 3 }).connect(
					realGain.gain
				);

				swappable.setParam(realGain.gain);
				expect(swappable.overridden).to.be.true;
				expect(swappable.value).to.equal(0);
				expect(sigC.disposed).to.be.false;
			}, 3);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const dummyGain = context.createGain();
				const realGain = context.createGain();
				realGain.gain.value = 1;
				carrier.connect(realGain);
				connect(realGain, context.destination);

				const swappable = new Param({
					context,
					param: dummyGain.gain,
					swappable: true,
					value: 4,
				});
				const sigC = new Signal({ context, value: 3 }).connect(
					realGain.gain
				);

				swappable.setParam(realGain.gain);
				expect(swappable.overridden).to.be.true;
				expect(swappable.value).to.equal(0);

				sigC.dispose();
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(4);
			}, 4);
		});

		it("overrides decibels Params to linear 0 (-Infinity dB) via Param, raw AudioParam, and setParam()", async () => {
			// Direct Param<"decibels"> override must output 0.25, not dbToGain(0) + 0.25 = 1.25
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const vol = new Volume({ context, volume: -6 }).toDestination();
				carrier.connect(vol);
				const mod = new Signal({ context, value: 0.25 }).connect(
					vol.volume
				);
				expect(vol.volume.overridden).to.be.true;
				expect(vol.volume.value).to.equal(-Infinity);
				expect(mod.disposed).to.be.false;
			}, 0.25);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const vol = new Volume({ context, volume: -6 }).toDestination();
				carrier.connect(vol);
				const mod = new Signal({ context, value: 0.25 }).connect(
					vol.volume
				);
				mod.dispose();
				expect(vol.volume.overridden).to.be.false;
				expect(vol.volume.value).to.be.closeTo(-6, 0.01);
			}, dbToGain(-6));

			// Direct raw AudioParam override keeps attached decibels Param in sync at -Infinity dB
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const vol = new Volume({ context, volume: -6 }).toDestination();
				carrier.connect(vol);
				const mod = new Signal({ context, value: 0.25 }).connect(
					vol.volume.input
				);
				expect(vol.volume.overridden).to.be.true;
				expect(vol.volume.value).to.equal(-Infinity);
				expect(mod.disposed).to.be.false;
			}, 0.25);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const vol = new Volume({ context, volume: -6 }).toDestination();
				carrier.connect(vol);
				const mod = new Signal({ context, value: 0.25 }).connect(
					vol.volume.input
				);
				mod.dispose();
				expect(vol.volume.overridden).to.be.false;
				expect(vol.volume.value).to.be.closeTo(-6, 0.01);
			}, dbToGain(-6));

			// Swappable decibels Param keeps linear 0 across setParam()
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const dummyGain = context.createGain();
				const realGain = context.createGain();
				carrier.connect(realGain);
				connect(realGain, context.destination);

				const swappable = new Param<"decibels">({
					context,
					param: dummyGain.gain,
					swappable: true,
					units: "decibels",
					value: -6,
				});
				const mod = new Signal({ context, value: 0.25 }).connect(
					swappable
				);
				swappable.setParam(realGain.gain);
				expect(swappable.overridden).to.be.true;
				expect(swappable.value).to.equal(-Infinity);
				expect(mod.disposed).to.be.false;
			}, 0.25);
		});

		it("preserves raw AudioParam override and scheduled automation when minValue > 0 Param attaches or swaps", async () => {
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const dummyGain = context.createGain();
				const realGain = context.createGain();
				realGain.gain.value = 1;
				carrier.connect(realGain);
				connect(realGain, context.destination);

				const swappable = new Param({
					context,
					minValue: 5,
					param: dummyGain.gain,
					swappable: true,
					value: 10,
				});
				swappable.setValueAtTime(10, 0);
				swappable.setValueAtTime(20, 0.05);

				const sigC = new Signal({ context, value: 3 }).connect(
					realGain.gain
				);
				swappable.setParam(realGain.gain);

				// minValue > 0 Param must NOT be forced to 0 or clobber realGain.gain to 10
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(10);
				expect(swappable.getValueAtTime(0.06)).to.equal(20);

				const sigD = new Signal({ context, value: 2 });
				expect(() => sigD.connect(swappable)).to.throw(RangeError);
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(10);
				expect(swappable.getValueAtTime(0.06)).to.equal(20);
				expect(sigC.disposed).to.be.false;
			}, 3);

			// Failed connect on a ranged Signal must not wipe its scheduled future automation
			const rangedTarget = new Signal({ value: 10, minValue: 5 });
			rangedTarget.setValueAtTime(10, 0);
			rangedTarget.setValueAtTime(20, 0.05);
			const rangedMod = new Signal(2);
			expect(() => rangedMod.connect(rangedTarget)).to.throw(RangeError);
			expect(rangedTarget.overridden).to.be.false;
			expect(rangedTarget.getValueAtTime(0.06)).to.equal(20);
			rangedMod.dispose();
			rangedTarget.dispose();
		});

		it("recovers pre-override raw value when Param disposes or swaps away before raw AudioParam signal disposes", async () => {
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				nativeGain.gain.value = 4;
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const param = new Param({
					context,
					param: nativeGain.gain,
					value: 4,
				});
				const sigA = new Signal({ context, value: 1 }).connect(param);
				const sigB = new Signal({ context, value: 2 }).connect(
					nativeGain.gain
				);

				param.dispose();
				sigA.dispose();
				sigB.dispose();
			}, 4);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				const otherGain = context.createGain();
				nativeGain.gain.value = 4;
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const swappable = new Param({
					context,
					param: nativeGain.gain,
					swappable: true,
					value: 4,
				});
				const sigA = new Signal({ context, value: 1 }).connect(
					swappable
				);
				const sigB = new Signal({ context, value: 2 }).connect(
					nativeGain.gain
				);

				swappable.setParam(otherGain.gain);
				sigA.dispose();
				sigB.dispose();
			}, 4);
		});

		it("suppresses newly constructed Param on raw-overridden AudioParam and protects active Param overrides across setParam()", async () => {
			// Constructing a Param on an already raw-overridden AudioParam preserves the override
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				nativeGain.gain.value = 1;
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const sigC = new Signal({ context, value: 3 }).connect(
					nativeGain.gain
				);
				const param = new Param({
					context,
					param: nativeGain.gain,
					value: 4,
				});
				expect(param.overridden).to.be.true;
				expect(param.value).to.equal(0);
				expect(sigC.disposed).to.be.false;
			}, 3);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				nativeGain.gain.value = 1;
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const sigC = new Signal({ context, value: 3 }).connect(
					nativeGain.gain
				);
				const param = new Param({
					context,
					param: nativeGain.gain,
					value: 4,
				});
				sigC.dispose();
				expect(param.overridden).to.be.false;
				expect(param.value).to.equal(4);
			}, 4);

			// Un-overridden swappable Param swapping onto an AudioParam with another active Param override must not clobber it
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const dummyGain = context.createGain();
				const realGain = context.createGain();
				realGain.gain.value = 1;
				carrier.connect(realGain);
				connect(realGain, context.destination);

				const param1 = new Param({
					context,
					param: realGain.gain,
					value: 4,
				});
				const sigA = new Signal({ context, value: 2 }).connect(param1);
				const swappable = new Param({
					context,
					param: dummyGain.gain,
					swappable: true,
					value: 5,
				});

				swappable.setParam(realGain.gain);
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(5);
				expect(param1.overridden).to.be.true;
				expect(sigA.disposed).to.be.false;
			}, 2);
		});

		it("restores zero-count swappable Param when swapping off a raw-overridden placeholder on resume", async () => {
			const ctx = new Context({ clockSource: "offline" });
			let target: Signal | undefined;
			let sigA: Signal | undefined;
			let sigOld: Signal | undefined;
			try {
				expect(ctx.state).to.equal("suspended");
				target = new Signal({ context: ctx, value: 4 });
				const targetParam = target.input as Param;
				const placeholderOffset = targetParam._getNativeParam();

				sigA = new Signal({ context: ctx, value: 1 }).connect(target);
				sigOld = new Signal({ context: ctx, value: 2 }).connect(
					placeholderOffset
				);

				// Dispose sigA before resume: target stays suppressed while placeholderOffset is raw-overridden
				sigA.dispose();
				expect(target.overridden).to.be.true;
				expect(target.value).to.equal(0);

				const placeholderSetValueSpy = sinon.spy(
					placeholderOffset,
					"setValueAtTime"
				);
				const placeholderCancelSpy = sinon.spy(
					placeholderOffset,
					"cancelScheduledValues"
				);
				const offsetSpies = new Map<
					AudioParam,
					{
						setValueAtTime: sinon.SinonSpy;
						cancelScheduledValues: sinon.SinonSpy;
					}
				>();
				const origCreateConstantSource =
					ctx.createConstantSource.bind(ctx);
				sinon.stub(ctx, "createConstantSource").callsFake(() => {
					const cs = origCreateConstantSource();
					offsetSpies.set(cs.offset, {
						cancelScheduledValues: sinon.spy(
							cs.offset,
							"cancelScheduledValues"
						),
						setValueAtTime: sinon.spy(cs.offset, "setValueAtTime"),
					});
					return cs;
				});

				// Resuming swaps targetParam onto un-overridden rawOffset, restoring target immediately
				await ctx.resume();
				const rawOffset = targetParam._getNativeParam();
				expect(rawOffset).to.not.equal(placeholderOffset);
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(4);

				const rawSpies = offsetSpies.get(rawOffset);
				expect(rawSpies).to.not.be.undefined;
				expect(rawSpies!.cancelScheduledValues.calledWithExactly(0)).to
					.be.true;
				expect(rawSpies!.setValueAtTime.calledWithExactly(4, 0)).to.be
					.true;
				expect(rawSpies!.setValueAtTime.calledWith(0)).to.be.false;

				// Disposing sigOld restores placeholderOffset to 4 without disturbing target or rawOffset
				const rawSetValueCallCount = rawSpies!.setValueAtTime.callCount;
				sigOld.dispose();
				expect(placeholderCancelSpy.calledWithExactly(0)).to.be.true;
				expect(placeholderSetValueSpy.lastCall?.calledWithExactly(4, 0))
					.to.be.true;
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(4);
				expect(rawSpies!.setValueAtTime.callCount).to.equal(
					rawSetValueCallCount
				);
			} finally {
				sinon.restore();
				sigA?.dispose();
				sigOld?.dispose();
				target?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("renders restored DSP output when zero-count swappable Param swaps off a raw-overridden placeholder", async () => {
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const placeholderGain = context.createGain();
				const realGain = context.createGain();
				carrier.connect(realGain);
				connect(realGain, context.destination);

				const swappable = new Param({
					context,
					param: placeholderGain.gain,
					swappable: true,
					value: 4,
				});
				const sigA = new Signal({ context, value: 1 }).connect(
					swappable
				);
				const sigOld = new Signal({ context, value: 2 }).connect(
					placeholderGain.gain
				);

				sigA.dispose();
				expect(swappable.overridden).to.be.true;
				expect(swappable.value).to.equal(0);

				swappable.setParam(realGain.gain);
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(4);

				sigOld.dispose();
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(4);
			}, 4);
		});

		it("recovers scheduled Param raw value for direct AudioParam override without manual native .value assignment", async () => {
			// minValue > 0 Param (value: 10) without manual nativeGain.gain.value = 10
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const param = new Param({
					context,
					minValue: 5,
					param: nativeGain.gain,
					value: 10,
				});
				const sig = new Signal({ context, value: 3 }).connect(
					nativeGain.gain
				);
				expect(param.overridden).to.be.false;
				expect(param.value).to.equal(10);

				sig.dispose();
				expect(param.overridden).to.be.false;
				expect(param.value).to.equal(10);
			}, 10);

			// Un-overridden swappable Param (value: 4) without manual nativeGain.gain.value = 4,
			// swapped away before raw signal disposes
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				const otherGain = context.createGain();
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const swappable = new Param({
					context,
					param: nativeGain.gain,
					swappable: true,
					value: 4,
				});
				const sig = new Signal({ context, value: 3 }).connect(
					nativeGain.gain
				);
				expect(swappable.overridden).to.be.true;
				expect(swappable.value).to.equal(0);

				swappable.setParam(otherGain.gain);
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(4);

				sig.dispose();
			}, 4);

			// Unscheduled Param (no value option) falls back to native AudioParam.value
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				nativeGain.gain.value = 7;
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const param = new Param({
					context,
					minValue: 5,
					param: nativeGain.gain,
				});
				const sig = new Signal({ context, value: 3 }).connect(
					nativeGain.gain
				);
				expect(param.overridden).to.be.false;

				sig.dispose();
			}, 7);

			// Failed direct raw AudioParam override on an un-overridden attached Param rolls back to originalValue (4), not 0
			await ConstantOutput((context) => {
				try {
					const carrier = new Signal({ context, value: 1 });
					const nativeGain = context.createGain();
					carrier.connect(nativeGain);
					connect(nativeGain, context.destination);

					const param = new Param({
						context,
						param: nativeGain.gain,
						value: 4,
					});
					const origSetValueAtTime =
						nativeGain.gain.setValueAtTime.bind(nativeGain.gain);
					sinon
						.stub(nativeGain.gain, "setValueAtTime")
						.callsFake((value, startTime) => {
							if (value === 0) {
								throw new Error(
									"forced raw setValueAtTime failure"
								);
							}
							return origSetValueAtTime(value, startTime);
						});
					const sig = new Signal({ context, value: 3 });
					expect(() => sig.connect(nativeGain.gain)).to.throw(
						"forced raw setValueAtTime failure"
					);
					expect(param.overridden).to.be.false;
					expect(param.value).to.equal(4);
				} finally {
					sinon.restore();
				}
			}, 4);
		});

		it("restores old AudioParam and cancels stale automation on overridden swappable Param swap and dispose", async () => {
			// Swapping an actively overridden swappable Param restores gainA.gain immediately
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainA = context.createGain();
				const gainB = context.createGain();
				carrier.connect(gainA);
				connect(gainA, context.destination);

				const swappable = new Param({
					context,
					param: gainA.gain,
					swappable: true,
					value: 4,
				});
				const sig = new Signal({ context, value: 2 }).connect(
					swappable
				);
				expect(swappable.overridden).to.be.true;

				swappable.setParam(gainB.gain);
				expect(swappable.overridden).to.be.true;
				expect(swappable.value).to.equal(0);
				expect(sig.disposed).to.be.false;
			}, 4);

			// Swapping an actively overridden swappable Param onto gainB.gain cancels stale future automation
			const swappedTargetBuffer = await Offline(
				(context) => {
					const carrier = new Signal({ context, value: 1 });
					const gainA = context.createGain();
					const gainB = context.createGain();
					gainB.gain.setValueAtTime(1, 0);
					gainB.gain.setValueAtTime(9, 0.02);
					carrier.connect(gainB);
					connect(gainB, context.destination);

					const swappable = new Param({
						context,
						param: gainA.gain,
						swappable: true,
						value: 4,
					});
					const sig = new Signal({ context, value: 2 }).connect(
						swappable
					);

					swappable.setParam(gainB.gain);
					expect(swappable.overridden).to.be.true;
					expect(swappable.value).to.equal(0);
					expect(sig.disposed).to.be.false;
				},
				0.05,
				1
			);
			expect(swappedTargetBuffer.getValueAtTime(0.005)).to.be.closeTo(
				2,
				0.01
			);
			expect(swappedTargetBuffer.getValueAtTime(0.035)).to.be.closeTo(
				2,
				0.01
			);

			// Disposing an actively overridden swappable Param restores gainA.gain
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainA = context.createGain();
				carrier.connect(gainA);
				connect(gainA, context.destination);

				const swappable = new Param({
					context,
					param: gainA.gain,
					swappable: true,
					value: 4,
				});
				const sig = new Signal({ context, value: 2 }).connect(
					swappable
				);
				expect(swappable.overridden).to.be.true;

				swappable.dispose();
				expect(sig.disposed).to.be.false;
			}, 4);

			// Disposing a non-swappable Param leaves sig directly connected to gainA.gain, so gainA.gain stays 0
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainA = context.createGain();
				carrier.connect(gainA);
				connect(gainA, context.destination);

				const param = new Param({
					context,
					param: gainA.gain,
					value: 4,
				});
				const sig = new Signal({ context, value: 2 }).connect(param);
				expect(param.overridden).to.be.true;

				param.dispose();
				expect(sig.disposed).to.be.false;
			}, 2);
		});

		it("restores backing AudioParam original value when signals disconnect or dispose after a non-swappable Param is disposed", async () => {
			// Case A: sig.connect(param), param.dispose(), sig.dispose() restores nativeParam to 4
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainA = context.createGain();
				gainA.gain.value = 4;
				carrier.connect(gainA);
				connect(gainA, context.destination);

				const param = new Param({
					context,
					param: gainA.gain,
					value: 4,
				});
				const sig = new Signal({ context, value: 2 }).connect(param);
				expect(param.overridden).to.be.true;

				param.dispose();
				sig.dispose();
			}, 4);

			// Case B: without manual gainB.gain.value assignment, paramB.dispose() transfers originalRawValue (4)
			// so a subsequent raw AudioParam connection preserves and restores 4 instead of native default 1
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainB = context.createGain();
				carrier.connect(gainB);
				connect(gainB, context.destination);

				const paramB = new Param({
					context,
					param: gainB.gain,
					value: 4,
				});
				const sigA = new Signal({ context, value: 2 }).connect(paramB);
				paramB.dispose();

				const sigB = new Signal({ context, value: 3 }).connect(
					gainB.gain
				);
				sigA.dispose();
				sigB.dispose();
			}, 4);

			// Case C: fan-in keeps backing AudioParam at 0 while a second signal remains, then restores 4
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainC = context.createGain();
				carrier.connect(gainC);
				connect(gainC, context.destination);

				const paramC = new Param({
					context,
					param: gainC.gain,
					value: 4,
				});
				const sig1 = new Signal({ context, value: 2 }).connect(paramC);
				const sig2 = new Signal({ context, value: 3 }).connect(paramC);
				paramC.dispose();

				sig1.disconnect(gainC.gain);
				expect(sig2.disposed).to.be.false;
			}, 3);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainC = context.createGain();
				carrier.connect(gainC);
				connect(gainC, context.destination);

				const paramC = new Param({
					context,
					param: gainC.gain,
					value: 4,
				});
				const sig1 = new Signal({ context, value: 2 }).connect(paramC);
				const sig2 = new Signal({ context, value: 3 }).connect(paramC);
				paramC.dispose();

				sig1.disconnect(gainC.gain);
				sig2.disconnect(paramC);
			}, 4);

			// No-arg disconnect() restores backing AudioParam after non-swappable Param dispose
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainNoArg = context.createGain();
				carrier.connect(gainNoArg);
				connect(gainNoArg, context.destination);

				const paramNoArg = new Param({
					context,
					param: gainNoArg.gain,
					value: 4,
				});
				const sig = new Signal({ context, value: 2 }).connect(
					paramNoArg
				);
				paramNoArg.dispose();

				sig.disconnect();
			}, 4);

			// Case D: decibels non-swappable Param (Volume) restores raw linear gain dbToGain(-6) instead of 0
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const vol = new Volume({ context, volume: -6 }).toDestination();
				carrier.connect(vol);
				const sig = new Signal({ context, value: 0.25 }).connect(
					vol.volume
				);
				expect(vol.volume.overridden).to.be.true;
				expect(vol.volume.value).to.equal(-Infinity);

				vol.volume.dispose();
				sig.dispose();
			}, dbToGain(-6));

			// Pre-existing raw AudioParam override alongside Param override keeps backing AudioParam at 0
			// when raw signal disposes after non-swappable Param dispose, then restores 4 when Param signal disposes
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainE = context.createGain();
				carrier.connect(gainE);
				connect(gainE, context.destination);

				const paramE = new Param({
					context,
					param: gainE.gain,
					value: 4,
				});
				const sigA = new Signal({ context, value: 2 }).connect(paramE);
				const sigB = new Signal({ context, value: 3 }).connect(
					gainE.gain
				);
				paramE.dispose();

				sigB.dispose();
				expect(sigA.disposed).to.be.false;
			}, 2);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainE = context.createGain();
				carrier.connect(gainE);
				connect(gainE, context.destination);

				const paramE = new Param({
					context,
					param: gainE.gain,
					value: 4,
				});
				const sigA = new Signal({ context, value: 2 }).connect(paramE);
				const sigB = new Signal({ context, value: 3 }).connect(
					gainE.gain
				);
				paramE.dispose();

				sigB.dispose();
				sigA.dispose();
			}, 4);

			// Newly attached Param on the backing AudioParam after non-swappable Param dispose is suppressed
			// while the original signal remains connected, then restored when the signal disposes
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainF = context.createGain();
				carrier.connect(gainF);
				connect(gainF, context.destination);

				const paramF = new Param({
					context,
					param: gainF.gain,
					value: 4,
				});
				const sig = new Signal({ context, value: 2 }).connect(paramF);
				paramF.dispose();

				const replacement = new Param({
					context,
					param: gainF.gain,
					value: 8,
				});
				expect(replacement.overridden).to.be.true;
				expect(replacement.value).to.equal(0);
				expect(sig.disposed).to.be.false;
			}, 2);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainF = context.createGain();
				carrier.connect(gainF);
				connect(gainF, context.destination);

				const paramF = new Param({
					context,
					param: gainF.gain,
					value: 4,
				});
				const sig = new Signal({ context, value: 2 }).connect(paramF);
				paramF.dispose();

				const replacement = new Param({
					context,
					param: gainF.gain,
					value: 8,
				});
				sig.dispose();
				expect(replacement.overridden).to.be.false;
				expect(replacement.value).to.equal(8);
			}, 8);

			// Connecting to an already-disposed non-swappable Param routes through rawOverrides and restores 4,
			// while connecting to an already-disposed swappable Param does not clobber the backing AudioParam
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainG = context.createGain();
				gainG.gain.value = 4;
				carrier.connect(gainG);
				connect(gainG, context.destination);

				const disposedParam = new Param({
					context,
					param: gainG.gain,
					value: 4,
				});
				disposedParam.dispose();

				const sig = new Signal({ context, value: 2 }).connect(
					disposedParam
				);
				sig.dispose();
			}, 4);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainH = context.createGain();
				carrier.connect(gainH);
				connect(gainH, context.destination);

				const disposedSwappable = new Param({
					context,
					param: gainH.gain,
					swappable: true,
					value: 4,
				});
				disposedSwappable.dispose();

				const sig = new Signal({ context, value: 2 }).connect(
					disposedSwappable
				);
				sig.dispose();
			}, 4);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainLive = context.createGain();
				carrier.connect(gainLive);
				connect(gainLive, context.destination);
				const liveParam = new Param({
					context,
					param: gainLive.gain,
					value: 5,
				});

				const gainDisposed = context.createGain();
				const disposedSwappable = new Param({
					context,
					param: gainDisposed.gain,
					swappable: true,
					value: 4,
				});
				disposedSwappable.dispose();

				const sig = new Signal({ context, value: 2 });
				sig.connect(liveParam);
				sig.connect(disposedSwappable);
				expect(() => sig.disconnect(disposedSwappable)).to.not.throw();
				expect(liveParam.overridden).to.be.true;
				sig.disconnect(liveParam);
				expect(liveParam.overridden).to.be.false;
				sig.dispose();
			}, 5);
		});

		it("overrides convert:false decibels Param to 0 and restores swappable Param via disconnect(swappable.input)", async () => {
			// units: "decibels", convert: false (minValue: -100, maxValue: 0, value: -24)
			// must override to 0 (not -Infinity) and restore -24
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const dbParam = new Param<"decibels">({
					context,
					convert: false,
					maxValue: 0,
					minValue: -100,
					param: nativeGain.gain,
					units: "decibels",
					value: -24,
				});
				const mod = new Signal({ context, value: -12 }).connect(
					dbParam
				);
				expect(dbParam.overridden).to.be.true;
				expect(dbParam.value).to.equal(0);
				expect(mod.disposed).to.be.false;
			}, -12);

			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const dbParam = new Param<"decibels">({
					context,
					convert: false,
					maxValue: 0,
					minValue: -100,
					param: nativeGain.gain,
					units: "decibels",
					value: -24,
				});
				const mod = new Signal({ context, value: -12 }).connect(
					dbParam
				);
				mod.dispose();
				expect(dbParam.overridden).to.be.false;
				expect(dbParam.value).to.equal(-24);
			}, -24);

			// Disconnecting via swappable.input (the internal GainNode) restores swappable Param
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const nativeGain = context.createGain();
				carrier.connect(nativeGain);
				connect(nativeGain, context.destination);

				const swappable = new Param({
					context,
					param: nativeGain.gain,
					swappable: true,
					value: 4,
				});
				const sig = new Signal({ context, value: 2 }).connect(
					swappable
				);
				expect(swappable.overridden).to.be.true;
				expect(swappable.value).to.equal(0);

				sig.disconnect(swappable.input);
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(4);
			}, 4);
		});

		it("preserves scheduled values across setParam(), disconnect(), and resume() when overridden is cleared to false", async () => {
			// Swapping an un-overridden Param applies its scheduled value onto newParam
			// so the connected Signal sums with it (2 + 5 = 7) instead of zeroing newParam
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainA = context.createGain();
				const gainB = context.createGain();
				carrier.connect(gainB);
				connect(gainB, context.destination);

				const swappable = new Param({
					context,
					param: gainA.gain,
					swappable: true,
					value: 4,
				});
				const mod = new Signal({ context, value: 2 }).connect(
					swappable
				);
				expect(swappable.overridden).to.be.true;

				swappable.overridden = false;
				swappable.setValueAtTime(5, 0);
				swappable.setParam(gainB.gain);
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(5);
				expect(mod.disposed).to.be.false;
			}, 7);

			// Swapping an un-overridden Param away from gainA leaves gainA at 5 instead of reverting to stale 4
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainA = context.createGain();
				const gainB = context.createGain();
				carrier.connect(gainA);
				connect(gainA, context.destination);

				const swappable = new Param({
					context,
					param: gainA.gain,
					swappable: true,
					value: 4,
				});
				const mod = new Signal({ context, value: 2 }).connect(
					swappable
				);
				swappable.overridden = false;
				swappable.setValueAtTime(5, 0);
				swappable.setParam(gainB.gain);
				expect(mod.disposed).to.be.false;
			}, 5);

			// Disconnecting after overridden = false preserves the scheduled value (5) instead of reverting to 4
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainA = context.createGain();
				const gainB = context.createGain();
				carrier.connect(gainB);
				connect(gainB, context.destination);

				const swappable = new Param({
					context,
					param: gainA.gain,
					swappable: true,
					value: 4,
				});
				const mod = new Signal({ context, value: 2 }).connect(
					swappable
				);
				swappable.overridden = false;
				swappable.setValueAtTime(5, 0);
				swappable.setParam(gainB.gain);

				mod.disconnect(swappable);
				expect(swappable.overridden).to.be.false;
				expect(swappable.value).to.equal(5);
			}, 5);

			// Raw AudioParam override alongside an un-overridden Param restores the Param's scheduled value (5)
			await ConstantOutput((context) => {
				const carrier = new Signal({ context, value: 1 });
				const gainA = context.createGain();
				carrier.connect(gainA);
				connect(gainA, context.destination);

				const param = new Param({
					context,
					param: gainA.gain,
					value: 4,
				});
				const mod = new Signal({ context, value: 2 }).connect(param);
				param.overridden = false;
				param.setValueAtTime(5, 0);

				const rawMod = new Signal({ context, value: 3 }).connect(
					gainA.gain
				);
				rawMod.dispose();
				expect(param.overridden).to.be.false;
				expect(mod.disposed).to.be.false;
			}, 7);

			// Suspended-context Signal with overridden = false applies its value on resume() and keeps it on disconnect()
			const ctx = new Context({ clockSource: "offline" });
			let mod: Signal | undefined;
			let target: Signal | undefined;
			try {
				expect(ctx.state).to.equal("suspended");
				const offsetSpies = new Map<
					AudioParam,
					{
						setValueAtTime: sinon.SinonSpy;
						cancelScheduledValues: sinon.SinonSpy;
					}
				>();
				const origCreateConstantSource =
					ctx.createConstantSource.bind(ctx);
				sinon.stub(ctx, "createConstantSource").callsFake(() => {
					const cs = origCreateConstantSource();
					offsetSpies.set(cs.offset, {
						cancelScheduledValues: sinon.spy(
							cs.offset,
							"cancelScheduledValues"
						),
						setValueAtTime: sinon.spy(cs.offset, "setValueAtTime"),
					});
					return cs;
				});

				mod = new Signal({ context: ctx, value: 2 });
				target = new Signal({ context: ctx, value: 0 });
				const targetParam = target.input as Param;
				const placeholderOffset = targetParam._getNativeParam();

				mod.connect(target);
				expect(target.overridden).to.be.true;
				target.overridden = false;
				target.setValueAtTime(-10, 0);

				await ctx.resume();
				const rawOffset = targetParam._getNativeParam();
				expect(rawOffset).to.not.equal(placeholderOffset);
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(-10);

				const rawSpies = offsetSpies.get(rawOffset);
				expect(rawSpies).to.not.be.undefined;
				expect(rawSpies!.setValueAtTime.callCount).to.be.greaterThan(0);
				expect(rawSpies!.setValueAtTime.lastCall.args[0]).to.equal(-10);
				expect(
					rawSpies!.setValueAtTime.lastCall.args[1]
				).to.be.at.least(0);
				expect(rawSpies!.setValueAtTime.calledWith(0)).to.be.false;

				const callsBeforeDisconnect =
					rawSpies!.setValueAtTime.callCount;
				mod.disconnect(target);
				expect(target.overridden).to.be.false;
				expect(target.value).to.equal(-10);
				expect(rawSpies!.setValueAtTime.callCount).to.equal(
					callsBeforeDisconnect
				);
			} finally {
				sinon.restore();
				mod?.dispose();
				target?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});
	});
});
