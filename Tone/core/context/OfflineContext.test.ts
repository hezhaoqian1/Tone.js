import "../clock/Transport.js";
import "./Destination.js";

import { expect } from "chai";

import { getContext } from "./GlobalContext.js";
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

	it("advances immediate() identically to currentTime on each tick during render()", async () => {
		const ctx = new OfflineContext(1, 0.05, 44100);
		const samples: Array<{
			currentTime: number;
			globalImmediate: number;
			immediate: number;
			now: number;
		}> = [];
		ctx.on("tick", () => {
			samples.push({
				currentTime: ctx.currentTime,
				globalImmediate: getContext().immediate(),
				immediate: ctx.immediate(),
				now: ctx.now(),
			});
		});
		try {
			await ctx.render();
			expect(samples.length).to.be.greaterThan(1);
			expect(samples[0].currentTime).to.equal(0);
			expect(samples[samples.length - 1].currentTime).to.be.greaterThan(
				0
			);
			for (let i = 0; i < samples.length; i++) {
				expect(samples[i].immediate).to.equal(samples[i].currentTime);
				expect(samples[i].globalImmediate).to.equal(
					samples[i].currentTime
				);
				expect(samples[i].now).to.equal(samples[i].currentTime);
				if (i > 0) {
					expect(samples[i].immediate).to.be.greaterThan(
						samples[i - 1].immediate
					);
				}
			}
			expect(ctx.immediate()).to.equal(ctx.currentTime);
		} finally {
			ctx.dispose();
		}
	});

	it("keeps immediate() equal to currentTime on each tick when lookAhead and now() are overridden", async () => {
		const ctx = new OfflineContext(1, 0.05, 44100);
		ctx.lookAhead = 0.1;
		ctx.now = () => ctx.currentTime + ctx.lookAhead;
		const samples: Array<{
			currentTime: number;
			globalImmediate: number;
			immediate: number;
			now: number;
		}> = [];
		ctx.on("tick", () => {
			samples.push({
				currentTime: ctx.currentTime,
				globalImmediate: getContext().immediate(),
				immediate: ctx.immediate(),
				now: ctx.now(),
			});
		});
		try {
			await ctx.render();
			expect(samples.length).to.be.greaterThan(1);
			expect(samples[0].currentTime).to.equal(0);
			expect(samples[samples.length - 1].currentTime).to.be.greaterThan(
				0
			);
			for (let i = 0; i < samples.length; i++) {
				expect(samples[i].immediate).to.equal(samples[i].currentTime);
				expect(samples[i].globalImmediate).to.equal(
					samples[i].currentTime
				);
				expect(samples[i].now).to.equal(samples[i].currentTime + 0.1);
				expect(samples[i].immediate).to.not.equal(samples[i].now);
				if (i > 0) {
					expect(samples[i].immediate).to.be.greaterThan(
						samples[i - 1].immediate
					);
				}
			}
			expect(ctx.immediate()).to.equal(ctx.currentTime);
			expect(ctx.now()).to.equal(ctx.currentTime + 0.1);
		} finally {
			ctx.dispose();
		}
	});
});
