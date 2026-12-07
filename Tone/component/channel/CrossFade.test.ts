import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { connectFrom, connectTo } from "../../../test/helper/Connect.js";
import { ConstantOutput } from "../../../test/helper/ConstantOutput.js";
import { wait } from "../../../test/helper/Wait.js";
import { createAudioContext } from "../../core/context/AudioContext.js";
import { Context } from "../../core/context/Context.js";
import { Signal } from "../../signal/Signal.js";
import { CrossFade } from "./CrossFade.js";

describe("CrossFade", () => {
	BasicTests(CrossFade);

	context("Fading", () => {
		it("handles input and output connections", () => {
			const comp = new CrossFade();
			connectFrom().connect(comp.a);
			connectFrom().connect(comp.b);
			comp.connect(connectTo());
			comp.dispose();
		});

		it("pass 100% of input 0", () => {
			return ConstantOutput(
				() => {
					const crossFade = new CrossFade();
					const drySignal = new Signal(10);
					const wetSignal = new Signal(20);
					drySignal.connect(crossFade.a);
					wetSignal.connect(crossFade.b);
					crossFade.fade.value = 0;
					crossFade.toDestination();
				},
				10,
				0.05
			);
		});

		it("pass 100% of input 1", () => {
			return ConstantOutput(
				() => {
					const crossFade = new CrossFade();
					const drySignal = new Signal(10);
					const wetSignal = new Signal(20);
					drySignal.connect(crossFade.a);
					wetSignal.connect(crossFade.b);
					crossFade.fade.value = 1;
					crossFade.toDestination();
				},
				20,
				0.01
			);
		});

		it("can mix two signals", () => {
			return ConstantOutput(
				() => {
					const crossFade = new CrossFade();
					const drySignal = new Signal(2);
					const wetSignal = new Signal(1);
					drySignal.connect(crossFade.a);
					wetSignal.connect(crossFade.b);
					crossFade.fade.value = 0.5;
					crossFade.toDestination();
				},
				2.12,
				0.01
			);
		});

		it("does not bleed input b when fade is 0", () => {
			return ConstantOutput(
				() => {
					const crossFade = new CrossFade(0);
					const drySignal = new Signal(0);
					const wetSignal = new Signal(1);
					drySignal.connect(crossFade.a);
					wetSignal.connect(crossFade.b);
					crossFade.toDestination();
				},
				0,
				1e-6
			);
		});
	});

	it("passes input a before the context's lookAhead has passed", async () => {
		const crossFade = new CrossFade(0);
		const signal = new Signal(1).connect(crossFade.a);
		const analyser = crossFade.context.createAnalyser();
		crossFade.connect(analyser);
		// a start which waited for the lookAhead would still be silent here
		await wait((crossFade.context.lookAhead / 2) * 1000);
		const samples = new Float32Array(analyser.fftSize);
		analyser.getFloatTimeDomainData(samples);
		expect(Math.max(...samples)).to.be.closeTo(1, 0.01);
		signal.dispose();
		crossFade.dispose();
	});

	it("disposes internal nodes without leaking statechange listeners if constructor throws on a suspended context", async () => {
		const rawContext = createAudioContext();
		await rawContext.suspend();
		const context = new Context({
			context: rawContext,
			clockSource: "offline",
		});
		try {
			expect(context.state).to.equal("suspended");
			const statechangeCount = () =>
				(
					context as unknown as {
						_events?: { statechange?: unknown[] };
					}
				)._events?.statechange?.length ?? 0;

			expect(statechangeCount()).to.equal(0);
			expect(
				() =>
					new CrossFade({
						context,
						fade: 2,
					})
			).to.throw(RangeError);
			expect(statechangeCount()).to.equal(0);

			expect(
				() =>
					new CrossFade({
						context,
						fade: -0.1,
					})
			).to.throw(RangeError);
			expect(statechangeCount()).to.equal(0);

			expect(
				() =>
					new CrossFade({
						context,
						fade: NaN,
					})
			).to.throw(Error, "Invalid argument");
			expect(statechangeCount()).to.equal(0);
		} finally {
			await context.close();
			context.dispose();
		}
	});
});
