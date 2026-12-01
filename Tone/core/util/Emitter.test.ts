import { expect } from "chai";

import { Emitter } from "./Emitter.js";

describe("Emitter", () => {
	it("can be created and disposed", () => {
		const emitter = new Emitter();
		emitter.dispose();
	});

	it("can bind events", (done) => {
		const emitter = new Emitter();
		emitter.on("something", () => {
			done();
			emitter.dispose();
		});
		emitter.emit("something");
		emitter.dispose();
	});

	it("can unbind events", () => {
		const emitter = new Emitter();
		const callback = () => {
			throw new Error("should call this");
		};
		emitter.on("something", callback);
		emitter.off("something", callback);
		emitter.emit("something");
		emitter.dispose();
	});

	it("can unbind duplicate events", () => {
		const emitter = new Emitter();
		const callback = () => {
			throw new Error("should call this");
		};
		emitter.on("something", callback);
		emitter.on("something", callback);
		emitter.on("something", callback);
		emitter.off("something", callback);
		emitter.emit("something");
		emitter.dispose();
	});

	it("'off' does nothing if there is no event scheduled", () => {
		const emitter = new Emitter();
		const callback = () => {
			throw new Error("should call this");
		};
		emitter.off("something", callback);
		emitter.emit("something");
		emitter.dispose();
	});

	it("removes all events when no callback is given", () => {
		const emitter = new Emitter();
		emitter.on("something", () => {
			throw new Error("should call this");
		});
		emitter.on("something", () => {
			throw new Error("should call this");
		});
		emitter.off("something");
		emitter.emit("something");
		emitter.off("something-else");
		emitter.dispose();
	});

	it("can remove an event while emitting", (done) => {
		const emitter = new Emitter();
		emitter.on("something", () => {
			emitter.off("something");
		});
		emitter.on("something-else", () => {
			emitter.dispose();
			done();
		});
		emitter.emit("something");
		emitter.emit("something-else");
	});

	it("can invoke an event once", () => {
		const emitter = new Emitter();
		emitter.once("something", (val) => {
			expect(val).to.equal(1);
		});
		emitter.emit("something", 1);
		emitter.emit("something", 2);
		emitter.dispose();
	});

	it("can pass arguments to the callback", (done) => {
		const emitter = new Emitter();
		emitter.on("something", (arg0, arg1) => {
			expect(arg0).to.equal("A");
			expect(arg1).to.equal("B");
			emitter.dispose();
			done();
		});
		emitter.emit("something", "A", "B");
	});

	// it("can mixin its methods to another object", done => {
	// 	const emitter = {};
	// 	Emitter.mixin(emitter);
	// 	emitter.on("test", done);
	// 	emitter.emit("test");
	// });

	it("preserves hyphenated/namespaced event names and supports whitespace-separated events and Object.prototype keys", () => {
		const emitter = new Emitter();
		let hyphenCalls = 0;
		let multiCalls = 0;
		let protoCalls = 0;

		emitter.on("something-else", () => {
			hyphenCalls++;
		});
		emitter.emit("something");
		expect(hyphenCalls).to.equal(0);
		emitter.emit("something-else");
		expect(hyphenCalls).to.equal(1);

		const onMulti = () => {
			multiCalls++;
		};
		emitter.on("  start   stop  ", onMulti);
		emitter.emit("start");
		emitter.emit("stop");
		expect(multiCalls).to.equal(2);
		emitter.off("start stop", onMulti);
		emitter.emit("start");
		emitter.emit("stop");
		expect(multiCalls).to.equal(2);

		emitter.on("hasOwnProperty", () => {
			protoCalls++;
		});
		emitter.on("toString", () => {
			protoCalls++;
		});
		emitter.emit("hasOwnProperty");
		emitter.emit("toString");
		expect(protoCalls).to.equal(2);
		emitter.off("hasOwnProperty");
		emitter.emit("hasOwnProperty");
		expect(protoCalls).to.equal(2);
		emitter.dispose();
	});

	it("detaches once() before invoking, allows off() with original callback, and preserves this binding", () => {
		const emitter = new Emitter();

		// off(event, origFn) cancels pending once()
		let cancelledCalls = 0;
		const cancelledFn = () => {
			cancelledCalls++;
		};
		emitter.once("cancel", cancelledFn);
		emitter.off("cancel", cancelledFn);
		emitter.emit("cancel");
		expect(cancelledCalls).to.equal(0);

		// throwing once() does not re-fire on next emit
		let throwCalls = 0;
		emitter.once("boom", () => {
			throwCalls++;
			throw new Error("once boom");
		});
		expect(() => emitter.emit("boom")).to.throw("once boom");
		emitter.emit("boom");
		expect(throwCalls).to.equal(1);

		// re-entrant once() does not loop
		let reentrantCalls = 0;
		emitter.once("reenter", function (this: unknown) {
			expect(this).to.equal(emitter);
			reentrantCalls++;
			emitter.emit("reenter");
		});
		emitter.emit("reenter");
		expect(reentrantCalls).to.equal(1);

		emitter.dispose();
	});

	it("suppresses listeners removed or disposed mid-emit and does not resurrect _events on off()", () => {
		// 1. off(event, second) mid-emit suppresses second without skipping third
		const emitter = new Emitter();
		const order: string[] = [];
		let toggled = false;
		const second = () => {
			order.push("second");
		};
		emitter.on("tick", () => {
			order.push("first");
			if (!toggled) {
				toggled = true;
				emitter.off("tick", second);
				// Re-adding during the same emit must not fire until the next emit
				emitter.on("tick", second);
			}
		});
		emitter.on("tick", second);
		emitter.on("tick", () => {
			order.push("third");
		});
		emitter.emit("tick");
		expect(order).to.deep.equal(["first", "third"]);
		emitter.emit("tick");
		expect(order).to.deep.equal([
			"first",
			"third",
			"first",
			"third",
			"second",
		]);
		emitter.dispose();

		// 2. dispose() mid-emit suppresses remaining listeners and off() after dispose does not resurrect _events
		const emitter2 = new Emitter();
		let secondFired = false;
		emitter2.on("tick", () => {
			emitter2.dispose();
		});
		emitter2.on("tick", () => {
			secondFired = true;
		});
		emitter2.emit("tick");
		expect(secondFired).to.be.false;
		emitter2.off("tick");
		expect((emitter2 as unknown as { _events?: unknown })._events).to.equal(
			undefined
		);

		// 3. Works identically on Emitter.mixin classes without running Emitter's constructor
		class Mixed {
			on!: Emitter["on"];
			once!: Emitter["once"];
			off!: Emitter["off"];
			emit!: Emitter["emit"];
			dispose(): void {
				Emitter.prototype.dispose.call(this);
			}
		}
		Emitter.mixin(Mixed);
		const mixed = new Mixed();
		let mixedOnceCalls = 0;
		const mixedOnce = () => {
			mixedOnceCalls++;
		};
		mixed.once("ping", mixedOnce);
		mixed.off("ping", mixedOnce);
		mixed.emit("ping");
		expect(mixedOnceCalls).to.equal(0);

		let mixedAfterDispose = false;
		mixed.on("ping", () => {
			mixed.dispose();
		});
		mixed.on("ping", () => {
			mixedAfterDispose = true;
		});
		mixed.emit("ping");
		expect(mixedAfterDispose).to.be.false;
	});
});
