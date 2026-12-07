import { expect } from "chai";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { Oscillator } from "../source/oscillator/Oscillator.js";
import { PingPongDelay } from "./PingPongDelay.js";

describe("PingPongDelay", () => {
	BasicTests(PingPongDelay);
	EffectTests(PingPongDelay, 0.01);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const delay = new PingPongDelay(0.2, 0.8).toDestination();
				const pulse = new Oscillator().connect(delay);
				pulse.start(0).stop(0.1);
			},
			"pingPongDelay.wav",
			0.2
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const pingPong = new PingPongDelay({
				delayTime: 0.2,
			});
			expect(pingPong.delayTime.value).to.be.closeTo(0.2, 0.01);
			pingPong.dispose();
		});

		it("can get/set the options", () => {
			const pingPong = new PingPongDelay();
			pingPong.set({
				delayTime: 0.21,
			});
			expect(pingPong.get().delayTime).to.be.closeTo(0.21, 0.01);
			pingPong.dispose();
		});

		it("expands internal Delay maxDelay when constructor delayTime exceeds default maxDelay", async () => {
			const buffer = await Offline(
				() => {
					const delay = new PingPongDelay({
						delayTime: 1.2,
						feedback: 0,
						wet: 1,
					}).toDestination();
					const pulse = new Oscillator(440, "sine").connect(delay);
					pulse.start(0).stop(0.05);
				},
				2.6,
				2
			);
			const [left, right] = buffer.toArray() as Float32Array[];
			const sampleRate = buffer.sampleRate;
			const rmsAround = (samples: Float32Array, sec: number): number => {
				const start = Math.floor(sec * sampleRate);
				const len = Math.floor(0.02 * sampleRate);
				let sum = 0;
				for (let i = start; i < start + len; i++) {
					sum += samples[i] * samples[i];
				}
				return Math.sqrt(sum / len);
			};
			expect(rmsAround(left, 1.01)).to.equal(0);
			expect(rmsAround(left, 1.21)).to.be.greaterThan(0.1);
			expect(rmsAround(right, 2.01)).to.equal(0);
			expect(rmsAround(right, 2.41)).to.be.greaterThan(0.1);

			const musicalDelay = new PingPongDelay("1m", 0);
			try {
				const internal = musicalDelay as unknown as {
					_leftDelay: { maxDelay: number };
					_rightDelay: { maxDelay: number };
					_rightPreDelay: { maxDelay: number };
				};
				expect(internal._leftDelay.maxDelay).to.be.closeTo(2, 0.01);
				expect(internal._rightDelay.maxDelay).to.be.closeTo(2, 0.01);
				expect(internal._rightPreDelay.maxDelay).to.be.closeTo(2, 0.01);
			} finally {
				musicalDelay.dispose();
			}
		});

		it("disposes parent and partial nodes without leaking statechange listeners if constructor throws on a suspended context", async () => {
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
						new PingPongDelay({
							context,
							delayTime: -0.1,
						})
				).to.throw(RangeError);
				expect(statechangeCount()).to.equal(0);

				let maxDelayErr: unknown;
				try {
					new PingPongDelay({
						context,
						delayTime: 180,
					});
				} catch (err) {
					maxDelayErr = err;
				}
				expect(maxDelayErr).to.not.equal(undefined);
				expect(maxDelayErr).to.not.be.instanceOf(TypeError);
				expect(statechangeCount()).to.equal(0);
			} finally {
				await context.close();
				context.dispose();
			}
		});
	});
});
