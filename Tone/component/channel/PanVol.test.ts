import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { Context } from "../../core/context/Context.js";
import { Signal } from "../../signal/Signal.js";
import { Panner } from "./Panner.js";
import { PanVol } from "./PanVol.js";

describe("PanVol", () => {
	BasicTests(PanVol);

	context("Pan and Volume", () => {
		it("can be constructed with the panning and volume value", () => {
			const panVol = new PanVol(0.3, -12);
			expect(panVol.pan.value).to.be.closeTo(0.3, 0.001);
			expect(panVol.volume.value).to.be.closeTo(-12, 0.1);
			panVol.dispose();
		});

		it("can be constructed with an options object", () => {
			const panVol = new PanVol({
				mute: true,
				pan: 0.2,
			});
			expect(panVol.pan.value).to.be.closeTo(0.2, 0.001);
			expect(panVol.mute).to.be.true;
			panVol.dispose();
		});

		it("can set/get with an object", () => {
			const panVol = new PanVol();
			panVol.set({
				volume: -10,
			});
			expect(panVol.get().volume).to.be.closeTo(-10, 0.1);
			panVol.dispose();
		});

		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const panVol = new PanVol().toDestination();
				input.connect(panVol);
			});
		});

		it("can mute the volume", async () => {
			const buffer = await Offline(() => {
				const vol = new PanVol(0).toDestination();
				new Signal(1).connect(vol);
				vol.mute = true;
			});
			expect(buffer.isSilent()).to.be.true;
		});

		it("initializes muted immediately before lookAhead and preserves unmuted volume", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			try {
				const panVol = new PanVol({
					context: ctx,
					volume: -6,
					mute: true,
				});
				expect(
					panVol.volume.getValueAtTime(panVol.immediate())
				).to.equal(-Infinity);
				expect(panVol.mute).to.be.true;
				panVol.mute = false;
				expect(panVol.volume.value).to.be.closeTo(-6, 0.1);
				expect(panVol.mute).to.be.false;
				panVol.dispose();
			} finally {
				await ctx.close();
				ctx.dispose();
			}
		});

		it("outputs silence before lookAhead when constructed muted", async () => {
			const buffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const panVol = new PanVol({
					volume: -6,
					mute: true,
				}).toDestination();
				new Signal(1).connect(panVol);
			}, 0.2);
			expect(buffer.isSilent()).to.be.true;
		});

		it("applies mute and volume atomically in set() and disposes panner on constructor error", async () => {
			const buffer = await Offline(() => {
				const panVol = new PanVol(0, 0).toDestination();
				new Signal(1).connect(panVol);
				panVol.set({ mute: true, volume: -12, pan: 0.25 });
				expect(panVol.mute).to.equal(true);
				expect(panVol.pan.value).to.be.closeTo(0.25, 0.001);
			}, 0.05);
			expect(buffer.isSilent()).to.equal(true);

			const panVol = new PanVol(0, -10);
			panVol.set({ mute: true, volume: -6 });
			expect(panVol.mute).to.equal(true);
			panVol.mute = false;
			expect(panVol.volume.value).to.be.closeTo(-6, 0.1);
			panVol.dispose();

			const pannerDisposeSpy = sinon.spy(Panner.prototype, "dispose");
			try {
				expect(() => new PanVol({ pan: 0, volume: NaN })).to.throw(
					Error
				);
				expect(pannerDisposeSpy.callCount).to.equal(1);
			} finally {
				sinon.restore();
			}
		});
	});
});
