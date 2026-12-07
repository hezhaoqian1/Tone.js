import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { createAudioContext } from "../../core/context/AudioContext.js";
import { Context } from "../../core/context/Context.js";
import { MidSideCompressor } from "./MidSideCompressor.js";

describe("MidSideCompressor", () => {
	BasicTests(MidSideCompressor);

	context("Compression", () => {
		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const comp = new MidSideCompressor().toDestination();
				input.connect(comp);
			});
		});

		it("can be get and set through object", () => {
			const comp = new MidSideCompressor();
			const values = {
				mid: {
					ratio: 16,
					threshold: -30,
				},
				side: {
					release: 0.5,
					attack: 0.03,
					knee: 20,
				},
			};
			comp.set(values);
			expect(comp.get()).to.have.keys(["mid", "side"]);
			expect(comp.get().mid.ratio).be.closeTo(16, 0.01);
			expect(comp.get().side.release).be.closeTo(0.5, 0.01);
			comp.dispose();
		});

		it("can be constructed with an options object", () => {
			const comp = new MidSideCompressor({
				mid: {
					ratio: 16,
					threshold: -30,
				},
				side: {
					release: 0.5,
					attack: 0.03,
					knee: 20,
				},
			});
			expect(comp.mid.ratio.value).be.closeTo(16, 0.01);
			expect(comp.mid.threshold.value).be.closeTo(-30, 0.01);
			expect(comp.side.release.value).be.closeTo(0.5, 0.01);
			expect(comp.side.attack.value).be.closeTo(0.03, 0.01);
			comp.dispose();
		});

		it("disposes internal nodes and leaves no pending statechange listeners if constructor throws on a suspended context", async () => {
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
						new MidSideCompressor({
							context,
							mid: { ratio: 50 },
						})
				).to.throw(RangeError);
				expect(statechangeCount()).to.equal(0);

				expect(
					() =>
						new MidSideCompressor({
							context,
							side: { ratio: 50 },
						})
				).to.throw(RangeError);
				expect(statechangeCount()).to.equal(0);
			} finally {
				await context.close();
				context.dispose();
			}
		});
	});
});
