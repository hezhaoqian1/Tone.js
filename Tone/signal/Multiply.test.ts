import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { connectFrom, connectTo } from "../../test/helper/Connect.js";
// import Test from "../../test/helper/Test";
import { ConstantOutput } from "../../test/helper/ConstantOutput.js";
import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { Multiply } from "./Multiply.js";
// import Multiply from "Multiply";
import { Signal } from "./Signal.js";
// import Oscillator from "../source/Oscillator";
import { ToneConstantSource } from "./ToneConstantSource.js";

describe("Multiply", () => {
	BasicTests(Multiply);

	describe("Multiplication", () => {
		it("handles input and output connections", () => {
			const mult = new Multiply();
			connectFrom().connect(mult, 0);
			connectFrom().connect(mult.factor);
			mult.connect(connectTo());
			mult.dispose();
		});

		it("correctly multiplies a signal and a scalar", () => {
			return ConstantOutput(() => {
				const signal = new Signal(2);
				const mult = new Multiply(10);
				expect(mult.value).to.equal(10);
				signal.connect(mult);
				mult.toDestination();
			}, 20);
		});

		it("can multiply two signals", () => {
			return ConstantOutput(() => {
				const sigA = new Signal(3);
				const sigB = new Signal(5);
				const mult = new Multiply();
				sigA.connect(mult);
				sigB.connect(mult.factor);
				mult.toDestination();
			}, 15);
		});

		it("disposes unused inherited ToneConstantSource immediately in constructor", async () => {
			const csDisposeSpy = sinon.spy(
				ToneConstantSource.prototype,
				"dispose"
			);
			let mult: Multiply | undefined;
			try {
				mult = new Multiply(2);
				expect(csDisposeSpy.callCount).to.equal(1);
				mult.dispose();
				expect(csDisposeSpy.callCount).to.equal(1);
			} finally {
				sinon.restore();
				mult?.dispose();
			}

			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let suspendedMult: Multiply | undefined;
			try {
				await ac.suspend();
				const createSpy = sinon.spy(ctx, "createConstantSource");
				suspendedMult = new Multiply({ context: ctx, value: 2 });
				await ctx.resume();
				expect(createSpy.callCount).to.equal(0);
			} finally {
				sinon.restore();
				suspendedMult?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});
	});
});
