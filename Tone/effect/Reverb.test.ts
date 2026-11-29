import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { Offline } from "../../test/helper/Offline.js";
import { OfflineContext } from "../core/context/OfflineContext.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { Reverb } from "./Reverb.js";

describe("Reverb", () => {
	BasicTests(Reverb);

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const reverb = new Reverb({
				decay: 2,
				preDelay: 0.1,
			});
			expect(reverb.decay).to.be.closeTo(2, 0.001);
			expect(reverb.preDelay).to.be.closeTo(0.1, 0.001);
			reverb.dispose();
		});

		it("can get/set values", () => {
			const reverb = new Reverb();
			reverb.decay = 0.5;
			expect(reverb.decay).to.be.closeTo(0.5, 0.001);
			reverb.preDelay = 0.05;
			expect(reverb.preDelay).to.be.closeTo(0.05, 0.001);
			reverb.dispose();
		});

		it("can get/set the options", () => {
			const reverb = new Reverb();
			reverb.set({
				decay: 0.4,
			});
			expect(reverb.get().decay).to.be.closeTo(0.4, 0.001);
			reverb.dispose();
		});

		it("can generate an IR", async () => {
			const reverb = new Reverb();
			const promise = reverb.generate();
			expect(promise).to.have.property("then");
			await promise;
			reverb.dispose();
		});

		it.skip("is silent before the reverb is generated", async () => {
			const buffer = await Offline(() => {
				const osc = new Oscillator();
				osc.start(0).stop(0.1);
				const reverb = new Reverb(0.2).toDestination();
				osc.connect(reverb);
			});
			expect(buffer.isSilent()).to.be.true;
		});

		it("passes audio from input to output", async () => {
			const buffer = await Offline(async () => {
				const osc = new Oscillator();
				osc.start(0).stop(0.1);
				const reverb = new Reverb(0.2).toDestination();
				osc.connect(reverb);
				await reverb.ready;
			}, 0.3);
			expect(buffer.getRmsAtTime(0.05)).to.be.greaterThan(0);
			expect(buffer.getRmsAtTime(0.1)).to.be.greaterThan(0);
			expect(buffer.getRmsAtTime(0.2)).to.be.greaterThan(0);
		});

		it("parses number from string in input", () => {
			// @ts-ignore
			const reverb = new Reverb("1");
			expect(reverb.decay).to.equal(1);
			reverb.dispose();
		});

		it("throws an error with invalid input", () => {
			expect(
				() =>
					new Reverb({
						decay: 0,
						preDelay: -1,
					})
			).to.throw(Error);
		});

		it("sets _convolver.buffer before ready resolves when fast decay follows slow decay, ignores stale completions, and disposes temporary OfflineContext", async () => {
			const disposeSpy = sinon.spy(OfflineContext.prototype, "dispose");
			const rev = new Reverb(2.5);
			try {
				const first = rev.ready;
				rev.decay = 0.05;
				await rev.ready;

				const convolver = (
					rev as unknown as { _convolver: ConvolverNode }
				)._convolver;
				expect(convolver.buffer).to.not.be.null;
				expect(
					(convolver.buffer as AudioBuffer).duration
				).to.be.closeTo(0.06, 0.005);

				await first;
				expect(convolver.buffer).to.not.be.null;
				expect(
					(convolver.buffer as AudioBuffer).duration
				).to.be.closeTo(0.06, 0.005);
				expect(disposeSpy.callCount).to.be.at.least(2);
			} finally {
				rev.dispose();
				sinon.restore();
			}
		});

		it("does not assign _convolver.buffer after dispose", async () => {
			const rev = new Reverb(0.2);
			const readyPromise = rev.ready;
			rev.dispose();
			await readyPromise;
			const convolver = (rev as unknown as { _convolver: ConvolverNode })
				._convolver;
			expect(convolver.buffer).to.be.null;
		});
	});
});
