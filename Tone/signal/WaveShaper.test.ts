import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { ConstantOutput } from "../../test/helper/ConstantOutput.js";
import { Offline } from "../../test/helper/Offline.js";
import { createAudioContext } from "../core/context/AudioContext.js";
import { Context } from "../core/context/Context.js";
import { Signal } from "./Signal.js";
import { WaveShaper } from "./WaveShaper.js";

describe("WaveShaper", () => {
	BasicTests(WaveShaper);

	describe("Construction Options", () => {
		it("can be constructed with an array", () => {
			const waveshaper = new WaveShaper([1, 2, 3, 4, 5, 6]);
			expect(waveshaper.curve && waveshaper.curve[0]).to.equal(1);
			expect(waveshaper.curve && waveshaper.curve[2]).to.equal(3);
		});

		it("can be constructed with a mapping function", () => {
			const waveshaper = new WaveShaper(() => {
				return -2;
			});
			expect(waveshaper.curve && waveshaper.curve[0]).to.equal(-2);
			expect(waveshaper.curve && waveshaper.curve[1]).to.equal(-2);
		});

		it("can be constructed with a length and then set with a map", () => {
			const waveshaper = new WaveShaper(() => 10, 2048);
			expect(waveshaper.curve && waveshaper.curve.length).to.equal(2048);
			expect(waveshaper.curve && waveshaper.curve[0]).to.equal(10);
			expect(waveshaper.curve && waveshaper.curve[1]).to.equal(10);
		});

		it("can be set to oversample", () => {
			const waveshaper = new WaveShaper();
			expect(waveshaper.oversample).to.equal("none");
			waveshaper.oversample = "2x";
			expect(waveshaper.oversample).to.equal("2x");
			expect(() => {
				// @ts-ignore
				waveshaper.oversample = "3x";
			}).to.throw(Error);
		});

		it("preserves curve updates on a suspended context without touching native curve until running", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let waveshaper: WaveShaper | undefined;
			let clearedShaper: WaveShaper | undefined;
			try {
				await ac.suspend();
				expect(ctx.state).to.equal("suspended");
				waveshaper = new WaveShaper({
					context: ctx,
					mapping: [-1, -1, 1],
				});
				expect(waveshaper.curve).to.not.equal(null);
				expect(Array.from(waveshaper.curve!)).to.deep.equal([
					-1, -1, 1,
				]);
				// Native WaveShaperNode.curve stays null while suspended to avoid SAC autoplay warnings
				expect(waveshaper.input.curve).to.equal(null);

				waveshaper.setMap(() => 0.5, 4);
				expect(Array.from(waveshaper.curve!)).to.deep.equal([
					0.5, 0.5, 0.5, 0.5,
				]);
				expect(waveshaper.input.curve).to.equal(null);

				clearedShaper = new WaveShaper({
					context: ctx,
					mapping: [-1, 0, 1],
				});
				clearedShaper.curve = null;
				expect(clearedShaper.curve).to.equal(null);

				const running = new Promise<void>((resolve) => {
					const onStateChange = (state: AudioContextState) => {
						if (state === "running") {
							ctx.off("statechange", onStateChange);
							resolve();
						}
					};
					ctx.on("statechange", onStateChange);
				});
				await ctx.resume();
				await running;
				expect(ctx.state).to.equal("running");
				expect(waveshaper.curve).to.not.equal(null);
				expect(waveshaper.input.curve).to.not.equal(null);
				expect(Array.from(waveshaper.curve!)).to.deep.equal([
					0.5, 0.5, 0.5, 0.5,
				]);
				expect(Array.from(waveshaper.input.curve!)).to.deep.equal([
					0.5, 0.5, 0.5, 0.5,
				]);
				expect(clearedShaper.curve).to.equal(null);
				expect(clearedShaper.input.curve).to.equal(null);
			} finally {
				waveshaper?.dispose();
				clearedShaper?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("ignores curve and setMap writes after dispose without leaking statechange listeners", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let waveshaper: WaveShaper | undefined;
			const onSpy = sinon.spy(ctx, "on");
			try {
				await ac.suspend();
				expect(ctx.state).to.equal("suspended");
				waveshaper = new WaveShaper({
					context: ctx,
					mapping: [-1, 1],
				});
				waveshaper.dispose();
				onSpy.resetHistory();

				let mapCalls = 0;
				waveshaper.curve = new Float32Array([-0.5, 0.5]);
				waveshaper.setMap(() => {
					mapCalls++;
					return 0.25;
				}, 4);

				expect(onSpy.calledWith("statechange")).to.equal(false);
				expect(waveshaper.curve).to.equal(null);
				expect(mapCalls).to.equal(0);

				const running = new Promise<void>((resolve) => {
					const onStateChange = (state: AudioContextState) => {
						if (state === "running") {
							ctx.off("statechange", onStateChange);
							resolve();
						}
					};
					ctx.on("statechange", onStateChange);
				});
				await ctx.resume();
				await running;
				expect(waveshaper.input.curve).to.equal(null);
			} finally {
				onSpy.restore();
				waveshaper?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("validates invalid curves synchronously and clones deferred curves while suspended", async () => {
			const ac = createAudioContext();
			const ctx = new Context({ context: ac, clockSource: "offline" });
			let bad: WaveShaper | undefined;
			let good: WaveShaper | undefined;
			let cloned: WaveShaper | undefined;
			try {
				await ac.suspend();
				expect(ctx.state).to.equal("suspended");
				bad = new WaveShaper({ context: ctx });
				good = new WaveShaper({ context: ctx, mapping: [-1, 1] });
				cloned = new WaveShaper({ context: ctx });

				expect(() => {
					bad!.curve = new Float32Array([0]);
				}).to.throw();
				expect(() => {
					bad!.curve = new Float32Array(0);
				}).to.throw();
				expect(() => {
					bad!.setMap(() => 0, 1);
				}).to.throw();
				expect(bad.curve).to.equal(null);

				const sourceCurve = new Float32Array([-1, 1]);
				cloned.curve = sourceCurve;
				sourceCurve[0] = 0.5;
				sourceCurve[1] = 0.5;
				expect(Array.from(cloned.curve!)).to.deep.equal([-1, 1]);

				const running = new Promise<void>((resolve) => {
					const onStateChange = (state: AudioContextState) => {
						if (state === "running") {
							ctx.off("statechange", onStateChange);
							resolve();
						}
					};
					ctx.on("statechange", onStateChange);
				});
				await ctx.resume();
				await running;

				expect(bad.input.curve).to.equal(null);
				expect(good.input.curve).to.not.equal(null);
				expect(Array.from(good.input.curve!)).to.deep.equal([-1, 1]);
				expect(cloned.input.curve).to.not.equal(null);
				expect(Array.from(cloned.input.curve!)).to.deep.equal([-1, 1]);
			} finally {
				bad?.dispose();
				good?.dispose();
				cloned?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("honors options.curve in constructor with mapping taking precedence", () => {
			const waveshaper = new WaveShaper({ curve: [-1, -1, 1] });
			const typedWaveshaper = new WaveShaper({
				curve: new Float32Array([-0.5, 0.5]),
			});
			const bothWaveshaper = new WaveShaper({
				mapping: [0.25, 0.75],
				curve: [-1, 1],
			});
			try {
				expect(waveshaper.curve).to.not.equal(null);
				expect(Array.from(waveshaper.curve!)).to.deep.equal([
					-1, -1, 1,
				]);
				expect(typedWaveshaper.curve).to.not.equal(null);
				expect(Array.from(typedWaveshaper.curve!)).to.deep.equal([
					-0.5, 0.5,
				]);
				expect(bothWaveshaper.curve).to.not.equal(null);
				expect(Array.from(bothWaveshaper.curve!)).to.deep.equal([
					0.25, 0.75,
				]);
			} finally {
				waveshaper.dispose();
				typedWaveshaper.dispose();
				bothWaveshaper.dispose();
			}
		});
	});

	describe("Logic", () => {
		it("shapes the output of the incoming signal", () => {
			return ConstantOutput(() => {
				const signal = new Signal(1);
				const waveshaper = new WaveShaper([-10, -10, -10]);
				signal.connect(waveshaper);
				waveshaper.toDestination();
			}, -10);
		});

		it("outputs the last curve value when the input is above 1", () => {
			return ConstantOutput(() => {
				const signal = new Signal(10);
				const waveshaper = new WaveShaper([-20, 20]);
				signal.connect(waveshaper);
				waveshaper.toDestination();
			}, 20);
		});

		it("outputs the first curve value when the input is below -1", () => {
			return ConstantOutput(() => {
				const signal = new Signal(-1);
				const waveshaper = new WaveShaper([-20, 20]);
				signal.connect(waveshaper);
				waveshaper.toDestination();
			}, -20);
		});

		it("maps the input through the waveshaping curve", async () => {
			const buffer = await Offline(() => {
				const signal = new Signal(-1);
				const waveshaper = new WaveShaper((input) => {
					return input * 2;
				});
				signal.connect(waveshaper);
				waveshaper.toDestination();
				signal.setValueAtTime(-1, 0);
				signal.linearRampToValueAtTime(1, 1);
			}, 1);
			buffer.forEach((sample, time) => {
				expect(sample).to.be.closeTo(2 * (time * 2 - 1), 0.005);
			});
		});
	});
});
