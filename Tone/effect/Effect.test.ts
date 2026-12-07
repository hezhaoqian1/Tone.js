import { expect } from "chai";

import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { Distortion } from "./Distortion.js";
import { Effect, EffectOptions } from "./Effect.js";

class TestEffect extends Effect<EffectOptions> {
	readonly name = "TestEffect";
}

describe("Effect", () => {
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
					new TestEffect({
						context,
						wet: 2,
					})
			).to.throw(RangeError);
			expect(statechangeCount()).to.equal(0);

			expect(
				() =>
					new TestEffect({
						context,
						wet: -0.1,
					})
			).to.throw(RangeError);
			expect(statechangeCount()).to.equal(0);

			expect(
				() =>
					new TestEffect({
						context,
						wet: NaN,
					})
			).to.throw(Error, "Invalid argument");
			expect(statechangeCount()).to.equal(0);

			expect(
				() =>
					new Distortion({
						context,
						wet: 2,
					})
			).to.throw(RangeError);
			expect(statechangeCount()).to.equal(0);

			const valid = new TestEffect({ context, wet: 0.25 });
			try {
				expect(valid.wet.value).to.be.closeTo(0.25, 0.001);
			} finally {
				valid.dispose();
			}
			expect(statechangeCount()).to.equal(0);
		} finally {
			await context.close();
			context.dispose();
		}
	});
});
