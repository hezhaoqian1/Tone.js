import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { connectFrom, connectTo } from "../../../test/helper/Connect.js";
import { Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { Context } from "../../core/context/Context.js";
import { Signal } from "../../signal/Signal.js";
import { Volume } from "./Volume.js";

describe("Volume", () => {
	BasicTests(Volume);

	context("Volume", () => {
		it("handles input and output connections", () => {
			const vol = new Volume();
			vol.connect(connectTo());
			connectFrom().connect(vol);
			connectFrom().connect(vol.volume);
			vol.dispose();
		});

		it("can be constructed with volume value", () => {
			const vol = new Volume(-12);
			expect(vol.volume.value).to.be.closeTo(-12, 0.1);
			vol.dispose();
		});

		it("can be constructed with an options object", () => {
			const vol = new Volume({
				volume: 2,
			});
			expect(vol.volume.value).to.be.closeTo(2, 0.1);
			vol.dispose();
		});

		it("can be constructed with an options object and muted", () => {
			const vol = new Volume({
				mute: true,
			});
			expect(vol.mute).to.equal(true);
			vol.dispose();
		});

		it("can set/get with an object", () => {
			const vol = new Volume();
			vol.set({
				volume: -10,
			});
			expect(vol.get().volume).to.be.closeTo(-10, 0.1);
			vol.dispose();
		});

		it("unmuting returns to previous volume", () => {
			const vol = new Volume(-10);
			vol.mute = true;
			expect(vol.mute).to.equal(true);
			expect(vol.volume.value).to.equal(-Infinity);
			vol.mute = false;
			// returns the volume to what it was
			expect(vol.volume.value).to.be.closeTo(-10, 0.1);
			vol.dispose();
		});

		it("passes the incoming signal through", () => {
			return PassAudio((input) => {
				const vol = new Volume().toDestination();
				input.connect(vol);
			});
		});

		it.skip("passes the incoming stereo signal through", () => {
			// return PassAudioStereo(function(input) {
			// 	const vol = new Volume().toDestination();
			// 	input.connect(vol);
			// });
		});

		it("can lower the volume", async () => {
			const buffer = await Offline(() => {
				const vol = new Volume(-10).toDestination();
				new Signal(1).connect(vol);
			});
			expect(buffer.value()).to.be.closeTo(0.315, 0.01);
		});

		it("can mute the volume", async () => {
			const buffer = await Offline(() => {
				const vol = new Volume(0).toDestination();
				new Signal(1).connect(vol);
				vol.mute = true;
			});
			expect(buffer.isSilent()).to.equal(true);
		});

		it("muted when volume is set to -Infinity", async () => {
			const buffer = await Offline(() => {
				const vol = new Volume(-Infinity).toDestination();
				new Signal(1).connect(vol);
				expect(vol.mute).to.equal(true);
			});
			expect(buffer.isSilent()).to.equal(true);
		});

		it("setting the volume unmutes it and reports itself as unmuted", () => {
			const vol = new Volume(0).toDestination();
			vol.mute = true;
			expect(vol.mute).to.equal(true);
			vol.volume.value = 0;
			expect(vol.mute).is.equal(false);
			vol.dispose();
		});

		it("multiple calls to mute still return the vol to the original", () => {
			const vol = new Volume(-20);
			vol.mute = true;
			vol.mute = true;
			expect(vol.mute).to.equal(true);
			expect(vol.volume.value).to.equal(-Infinity);
			vol.mute = false;
			vol.mute = false;
			expect(vol.volume.value).to.be.closeTo(-20, 0.5);
			vol.dispose();
		});

		it("initializes muted immediately before lookAhead and preserves unmuted volume", async () => {
			const ctx = new Context({
				clockSource: "offline",
				lookAhead: 0.1,
			});
			try {
				const vol = new Volume({
					context: ctx,
					volume: -6,
					mute: true,
				});
				expect(vol.volume.getValueAtTime(vol.immediate())).to.equal(
					-Infinity
				);
				expect(vol.mute).to.equal(true);
				vol.mute = true;
				vol.mute = false;
				expect(vol.volume.value).to.be.closeTo(-6, 0.1);
				expect(vol.mute).to.equal(false);
				vol.dispose();

				const defaultVol = new Volume({
					context: ctx,
					mute: true,
				});
				expect(
					defaultVol.volume.getValueAtTime(defaultVol.immediate())
				).to.equal(-Infinity);
				expect(defaultVol.mute).to.equal(true);
				defaultVol.mute = false;
				expect(defaultVol.volume.value).to.be.closeTo(0, 0.1);
				defaultVol.dispose();
			} finally {
				await ctx.close();
				ctx.dispose();
			}
		});

		it("outputs silence before lookAhead when constructed muted", async () => {
			const buffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const vol = new Volume({
					volume: -6,
					mute: true,
				}).toDestination();
				new Signal(1).connect(vol);
			}, 0.2);
			expect(buffer.isSilent()).to.equal(true);
		});

		it("applies mute and volume atomically in set() and validates muted volume", async () => {
			// set({ mute: true, volume }) must remain silent and preserve volume for unmuting
			let restoredAfterSet = -Infinity;
			const mutedBuffer = await Offline(() => {
				const vol = new Volume(0).toDestination();
				new Signal(1).connect(vol);
				vol.set({ mute: true, volume: -12 });
				expect(vol.mute).to.equal(true);
				expect(vol.volume.value).to.equal(-Infinity);

				const unmuteVol = new Volume(0);
				unmuteVol.set({ mute: true, volume: -12 });
				expect(unmuteVol.mute).to.equal(true);
				unmuteVol.mute = false;
				restoredAfterSet = unmuteVol.volume.value;
				unmuteVol.dispose();
			}, 0.05);
			expect(mutedBuffer.isSilent()).to.equal(true);
			expect(restoredAfterSet).to.be.closeTo(-12, 0.1);

			// set(get()) while muted preserves previous unmuted volume
			const roundTripVol = new Volume(-10);
			roundTripVol.mute = true;
			roundTripVol.set(roundTripVol.get());
			expect(roundTripVol.mute).to.equal(true);
			roundTripVol.mute = false;
			expect(roundTripVol.volume.value).to.be.closeTo(-10, 0.1);

			// volB.set(volA.get()) on an unmuted Volume preserves volB's current pre-mute volume
			const mutedSource = new Volume(-20);
			mutedSource.mute = true;
			const targetVol = new Volume(0);
			targetVol.volume.value = -12;
			targetVol.set(mutedSource.get());
			expect(targetVol.mute).to.equal(true);
			targetVol.mute = false;
			expect(targetVol.volume.value).to.be.closeTo(-12, 0.1);
			mutedSource.dispose();
			targetVol.dispose();

			// Already-muted set({ mute: true, volume }) does not touch AudioParam and stays silent on sibling property error
			const alreadyMuted = new Volume({ mute: true, volume: -6 });
			const setValueSpy = sinon.spy(
				alreadyMuted.volume,
				"setValueAtTime"
			);
			try {
				alreadyMuted.set({ mute: true, volume: -15 });
				expect(setValueSpy.callCount).to.equal(0);
				expect(alreadyMuted.mute).to.equal(true);
				expect(() =>
					alreadyMuted.set({
						mute: true,
						volume: -3,
						channelCount: 0,
					} as Parameters<Volume["set"]>[0])
				).to.throw(Error);
				expect(alreadyMuted.mute).to.equal(true);
				expect(setValueSpy.callCount).to.equal(0);
			} finally {
				sinon.restore();
			}
			alreadyMuted.mute = false;
			expect(alreadyMuted.volume.value).to.be.closeTo(-15, 0.1);
			alreadyMuted.dispose();

			// set({ mute: false, volume }) unmutes directly to target volume
			roundTripVol.mute = true;
			roundTripVol.set({ mute: false, volume: -6 });
			expect(roundTripVol.mute).to.equal(false);
			expect(roundTripVol.volume.value).to.be.closeTo(-6, 0.1);

			// Invalid muted volume throws without unmuting or corrupting _unmutedVolume
			roundTripVol.mute = true;
			expect(() =>
				roundTripVol.set({ mute: true, volume: NaN })
			).to.throw(RangeError);
			expect(roundTripVol.mute).to.equal(true);
			roundTripVol.mute = false;
			expect(roundTripVol.volume.value).to.be.closeTo(-6, 0.1);
			roundTripVol.dispose();

			expect(() => new Volume({ mute: true, volume: NaN })).to.throw(
				RangeError
			);
		});
	});
});
