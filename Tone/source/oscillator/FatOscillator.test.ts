import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { Offline } from "../../../test/helper/Offline.js";
import { OscillatorTests } from "../../../test/helper/OscillatorTests.js";
import { SourceTests } from "../../../test/helper/SourceTests.js";
import { Merge } from "../../component/channel/Merge.js";
import { Signal } from "../../signal/Signal.js";
import { FatOscillator } from "./FatOscillator.js";
import { Oscillator } from "./Oscillator.js";

describe("FatOscillator", () => {
	// run the common tests
	BasicTests(FatOscillator);
	SourceTests(FatOscillator);
	OscillatorTests(FatOscillator);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const osc = new FatOscillator().toDestination();
				osc.start(0);
			},
			"fatOscillator.wav",
			0.2
		);
	});

	context("Detuned Oscillators", () => {
		it("can pass in parameters in the constructor", () => {
			const fatOsc = new FatOscillator({
				count: 4,
				spread: 25,
			});
			expect(fatOsc.spread).to.be.equal(25);
			expect(fatOsc.count).to.equal(4);
			fatOsc.dispose();
		});

		it("can set the partials and the count", () => {
			const fatOsc = new FatOscillator({
				count: 3,
			});
			fatOsc.partials = [0, 2, 3, 4];
			expect(fatOsc.partials).to.deep.equal([0, 2, 3, 4]);
			expect(fatOsc.partialCount).to.equal(4);
			expect(fatOsc.type).to.equal("custom");
			fatOsc.count = 4;
			expect(fatOsc.partials).to.deep.equal([0, 2, 3, 4]);
			expect(fatOsc.type).to.equal("custom");
			fatOsc.dispose();
		});

		it("can set the count after starting", () => {
			const fatOsc = new FatOscillator({
				count: 3,
			});
			fatOsc.start();
			fatOsc.count = 4;
			expect(fatOsc.count).to.equal(4);
			fatOsc.dispose();
		});

		it("correctly distributes the detune spread", () => {
			const fatOsc = new FatOscillator({
				count: 2,
				spread: 20,
			});
			// @ts-ignore
			expect(fatOsc._oscillators.length).to.equal(2);
			// @ts-ignore
			expect(fatOsc._oscillators[0].detune.value).to.equal(-10);
			// @ts-ignore
			expect(fatOsc._oscillators[1].detune.value).to.equal(10);
			fatOsc.dispose();
		});

		it("can get/set the baseType", () => {
			const osc = new FatOscillator();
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

	context("Disposal", () => {
		it("preserves external frequency and detune signal connections across count switches", async () => {
			const onstopSpy = sinon.spy();
			let frequencyProbe!: Signal<"frequency">;
			let detuneProbe!: Signal<"cents">;
			const buffer = await Offline(
				() => {
					const fat = new FatOscillator({
						detune: 25,
						frequency: 440,
						spread: 20,
						type: "sawtooth",
					});
					fat.onstop = onstopSpy;
					const merge = new Merge().toDestination();
					frequencyProbe = new Signal(100, "frequency");
					detuneProbe = new Signal(10, "cents");
					fat.frequency.connect(frequencyProbe);
					frequencyProbe.connect(merge, 0, 0);
					fat.detune.connect(detuneProbe);
					detuneProbe.connect(merge, 0, 1);
					fat.count = 5;
					fat.count = 2;
					fat.start(0);
					fat.count = 3;
					fat.count = 5;
					fat.count = 2;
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

		it("disposes cleanly when called twice after repeated live count switches", async () => {
			let fat!: FatOscillator;
			try {
				const oscDisposeSpy = sinon.spy(
					Oscillator.prototype,
					"dispose"
				);
				const onstopSpy = sinon.spy();
				await Offline(() => {
					fat = new FatOscillator({
						count: 3,
						frequency: 440,
					});
					fat.onstop = onstopSpy;
					fat.start(0);
					fat.count = 5;
					expect(oscDisposeSpy.callCount).to.equal(3);
					fat.count = 2;
					expect(oscDisposeSpy.callCount).to.equal(8);
					fat.count = 4;
					expect(oscDisposeSpy.callCount).to.equal(10);

					fat.dispose();
					expect(fat.disposed).to.be.true;
					expect(oscDisposeSpy.callCount).to.equal(14);

					fat.dispose();
					expect(fat.disposed).to.be.true;
					expect(oscDisposeSpy.callCount).to.equal(14);
				}, 0.1);
				expect(fat.disposed).to.be.true;
				expect(oscDisposeSpy.callCount).to.equal(14);
				expect(onstopSpy.called).to.be.false;
			} finally {
				sinon.restore();
			}
		});

		it("disposes cleanly even if frequency or detune was disconnected externally", () => {
			try {
				const oscDisposeSpy = sinon.spy(
					Oscillator.prototype,
					"dispose"
				);
				const fat = new FatOscillator({
					count: 3,
					frequency: 440,
				});
				fat.frequency.disconnect();
				fat.detune.disconnect();
				fat.count = 2;
				expect(oscDisposeSpy.callCount).to.equal(3);
				fat.frequency.disconnect();
				fat.dispose();
				expect(fat.disposed).to.be.true;
				expect(oscDisposeSpy.callCount).to.equal(5);
			} finally {
				sinon.restore();
			}
		});
	});
});
