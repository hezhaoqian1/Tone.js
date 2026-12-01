import { expect } from "chai";

import { warns } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { PassAudio } from "../../../test/helper/PassAudio.js";
import { MidSideSplit } from "../../component/channel/MidSideSplit.js";
import { Signal } from "../../signal/Signal.js";
import { Oscillator } from "../../source/oscillator/Oscillator.js";
import { getContext } from "../Global.js";
import { DestinationInstance } from "./Destination.js";
import { Gain } from "./Gain.js";

describe("Destination", () => {
	it("creates itself on the context", () => {
		expect(getContext().destination).instanceOf(DestinationInstance);
	});

	it("can be muted and unmuted", () => {
		return Offline((context) => {
			context.destination.mute = false;
			expect(context.destination.mute).to.equal(false);
			context.destination.mute = true;
			expect(context.destination.mute).to.equal(true);
		});
	});

	it("passes audio through", () => {
		return PassAudio((input) => {
			input.toDestination();
		});
	});

	it("passes no audio when muted", async () => {
		const buffer = await Offline((context) => {
			new Oscillator().toDestination().start(0);
			context.destination.mute = true;
		});
		expect(buffer.isSilent()).to.equal(true);
	});

	it("has a master volume control", () => {
		return Offline((context) => {
			context.destination.volume.value = -20;
			expect(context.destination.volume.value).to.be.closeTo(-20, 0.1);
		});
	});

	it("warns when toMaster is called", () => {
		warns(() => {
			const osc = new Oscillator().toMaster();
			osc.dispose();
		});
	});

	it("can get the maxChannelCount", () => {
		return Offline(
			(context) => {
				expect(context.destination.maxChannelCount).to.equal(4);
			},
			0.1,
			4
		);
	});

	it.skip("can set the audio channel configuration", () => {
		return Offline(
			(context) => {
				expect(context.destination.channelCount).to.equal(4);
				context.destination.channelCountMode = "explicit";
				context.destination.channelInterpretation = "discrete";
				expect(context.destination.channelCountMode).to.equal(
					"explicit"
				);
				expect(context.destination.channelInterpretation).to.equal(
					"discrete"
				);
			},
			0.1,
			4
		);
	});

	it("can pass audio through chained nodes", () => {
		return PassAudio((input) => {
			const gain = input.context.createGain();
			input.connect(gain);
			input.context.destination.chain(gain);
		});
	});

	it("disconnects previous chain edges on re-chain, reorder, clear, and failed chain rollback while preserving side taps", async () => {
		// 1. Removing a node from the chain must not double-route through the removed node
		const removedBuffer = await Offline((context) => {
			const sig = new Signal(1).toDestination();
			const gainA = new Gain(0.5);
			const gainB = new Gain(0.5);
			context.destination.chain(gainA, gainB);
			context.destination.chain(gainA);
			return () => {
				expect(sig.disposed).to.equal(false);
			};
		}, 0.05);
		expect(removedBuffer.getValueAtTime(0.02)).to.be.closeTo(0.5, 1e-4);

		// 2. Reordering nodes must not leave a cycle that mutes audio
		const reorderedBuffer = await Offline((context) => {
			new Signal(1).toDestination();
			const gainA = new Gain(0.5);
			const gainB = new Gain(0.5);
			context.destination.chain(gainA, gainB);
			context.destination.chain(gainB, gainA);
		}, 0.05);
		expect(reorderedBuffer.getValueAtTime(0.02)).to.be.closeTo(0.25, 1e-4);

		// 3. Clearing the chain bypasses removed effects and disconnects them from destination.output
		const clearedBuffer = await Offline((context) => {
			new Signal(1).toDestination();
			const gainA = new Gain(0.5);
			context.destination.chain(gainA);
			context.destination.chain();
		}, 0.05);
		expect(clearedBuffer.getValueAtTime(0.02)).to.be.closeTo(1, 1e-4);

		// 4. Side taps on previously chained nodes are preserved while destination chain edges are removed
		const tapBuffer = await Offline((context) => {
			const sig = new Signal(1);
			const gainA = new Gain(0.5);
			const gainB = new Gain(0.25);
			const tap = new Gain(1);
			gainA.connect(tap);
			context.destination.chain(gainA);
			context.destination.chain(gainB);
			// Route sig -> gainA -> tap -> destination (through gainB) = 0.5 * 0.25 = 0.125
			sig.connect(gainA);
			tap.toDestination();
		}, 0.05);
		expect(tapBuffer.getValueAtTime(0.02)).to.be.closeTo(0.125, 1e-4);

		// 5. Mid-chain error rolls back partial connections and restores direct input -> output path
		const rollbackBuffer = await Offline((context) => {
			new Signal(1).toDestination();
			const gainA = new Gain(0.5);
			const split = new MidSideSplit();
			expect(() => context.destination.chain(gainA, split)).to.throw(
				Error
			);
			// Verify gainA was disconnected from split during rollback (second disconnect throws)
			expect(() => gainA.disconnect(split)).to.throw(Error);
			split.dispose();
		}, 0.05);
		expect(rollbackBuffer.getValueAtTime(0.02)).to.be.closeTo(1, 1e-4);

		// 6. Disposing Destination disconnects chained user nodes while preserving user side taps
		const disposeTapBuffer = await Offline((context) => {
			const sig = new Signal(1);
			const gainA = new Gain(0.5);
			const tap = new Gain(1).toDestination();
			const extraDest = new DestinationInstance({ context });
			gainA.connect(tap);
			extraDest.chain(gainA);
			extraDest.dispose();
			expect(() => gainA.disconnect(extraDest.output)).to.throw(Error);
			sig.connect(gainA);
		}, 0.05);
		expect(disposeTapBuffer.getValueAtTime(0.02)).to.be.closeTo(0.5, 1e-4);
	});
});
