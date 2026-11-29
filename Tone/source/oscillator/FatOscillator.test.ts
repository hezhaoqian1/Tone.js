import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { atTime, Offline } from "../../../test/helper/Offline.js";
import { OscillatorTests } from "../../../test/helper/OscillatorTests.js";
import { SourceTests } from "../../../test/helper/SourceTests.js";
import { Merge } from "../../component/channel/Merge.js";
import { Context } from "../../core/context/Context.js";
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

		it("preserves a pending scheduled stop when changing count while started", async () => {
			const onstopSpy = sinon.spy();
			const buffer = await Offline(() => {
				const fat = new FatOscillator(440, "sawtooth").toDestination();
				fat.onstop = onstopSpy;
				fat.start(0).stop(0.1);
				return atTime(0.05, () => {
					fat.count = 4;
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

		it("defers old oscillator disposal until after lookAhead + blockTime when changing count on a live context", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			let fat: FatOscillator | undefined;
			try {
				let fakeTime = 1.0;
				sinon.stub(ctx, "currentTime").get(() => fakeTime);
				sinon
					.stub(ctx, "now")
					.callsFake(() => fakeTime + ctx.lookAhead);

				const onstopSpy = sinon.spy();
				fat = new FatOscillator({
					context: ctx,
					count: 3,
					frequency: 440,
					onstop: onstopSpy,
				}).start(1.0);
				const oldOscillators = [
					...(fat as unknown as { _oscillators: Oscillator[] })
						._oscillators,
				];
				expect(oldOscillators.length).to.equal(3);
				const setTimeoutSpy = sinon.spy(ctx, "setTimeout");

				fat.count = 4;

				expect(fat.count).to.equal(4);
				expect(setTimeoutSpy.lastCall.args[1]).to.be.closeTo(
					0.1 + fat.blockTime,
					1e-9
				);
				expect(oldOscillators.every((osc) => !osc.disposed)).to.be.true;

				fakeTime = 1.05;
				ctx.emit("tick");
				expect(oldOscillators.every((osc) => !osc.disposed)).to.be.true;

				fakeTime = 1.1;
				ctx.emit("tick");
				expect(oldOscillators.every((osc) => !osc.disposed)).to.be.true;

				fakeTime = 1.1 + fat.blockTime + 0.001;
				ctx.emit("tick");
				expect(oldOscillators.every((osc) => osc.disposed)).to.be.true;
				expect(onstopSpy.called).to.be.false;
			} finally {
				fat?.dispose();
				await ctx.close();
				ctx.dispose();
				sinon.restore();
			}
		});

		it("cancels pending disposal timeouts and disposes pending oscillators synchronously on early and double dispose", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			let fat: FatOscillator | undefined;
			try {
				let fakeTime = 1.0;
				sinon.stub(ctx, "currentTime").get(() => fakeTime);
				sinon
					.stub(ctx, "now")
					.callsFake(() => fakeTime + ctx.lookAhead);

				const oscDisposeSpy = sinon.spy(
					Oscillator.prototype,
					"dispose"
				);
				const onstopSpy = sinon.spy();
				fat = new FatOscillator({
					context: ctx,
					count: 3,
					frequency: 440,
					onstop: onstopSpy,
				}).start(1.0);
				const oldOscillators = [
					...(fat as unknown as { _oscillators: Oscillator[] })
						._oscillators,
				];
				const setTimeoutSpy = sinon.spy(ctx, "setTimeout");
				const clearTimeoutSpy = sinon.spy(ctx, "clearTimeout");
				const blockTime = fat.blockTime;

				fat.count = 4;
				const disposalTimeoutId = setTimeoutSpy.lastCall.returnValue;
				expect(oldOscillators.every((osc) => !osc.disposed)).to.be.true;
				expect(oscDisposeSpy.callCount).to.equal(0);

				fat.dispose();
				expect(fat.disposed).to.be.true;
				expect(clearTimeoutSpy.calledWith(disposalTimeoutId)).to.be
					.true;
				expect(oldOscillators.every((osc) => osc.disposed)).to.be.true;
				expect(oscDisposeSpy.callCount).to.equal(7);

				fakeTime = 1.1 + blockTime + 0.001;
				ctx.emit("tick");
				expect(oscDisposeSpy.callCount).to.equal(7);

				fat.dispose();
				expect(fat.disposed).to.be.true;
				expect(oscDisposeSpy.callCount).to.equal(7);
				expect(onstopSpy.called).to.be.false;
			} finally {
				fat?.dispose();
				await ctx.close();
				ctx.dispose();
				sinon.restore();
			}
		});
	});
});
