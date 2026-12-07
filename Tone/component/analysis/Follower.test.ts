import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { createAudioContext } from "../../core/context/AudioContext.js";
import { Context } from "../../core/context/Context.js";
import { Signal } from "../../signal/Signal.js";
import { Follower } from "./Follower.js";

describe("Follower", () => {
	BasicTests(Follower);

	context("Envelope Following", () => {
		it("handles getter/setter as Object", () => {
			const foll = new Follower();
			const values = {
				smoothing: 0.2,
			};
			foll.set(values);
			expect(foll.get()).to.have.keys(["smoothing"]);
			expect(foll.get().smoothing).to.be.closeTo(0.2, 0.001);
			foll.dispose();
		});

		it("can be constructed with an object", () => {
			const follower = new Follower({
				smoothing: 0.5,
			});
			expect(follower.smoothing).to.be.closeTo(0.5, 0.001);
			follower.dispose();
		});

		it("smooths the incoming signal at 0.1", async () => {
			const buffer = await Offline(() => {
				const foll = new Follower(0.1).toDestination();
				const sig = new Signal(0);
				sig.connect(foll);
				sig.setValueAtTime(1, 0.1);
				sig.setValueAtTime(0, 0.3);
			}, 0.41);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.0, 0.01);
			expect(buffer.getValueAtTime(0.15)).to.be.closeTo(0.95, 0.05);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.35)).to.be.closeTo(0.05, 0.05);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(0, 0.01);
		});

		it("smooths the incoming signal at 0.05", async () => {
			const buffer = await Offline(() => {
				const foll = new Follower(0.05).toDestination();
				const sig = new Signal(0);
				sig.connect(foll);
				sig.setValueAtTime(1, 0.1);
				sig.setValueAtTime(0, 0.3);
			}, 0.41);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.0, 0.01);
			expect(buffer.getValueAtTime(0.125)).to.be.closeTo(0.95, 0.05);
			expect(buffer.getValueAtTime(0.15)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.325)).to.be.closeTo(0.05, 0.05);
			expect(buffer.getValueAtTime(0.35)).to.be.closeTo(0, 0.01);
		});

		it("smooths the incoming signal at 0.2", async () => {
			const buffer = await Offline(() => {
				const foll = new Follower(0.2).toDestination();
				const sig = new Signal(0);
				sig.connect(foll);
				sig.setValueAtTime(1, 0.1);
				sig.setValueAtTime(0, 0.3);
			}, 0.51);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.0, 0.01);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(0.95, 0.05);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(0.05, 0.05);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0, 0.01);
		});

		it("smooths the incoming signal at 0.5", async () => {
			const buffer = await Offline(() => {
				const foll = new Follower(0.5).toDestination();
				const sig = new Signal(0);
				sig.connect(foll);
				sig.setValueAtTime(1, 0.1);
				sig.setValueAtTime(0, 0.6);
			}, 1.11);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.0, 0.01);
			expect(buffer.getValueAtTime(0.35)).to.be.closeTo(0.95, 0.05);
			expect(buffer.getValueAtTime(0.6)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.85)).to.be.closeTo(0.05, 0.05);
			expect(buffer.getValueAtTime(1.1)).to.be.closeTo(0, 0.01);
		});

		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const follower = new Follower().toDestination();
				input.connect(follower);
			});
		});

		it("disposes internal Abs WaveShaper without leaking statechange listeners if constructor throws on a suspended context", async () => {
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
						new Follower({
							context,
							smoothing: 0,
						})
				).to.throw(RangeError);
				expect(statechangeCount()).to.equal(0);

				expect(
					() =>
						new Follower({
							context,
							smoothing: -0.1,
						})
				).to.throw(RangeError);
				expect(statechangeCount()).to.equal(0);

				expect(
					() =>
						new Follower({
							context,
							smoothing: NaN,
						})
				).to.throw(RangeError);
				expect(statechangeCount()).to.equal(0);
			} finally {
				await context.close();
				context.dispose();
			}
		});

		it("validates smoothing before mutating and ignores smoothing writes after dispose", () => {
			const follower = new Follower(0.1);
			try {
				expect(() => {
					follower.smoothing = 0;
				}).to.throw(RangeError);
				expect(follower.smoothing).to.equal(0.1);

				expect(() => {
					follower.smoothing = -0.1;
				}).to.throw(RangeError);
				expect(follower.smoothing).to.equal(0.1);

				expect(() => {
					follower.smoothing = NaN;
				}).to.throw(RangeError);
				expect(follower.smoothing).to.equal(0.1);
			} finally {
				follower.dispose();
			}

			expect(() => {
				follower.smoothing = 0.2;
			}).to.not.throw();
			expect(follower.smoothing).to.equal(0.1);
		});
	});
});
