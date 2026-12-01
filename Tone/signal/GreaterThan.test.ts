import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { ConstantOutput } from "../../test/helper/ConstantOutput.js";
import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { GreaterThan } from "./GreaterThan.js";
import { Signal } from "./Signal.js";
import { ToneConstantSource } from "./ToneConstantSource.js";

describe("GreaterThan", () => {
	BasicTests(GreaterThan);

	context("Comparison", () => {
		it("outputs 0 when signal is less than value", () => {
			return ConstantOutput(() => {
				const signal = new Signal(1);
				const gt = new GreaterThan(20);
				signal.connect(gt);
				gt.toDestination();
			}, 0);
		});

		it("outputs 0 when signal is equal to the value", () => {
			return ConstantOutput(() => {
				const signal = new Signal(10);
				const gt = new GreaterThan(10);
				signal.connect(gt);
				gt.toDestination();
			}, 0);
		});

		it("outputs 1 value is greater than", () => {
			return ConstantOutput(() => {
				const signal = new Signal(0.8);
				const gt = new GreaterThan(0.4);
				signal.connect(gt);
				gt.toDestination();
			}, 1);
		});

		it("can handle negative values", () => {
			return ConstantOutput(() => {
				const signal = new Signal(-2);
				const gt = new GreaterThan(-4);
				signal.connect(gt);
				gt.toDestination();
			}, 1);
		});

		it("can set a new value", () => {
			return ConstantOutput(() => {
				const signal = new Signal(2);
				const gt = new GreaterThan(-100);
				gt.value = 1;
				signal.connect(gt);
				gt.toDestination();
			}, 1);
		});

		it("outputs 0 when first signal is less than second", () => {
			return ConstantOutput(() => {
				const sigA = new Signal(1);
				const sigB = new Signal(4);
				const gt = new GreaterThan();
				sigA.connect(gt);
				sigB.connect(gt.comparator);
				gt.toDestination();
			}, 0);
		});

		it("outputs 1 when first signal is greater than second", () => {
			return ConstantOutput(() => {
				const sigA = new Signal(2.01);
				const sigB = new Signal(2);
				const gt = new GreaterThan();
				sigA.connect(gt);
				sigB.connect(gt.comparator);
				gt.toDestination();
			}, 1);
		});

		it("disposes unused inherited ToneConstantSource immediately in constructor", async () => {
			let gt: GreaterThan | undefined;
			try {
				gt = new GreaterThan(2);
				const inherited = (
					gt as unknown as { _constantSource: ToneConstantSource }
				)._constantSource;
				expect(inherited.disposed).to.equal(true);
				const disposeSpy = sinon.spy(inherited, "dispose");
				gt.dispose();
				expect(disposeSpy.callCount).to.equal(0);
			} finally {
				sinon.restore();
				gt?.dispose();
			}

			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let suspendedGt: GreaterThan | undefined;
			try {
				await ac.suspend();
				const createSpy = sinon.spy(ctx, "createConstantSource");
				suspendedGt = new GreaterThan({ context: ctx, value: 2 });
				const runningPromise = new Promise<void>((resolve) => {
					ctx.on("statechange", (state: AudioContextState) => {
						if (state === "running") {
							resolve();
						}
					});
				});
				await ctx.resume();
				await runningPromise;
				// Only internal Subtract creates a ConstantSourceNode; inherited Signal._constantSource does not
				expect(createSpy.callCount).to.equal(1);
			} finally {
				sinon.restore();
				suspendedGt?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});
	});
});
