import { expect } from "chai";
import sinon from "sinon";

import { Offline } from "../../../test/helper/Offline.js";
import { TransportInstance } from "./Transport.js";
import { TransportEvent } from "./TransportEvent.js";

describe("TransportEvent", () => {
	it("can be created and disposed", () => {
		return Offline((context) => {
			const transport = new TransportInstance({ context });
			const event = new TransportEvent(transport, {
				time: 0,
			});
			event.dispose();
		});
	});

	it("has a unique id", () => {
		return Offline((context) => {
			const transport = new TransportInstance({ context });
			const event = new TransportEvent(transport, {
				time: 0,
			});
			expect(event.id).to.be.a("number");
			event.dispose();
		});
	});

	it("can invoke the callback", async () => {
		let wasInvoked = false;
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			const event = new TransportEvent(transport, {
				callback: (time) => {
					expect(time).to.equal(100);
					wasInvoked = true;
				},
				time: 0,
			});
			event.invoke(100);
		});
		expect(wasInvoked).to.equal(true);
	});

	it("invokes integer-tick events at 0 BPM without NaN and skips unreachable fractional-tick events", async () => {
		const integerTimes: number[] = [];
		const fractionalTimes: number[] = [];
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			transport.bpm.value = 0;

			const intEvent = new TransportEvent(transport, {
				callback: (time) => integerTimes.push(time),
				time: 0,
			});
			intEvent.invoke(0.5);

			const ulpEvent = new TransportEvent(transport, {
				callback: (time) => integerTimes.push(time),
				time: 192 + 2.842170943040401e-14,
			});
			ulpEvent.invoke(0.5);

			const fracEvent = new TransportEvent(transport, {
				callback: (time) => fractionalTimes.push(time),
				time: 0.5,
			});
			fracEvent.invoke(0.5);

			const infEvent = new TransportEvent(transport, {
				time: Infinity,
			});
			expect(infEvent.floatTime).to.equal(Infinity);

			intEvent.dispose();
			ulpEvent.dispose();
			fracEvent.dispose();
			infEvent.dispose();
		});
		expect(integerTimes).to.deep.equal([0.5, 0.5]);
		expect(fractionalTimes).to.deep.equal([]);

		const midTickTimes: number[] = [];
		const midTickUnreachable: number[] = [];
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			transport.bpm.setValueAtTime(120, 0);
			transport.bpm.setValueAtTime(0, 0.1);
			const tickTime = 38 / 384;

			const beforeEvent = new TransportEvent(transport, {
				callback: (time) => midTickTimes.push(time),
				time: 38.208,
			});
			beforeEvent.invoke(tickTime);

			const atBoundaryEvent = new TransportEvent(transport, {
				callback: (time) => midTickTimes.push(time),
				time: 38.4,
			});
			atBoundaryEvent.invoke(tickTime);

			const ulpBoundaryEvent = new TransportEvent(transport, {
				callback: (time) => midTickTimes.push(time),
				time: 38.4 + 2e-14,
			});
			ulpBoundaryEvent.invoke(tickTime);

			const afterEvent = new TransportEvent(transport, {
				callback: (time) => midTickUnreachable.push(time),
				time: 38.784,
			});
			afterEvent.invoke(tickTime);

			beforeEvent.dispose();
			atBoundaryEvent.dispose();
			ulpBoundaryEvent.dispose();
			afterEvent.dispose();
		});
		expect(midTickTimes).to.have.length(3);
		expect(midTickTimes[0]).to.be.closeTo(0.0995, 1e-6);
		expect(midTickTimes[1]).to.be.closeTo(0.1, 1e-6);
		expect(midTickTimes[2]).to.be.closeTo(0.1, 1e-6);
		expect(midTickUnreachable).to.deep.equal([]);
	});

	it("detaches once events before invoking callbacks so throwing callbacks do not double-fire", async () => {
		let calls = 0;
		let clearedBeforeCallback = false;
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			const clearSpy = sinon.spy(transport, "clear");
			try {
				const event = new TransportEvent(transport, {
					callback: () => {
						calls++;
						clearedBeforeCallback = clearSpy.calledWith(event.id);
						throw new Error("once callback failure");
					},
					once: true,
					time: 0,
				});
				expect(() => event.invoke(0)).to.throw("once callback failure");
				expect(() => event.invoke(1)).to.not.throw();
			} finally {
				clearSpy.restore();
			}
		});
		expect(clearedBeforeCallback).to.equal(true);
		expect(calls).to.equal(1);
	});
});
