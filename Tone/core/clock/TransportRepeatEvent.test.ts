import { expect } from "chai";
import sinon from "sinon";

import { Offline } from "../../../test/helper/Offline.js";
import { TransportInstance } from "./Transport.js";
import { TransportRepeatEvent } from "./TransportRepeatEvent.js";

describe("TransportRepeatEvent", () => {
	it("can be created and disposed", async () => {
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			const event = new TransportRepeatEvent(transport, {
				duration: 100,
				interval: 4,
				time: 0,
			});
			event.dispose();
		});
	});

	it("generates a unique event ID", async () => {
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			const event = new TransportRepeatEvent(transport, {
				time: 0,
			});
			expect(event.id).to.be.a("number");
			event.dispose();
		});
	});

	it("is removed from the Transport when disposed", async () => {
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			const event = new TransportRepeatEvent(transport, {
				time: 0,
			});
			event.dispose();
			// @ts-ignore
			expect(transport._timeline.length).to.equal(0);
		});
	});

	it("does not schedule occurrences for non-positive, sub-epsilon, NaN, or Infinity intervals", async () => {
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			const scheduleOnceSpy = sinon.spy(transport, "scheduleOnce");
			try {
				const events = [
					new TransportRepeatEvent(transport, {
						duration: 2e-6,
						interval: 5e-7,
						time: 0,
					}),
					new TransportRepeatEvent(transport, {
						interval: 0,
						time: 0,
					}),
					new TransportRepeatEvent(transport, {
						interval: -1,
						time: 0,
					}),
					new TransportRepeatEvent(transport, {
						interval: NaN,
						time: 0,
					}),
					new TransportRepeatEvent(transport, {
						interval: Infinity,
						time: 0,
					}),
				];
				transport.ticks = 10;
				expect(scheduleOnceSpy.callCount).to.equal(0);
				for (const event of events) {
					event.dispose();
				}
			} finally {
				scheduleOnceSpy.restore();
			}
		});
	});

	it("stops scheduling instead of stalling when floatTime + interval hits float64 ULP precision", async () => {
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			const scheduleOnceSpy = sinon.spy(transport, "scheduleOnce");
			try {
				const event = new TransportRepeatEvent(transport, {
					duration: 1,
					interval: 0.05,
					time: 1e15,
				});
				expect(scheduleOnceSpy.callCount).to.equal(1);
				event.dispose();
			} finally {
				scheduleOnceSpy.restore();
			}
		});
	});

	it("ignores stale child callback invocations after restart", async () => {
		await Offline((context) => {
			const transport = new TransportInstance({ context });
			const scheduleOnceSpy = sinon.spy(transport, "scheduleOnce");
			try {
				let callbackCount = 0;
				const event = new TransportRepeatEvent(transport, {
					callback: () => {
						callbackCount++;
					},
					interval: 10,
					time: 0,
				});
				const staleChildCb = scheduleOnceSpy.firstCall.args[0];
				transport.ticks = 50;
				const countAfterRestart = scheduleOnceSpy.callCount;
				staleChildCb(0.1);
				expect(callbackCount).to.equal(0);
				expect(scheduleOnceSpy.callCount).to.equal(countAfterRestart);
				event.dispose();
			} finally {
				scheduleOnceSpy.restore();
			}
		});
	});
});
