import { expect } from "chai";
import sinon from "sinon";

import { Context } from "./Context.js";
import { OfflineContext } from "./OfflineContext.js";
import { onContextRunning } from "./OnRunning.js";

context("onContextRunning", () => {
	it("callback is invoked immediately when offline context is used", () => {
		const ctx = new OfflineContext(1, 0.1, 44100);
		let wasInvoked = false;

		onContextRunning(ctx, () => {
			wasInvoked = true;
		});

		expect(wasInvoked).to.be.true;
		ctx.dispose();
	});

	it("callback is invoked immediately when context is already running", async () => {
		const ctx = new Context();
		await ctx.resume();
		let wasInvoked = false;

		onContextRunning(ctx, () => {
			wasInvoked = true;
		});

		expect(wasInvoked).to.be.true;
		ctx.dispose();
	});

	it("callback is invoked when the context starts running", async () => {
		const ctx = new Context();
		let wasInvoked = false;

		onContextRunning(ctx, () => {
			wasInvoked = true;
		});

		expect(wasInvoked).to.be.false;

		await ctx.resume();
		expect(wasInvoked).to.be.true;

		ctx.dispose();
	});

	it("can remove the callback with the returned function", async () => {
		const ctx = new Context();
		let wasInvoked = false;
		const remove = onContextRunning(ctx, () => {
			wasInvoked = true;
		});
		expect(wasInvoked).to.be.false;
		remove();

		await ctx.resume();

		expect(wasInvoked).to.be.false;
		ctx.dispose();
	});

	it("does not invoke callback on a disposed or rendered OfflineContext", async () => {
		const disposedOffline = new OfflineContext(1, 0.1, 44100);
		disposedOffline.dispose();
		let disposedInvoked = false;
		onContextRunning(disposedOffline, () => {
			disposedInvoked = true;
		});
		expect(disposedInvoked).to.be.false;

		const renderedOffline = new OfflineContext(1, 0.05, 44100);
		await renderedOffline.render();
		let renderedInvoked = false;
		onContextRunning(renderedOffline, () => {
			renderedInvoked = true;
		});
		expect(renderedInvoked).to.be.false;
		renderedOffline.dispose();
	});

	it("does not attach a listener or invoke callback on a closed Context", async () => {
		const closedCtx = new Context();
		try {
			await closedCtx.close();
			let closedInvoked = false;
			onContextRunning(closedCtx, () => {
				closedInvoked = true;
			});
			expect(closedInvoked).to.be.false;
			expect(
				(
					closedCtx as unknown as {
						_events?: { statechange?: unknown[] };
					}
				)._events?.statechange?.length ?? 0
			).to.equal(0);
			closedCtx.emit("statechange", "running");
			expect(closedInvoked).to.be.false;
		} finally {
			closedCtx.dispose();
		}
	});

	it("detaches before invoking a throwing callback so subsequent running events do not re-fire", async () => {
		const throwCtx = new Context();
		try {
			let calls = 0;
			onContextRunning(throwCtx, () => {
				calls++;
				throw new Error("boom");
			});
			expect(() => throwCtx.emit("statechange", "running")).to.throw(
				"boom"
			);
			throwCtx.emit("statechange", "running");
			expect(calls).to.equal(1);
		} finally {
			throwCtx.dispose();
			await throwCtx.close();
		}
	});

	it("detaches on close event or context.close()", async () => {
		const closingCtx = new Context();
		try {
			let closingCalls = 0;
			onContextRunning(closingCtx, () => {
				closingCalls++;
			});
			closingCtx.emit("statechange", "closed");
			closingCtx.emit("statechange", "running");
			expect(closingCalls).to.equal(0);
		} finally {
			await closingCtx.close();
			closingCtx.dispose();
		}

		const closedAfterAwaitCtx = new Context();
		try {
			let closedAfterAwaitCalls = 0;
			onContextRunning(closedAfterAwaitCtx, () => {
				closedAfterAwaitCalls++;
			});
			await closedAfterAwaitCtx.close();
			closedAfterAwaitCtx.emit("statechange", "running");
			expect(closedAfterAwaitCalls).to.equal(0);
		} finally {
			closedAfterAwaitCtx.dispose();
		}
	});

	it("does not call off() or resurrect _events when removing an active listener after dispose", async () => {
		const disposedCtx = new Context();
		const offSpy = sinon.spy(disposedCtx, "off");
		try {
			const remove = onContextRunning(disposedCtx, () => {});
			disposedCtx.dispose();
			remove();
			expect(offSpy.callCount).to.equal(0);
			expect(
				(disposedCtx as unknown as { _events?: unknown })._events
			).to.equal(undefined);
		} finally {
			offSpy.restore();
			await disposedCtx.close();
		}
	});
});
