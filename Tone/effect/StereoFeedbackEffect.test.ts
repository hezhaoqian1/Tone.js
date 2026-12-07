import { expect } from "chai";

import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { Chorus } from "./Chorus.js";
import { PingPongDelay } from "./PingPongDelay.js";
import { StereoFeedbackEffect } from "./StereoFeedbackEffect.js";

describe("StereoFeedbackEffect", () => {
	it("disposes parent StereoEffect resources without leaking statechange listeners if constructor throws on a suspended context", async () => {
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
					new StereoFeedbackEffect({
						context,
						wet: 1,
						feedback: 2,
					})
			).to.throw(RangeError);
			expect(statechangeCount()).to.equal(0);

			expect(
				() =>
					new StereoFeedbackEffect({
						context,
						wet: 1,
						feedback: -0.1,
					})
			).to.throw(RangeError);
			expect(statechangeCount()).to.equal(0);

			expect(
				() =>
					new StereoFeedbackEffect({
						context,
						wet: 1,
						feedback: NaN,
					})
			).to.throw(Error, "Invalid argument");
			expect(statechangeCount()).to.equal(0);

			expect(
				() =>
					new Chorus({
						context,
						feedback: 2,
					})
			).to.throw(RangeError);
			expect(statechangeCount()).to.equal(0);

			expect(
				() =>
					new PingPongDelay({
						context,
						feedback: 2,
					})
			).to.throw(RangeError);
			expect(statechangeCount()).to.equal(0);

			const valid = new StereoFeedbackEffect({
				context,
				wet: 0.5,
				feedback: 0.25,
			});
			try {
				expect(valid.wet.value).to.be.closeTo(0.5, 0.001);
				expect(valid.feedback.value).to.be.closeTo(0.25, 0.001);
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
