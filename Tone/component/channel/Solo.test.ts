import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { ConstantOutput } from "../../../test/helper/ConstantOutput.js";
import { Offline } from "../../../test/helper/Offline.js";
import { Context } from "../../core/context/Context.js";
import { Signal } from "../../signal/Signal.js";
import { Channel } from "./Channel.js";
import { Solo } from "./Solo.js";

describe("Solo", () => {
	BasicTests(Solo);

	context("Soloing", () => {
		it("can be soloed an unsoloed", () => {
			const sol = new Solo();
			sol.solo = true;
			expect(sol.solo).to.be.true;
			sol.solo = false;
			expect(sol.solo).to.be.false;
			sol.dispose();
		});

		it("can be passed into the constructor", () => {
			const sol = new Solo(true);
			expect(sol.solo).to.be.true;
			sol.dispose();
		});

		it("can be passed into the constructor with an object", () => {
			const sol = new Solo({ solo: true });
			expect(sol.solo).to.be.true;
			sol.dispose();
		});

		it("other instances are unsoloed when one is soloed", () => {
			const solA = new Solo();
			const solB = new Solo();
			solA.solo = true;
			solB.solo = false;
			expect(solA.solo).to.be.true;
			expect(solB.solo).to.be.false;
			solB.solo = true;
			expect(solA.solo).to.be.true;
			expect(solB.solo).to.be.true;
			solA.solo = false;
			expect(solA.solo).to.be.false;
			expect(solB.solo).to.be.true;
			solA.dispose();
			solB.dispose();
		});

		it("other instances report themselves as muted", () => {
			const solA = new Solo();
			const solB = new Solo();
			solA.solo = true;
			solB.solo = false;
			expect(solA.muted).to.be.false;
			expect(solB.muted).to.be.true;
			solA.dispose();
			solB.dispose();
		});

		it("all instances are unmuted when there is no solo", () => {
			const solA = new Solo();
			const solB = new Solo();
			solA.solo = true;
			solB.solo = false;
			solA.solo = false;
			expect(solA.muted).to.be.false;
			expect(solB.muted).to.be.false;
			solA.dispose();
			solB.dispose();
		});

		it("a newly created instance will be muted if there is already a soloed instance", () => {
			const solA = new Solo(true);
			const solB = new Solo();
			expect(solA.muted).to.be.false;
			expect(solB.muted).to.be.true;
			solA.dispose();
			solB.dispose();
		});

		it("passes both signals when nothing is soloed", () => {
			return ConstantOutput(
				() => {
					const soloA = new Solo().toDestination();
					const soloB = new Solo().toDestination();
					new Signal(10).connect(soloA);
					new Signal(20).connect(soloB);
				},
				30,
				0.01
			);
		});

		it("passes one signal when it is soloed", () => {
			return ConstantOutput(
				() => {
					const soloA = new Solo().toDestination();
					const soloB = new Solo().toDestination();
					new Signal(10).connect(soloA);
					new Signal(20).connect(soloB);
					soloA.solo = true;
				},
				10,
				0.01
			);
		});

		it("can solo multiple at once", () => {
			return ConstantOutput(
				() => {
					const soloA = new Solo().toDestination();
					const soloB = new Solo().toDestination();
					new Signal(10).connect(soloA);
					new Signal(20).connect(soloB);
					soloA.solo = true;
					soloB.solo = true;
				},
				30,
				0.01
			);
		});

		it("can unsolo all", () => {
			return ConstantOutput(
				() => {
					const soloA = new Solo().toDestination();
					const soloB = new Solo().toDestination();
					new Signal(10).connect(soloA);
					new Signal(20).connect(soloB);
					soloA.solo = true;
					soloB.solo = true;
					soloA.solo = false;
					soloB.solo = false;
				},
				30,
				0.01
			);
		});

		it("can solo and unsolo while keeping previous soloed", () => {
			return ConstantOutput(
				() => {
					const soloA = new Solo().toDestination();
					const soloB = new Solo().toDestination();
					new Signal(10).connect(soloA);
					new Signal(20).connect(soloB);
					soloA.solo = true;
					soloB.solo = true;
					soloB.solo = false;
				},
				10,
				0.01
			);
		});

		it("unmutes sibling instances when a soloed instance is disposed", () => {
			const solA = new Solo();
			const solB = new Solo();
			solA.solo = true;
			expect(solA.muted).to.be.false;
			expect(solB.muted).to.be.true;
			solA.dispose();
			expect(solB.muted).to.be.false;
			solB.dispose();
		});

		it("keeps unsoloed siblings muted until the last soloed instance is disposed", () => {
			const solA = new Solo();
			const solB = new Solo();
			const solC = new Solo();
			solA.solo = true;
			solB.solo = true;
			expect(solC.muted).to.be.true;
			solA.dispose();
			expect(solB.muted).to.be.false;
			expect(solC.muted).to.be.true;
			solB.dispose();
			expect(solC.muted).to.be.false;
			solC.dispose();
		});

		it("passes sibling audio after a soloed instance is disposed", () => {
			return ConstantOutput(
				() => {
					const soloA = new Solo().toDestination();
					const soloB = new Solo().toDestination();
					new Signal(10).connect(soloA);
					new Signal(20).connect(soloB);
					soloA.solo = true;
					soloA.dispose();
				},
				20,
				0.01
			);
		});

		it("handles double dispose and post-dispose solo writes safely", () => {
			const solA = new Solo(true);
			const solB = new Solo();
			expect(solB.muted).to.be.true;
			solA.dispose();
			solA.dispose();
			expect(solB.muted).to.be.false;
			solA.solo = true;
			expect(solA.solo).to.be.false;
			expect(solB.muted).to.be.false;
			solA.solo = false;
			solB.dispose();
			solB.dispose();
			const solC = new Solo();
			expect(solC.muted).to.be.false;
			solC.dispose();
		});

		it("initializes gain to 0 before lookAhead when another Solo is already active", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			let solA: Solo | undefined;
			let solB: Solo | undefined;
			let solC: Solo | undefined;
			try {
				solA = new Solo({ context: ctx, solo: true });
				solB = new Solo({ context: ctx });
				expect(
					solA.input.gain.getValueAtTime(solA.immediate())
				).to.equal(1);
				expect(
					solB.input.gain.getValueAtTime(solB.immediate())
				).to.equal(0);
				expect(solB.muted).to.equal(true);

				solA.solo = false;
				expect(solB.muted).to.equal(false);

				solC = new Solo({ context: ctx, solo: true });
				expect(
					solC.input.gain.getValueAtTime(solC.immediate())
				).to.equal(1);
				expect(solC.muted).to.equal(false);
				expect(solB.muted).to.equal(true);
			} finally {
				solC?.dispose();
				solB?.dispose();
				solA?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("outputs silence before lookAhead when constructed while another Solo or Channel is soloed", async () => {
			const soloBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				new Solo(true);
				const soloB = new Solo().toDestination();
				new Signal(1).connect(soloB);
			}, 0.2);
			expect(soloBuffer.isSilent()).to.equal(true);

			const channelBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				new Channel({ solo: true });
				const chB = new Channel().toDestination();
				new Signal(1).connect(chB);
			}, 0.2);
			expect(channelBuffer.isSilent()).to.equal(true);
		});

		it("mutes pre-existing siblings immediately before lookAhead when a later Solo or Channel is constructed soloed", async () => {
			const soloBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const solA = new Solo().toDestination();
				new Signal(1).connect(solA);
				const solB = new Solo({ solo: true }).toDestination();
				expect(
					solA.input.gain.getValueAtTime(solA.immediate())
				).to.equal(0);
				expect(solA.muted).to.equal(true);
				expect(
					solB.input.gain.getValueAtTime(solB.immediate())
				).to.equal(1);
				expect(solB.muted).to.equal(false);
			}, 0.15);
			const soloMaxAbs = Math.max(
				Math.abs(soloBuffer.max()),
				Math.abs(soloBuffer.min())
			);
			expect(soloMaxAbs).to.equal(0);
			expect(soloBuffer.isSilent()).to.equal(true);

			const multiSoloBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const solMuted = new Solo().toDestination();
				new Signal(10).connect(solMuted);
				const solAlready = new Solo({ solo: true }).toDestination();
				new Signal(1).connect(solAlready);
				const solNew = new Solo({ solo: true }).toDestination();
				new Signal(2).connect(solNew);
				expect(
					solAlready.input.gain.getValueAtTime(solAlready.immediate())
				).to.equal(1);
				expect(solAlready.muted).to.equal(false);
				expect(
					solMuted.input.gain.getValueAtTime(solMuted.immediate())
				).to.equal(0);
				expect(solMuted.muted).to.equal(true);
				expect(
					solNew.input.gain.getValueAtTime(solNew.immediate())
				).to.equal(1);
				expect(solNew.muted).to.equal(false);
			}, 0.15);
			expect(multiSoloBuffer.value()).to.be.closeTo(3, 0.01);

			const pendingUnmuteBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const solA = new Solo({ solo: true }).toDestination();
				new Signal(1).connect(solA);
				const solB = new Solo().toDestination();
				new Signal(2).connect(solB);
				solA.solo = false;
				const solC = new Solo({ solo: true }).toDestination();
				expect(
					solA.input.gain.getValueAtTime(solA.immediate())
				).to.equal(0);
				expect(
					solB.input.gain.getValueAtTime(solB.immediate())
				).to.equal(0);
				expect(
					solC.input.gain.getValueAtTime(solC.immediate())
				).to.equal(1);
				expect(solA.muted).to.equal(true);
				expect(solB.muted).to.equal(true);
				expect(solC.muted).to.equal(false);
			}, 0.15);
			const pendingMaxAbs = Math.max(
				Math.abs(pendingUnmuteBuffer.max()),
				Math.abs(pendingUnmuteBuffer.min())
			);
			expect(pendingMaxAbs).to.equal(0);
			expect(pendingUnmuteBuffer.isSilent()).to.equal(true);

			const channelBuffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const chA = new Channel().toDestination();
				new Signal(1).connect(chA);
				const chB = new Channel({ solo: true }).toDestination();
				expect(chA.muted).to.equal(true);
				expect(chB.muted).to.equal(false);
			}, 0.15);
			const channelMaxAbs = Math.max(
				Math.abs(channelBuffer.max()),
				Math.abs(channelBuffer.min())
			);
			expect(channelMaxAbs).to.equal(0);
			expect(channelBuffer.isSilent()).to.equal(true);
		});
	});
});
