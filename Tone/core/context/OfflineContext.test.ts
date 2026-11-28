import "../clock/Transport.js";
import "./Destination.js";

import { expect } from "chai";

import { OfflineContext } from "./OfflineContext.js";

context("OfflineContext", () => {
	it("can be created an disposed", () => {
		const ctx = new OfflineContext(1, 0.1, 44100);
		ctx.dispose();
	});

	it("is setup with 0 lookAhead and offline clockSource", () => {
		const ctx = new OfflineContext(1, 0.1, 44100);
		expect(ctx.lookAhead).to.equal(0);
		expect(ctx.clockSource).to.equal("offline");
		return ctx.dispose();
	});

	it("now = currentTime", () => {
		const ctx = new OfflineContext(1, 0.1, 44100);
		expect(ctx.currentTime).to.equal(ctx.now());
		return ctx.dispose();
	});

	it("closing shouldn't do anything", () => {
		const ctx = new OfflineContext(1, 0.1, 44100);
		return ctx.close();
	});

	it("can render audio", async () => {
		const ctx = new OfflineContext(1, 0.2, 44100);
		const osc = ctx.createOscillator();
		osc.connect(ctx.rawContext.destination);
		osc.start(0.1);
		const buffer = await ctx.render();
		expect(buffer).to.have.property("length");
		expect(buffer).to.have.property("sampleRate");
		const array = buffer.getChannelData(0);
		for (let i = 0; i < array.length; i++) {
			if (array[i] !== 0) {
				expect(i / array.length).to.be.closeTo(0.5, 0.01);
				break;
			}
		}
	});

	it("can render audio not async", async () => {
		const ctx = new OfflineContext(1, 0.2, 44100);
		const osc = ctx.createOscillator();
		osc.connect(ctx.rawContext.destination);
		osc.start(0.1);
		const buffer = await ctx.render(false);
		expect(buffer).to.have.property("length");
		expect(buffer).to.have.property("sampleRate");
		const array = buffer.getChannelData(0);
		for (let i = 0; i < array.length; i++) {
			if (array[i] !== 0) {
				expect(i / array.length).to.be.closeTo(0.5, 0.01);
				break;
			}
		}
	});

	it("disposes initialized submodules and clears onstatechange safely on dispose", async () => {
		const ctx = new OfflineContext(1, 0.05, 44100);
		const transport = ctx.transport;
		const destination = ctx.destination;
		expect(ctx.rawContext.onstatechange).to.be.a("function");
		expect(transport.disposed).to.be.false;
		expect(destination.disposed).to.be.false;
		ctx.dispose();
		expect(ctx.disposed).to.be.true;
		expect(ctx.rawContext.onstatechange).to.equal(null);
		expect(transport.disposed).to.be.true;
		expect(destination.disposed).to.be.true;
		// Double dispose and close are safe idempotent no-ops
		ctx.dispose();
		await ctx.close();
	});
});
