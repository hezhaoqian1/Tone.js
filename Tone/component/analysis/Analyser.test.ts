import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { getContext } from "../../core/Global.js";
import { Noise } from "../../source/Noise.js";
import { Analyser, AnalyserType } from "./Analyser.js";

describe("Analyser", () => {
	BasicTests(Analyser);

	it("can get and set properties", () => {
		const anl = new Analyser();
		anl.set({
			size: 32,
			smoothing: 0.2,
		});
		const values = anl.get();
		expect(values.size).to.equal(32);
		expect(values.smoothing).to.equal(0.2);
		anl.dispose();
	});

	it("can correctly set the size", () => {
		const anl = new Analyser("fft", 512);
		expect(anl.size).to.equal(512);
		anl.size = 1024;
		expect(anl.size).to.equal(1024);
		anl.dispose();
	});

	it("can run fft analysis", () => {
		const anl = new Analyser("fft", 512);
		const analysis = anl.getValue();
		expect(analysis.length).to.equal(512);
		analysis.forEach((val) => {
			expect(val).is.lessThan(0);
		});
		anl.dispose();
	});

	it("can run waveform analysis", (done) => {
		const noise = new Noise();
		const anl = new Analyser("waveform", 256);
		noise.connect(anl);
		noise.start();

		setTimeout(() => {
			const analysis = anl.getValue();
			expect(analysis.length).to.equal(256);
			analysis.forEach((val) => {
				expect(val).is.within(-1, 1);
			});
			anl.dispose();
			noise.dispose();
			done();
		}, 300);
	});

	it("throws an error if an invalid type is set", () => {
		const anl = new Analyser("fft", 512);
		expect(() => {
			// @ts-ignore
			anl.type = "invalid";
		}).to.throw(Error);
		anl.dispose();
	});

	it("can do multichannel analysis", () => {
		const anl = new Analyser({
			type: "waveform",
			channels: 2,
			size: 512,
		});
		expect(anl.getValue().length).to.equal(2);
		expect(anl.getValue()[0].length).to.equal(512);
		anl.dispose();
	});

	it("throws RangeError before allocating audio nodes when channels is below 1", () => {
		const ctx = getContext();
		try {
			const createGainSpy = sinon.spy(ctx, "createGain");
			const createSplitterSpy = sinon.spy(ctx, "createChannelSplitter");
			const createAnalyserSpy = sinon.spy(ctx, "createAnalyser");

			expect(() => new Analyser({ channels: 0 })).to.throw(RangeError);
			expect(() => new Analyser({ channels: -1 })).to.throw(RangeError);
			expect(() => new Analyser({ channels: NaN })).to.throw(RangeError);

			expect(createGainSpy.callCount).to.equal(0);
			expect(createSplitterSpy.callCount).to.equal(0);
			expect(createAnalyserSpy.callCount).to.equal(0);
		} finally {
			sinon.restore();
		}
	});

	it("disposes internal nodes if constructor setup throws on invalid options", () => {
		const ctx = getContext();
		const createdNodes: AudioNode[] = [];
		const disconnectSpies: sinon.SinonSpy[] = [];
		const origCreateAnalyser = ctx.createAnalyser.bind(ctx);
		const origCreateSplitter = ctx.createChannelSplitter.bind(ctx);
		const origCreateGain = ctx.createGain.bind(ctx);
		try {
			sinon.stub(ctx, "createAnalyser").callsFake(() => {
				const node = origCreateAnalyser();
				createdNodes.push(node);
				disconnectSpies.push(sinon.spy(node, "disconnect"));
				return node;
			});
			sinon.stub(ctx, "createChannelSplitter").callsFake((channels) => {
				const node = origCreateSplitter(channels);
				createdNodes.push(node);
				disconnectSpies.push(sinon.spy(node, "disconnect"));
				return node;
			});
			sinon.stub(ctx, "createGain").callsFake(() => {
				const node = origCreateGain();
				createdNodes.push(node);
				disconnectSpies.push(sinon.spy(node, "disconnect"));
				return node;
			});

			expect(() => new Analyser({ size: 100 })).to.throw();
			expect(createdNodes.length).to.equal(3);
			for (const spy of disconnectSpies) {
				expect(spy.callCount).to.be.greaterThan(0);
			}

			createdNodes.length = 0;
			disconnectSpies.length = 0;
			expect(
				() => new Analyser({ type: "invalid" as AnalyserType })
			).to.throw(Error);
			expect(createdNodes.length).to.equal(3);
			for (const spy of disconnectSpies) {
				expect(spy.callCount).to.be.greaterThan(0);
			}

			createdNodes.length = 0;
			disconnectSpies.length = 0;
			expect(
				() => new Analyser({ channels: 2, smoothing: 2 })
			).to.throw();
			expect(createdNodes.length).to.equal(4);
			for (const spy of disconnectSpies) {
				expect(spy.callCount).to.be.greaterThan(0);
			}
		} finally {
			sinon.restore();
		}
	});

	it("disposes partially allocated nodes if splitter or analyser creation throws", () => {
		const ctx = getContext();
		const origCreateGain = ctx.createGain.bind(ctx);
		const origCreateSplitter = ctx.createChannelSplitter.bind(ctx);
		const origCreateAnalyser = ctx.createAnalyser.bind(ctx);
		try {
			const createdNodes: AudioNode[] = [];
			const disconnectSpies: sinon.SinonSpy[] = [];
			sinon.stub(ctx, "createGain").callsFake(() => {
				const node = origCreateGain();
				createdNodes.push(node);
				disconnectSpies.push(sinon.spy(node, "disconnect"));
				return node;
			});
			sinon.stub(ctx, "createChannelSplitter").callsFake(() => {
				throw new Error("splitter failed");
			});

			expect(() => new Analyser()).to.throw("splitter failed");
			expect(createdNodes.length).to.equal(1);
			expect(disconnectSpies[0].callCount).to.be.greaterThan(0);
		} finally {
			sinon.restore();
		}

		try {
			const createdNodes: AudioNode[] = [];
			const disconnectSpies: sinon.SinonSpy[] = [];
			let analyserCalls = 0;
			sinon.stub(ctx, "createGain").callsFake(() => {
				const node = origCreateGain();
				createdNodes.push(node);
				disconnectSpies.push(sinon.spy(node, "disconnect"));
				return node;
			});
			sinon.stub(ctx, "createChannelSplitter").callsFake((channels) => {
				const node = origCreateSplitter(channels);
				createdNodes.push(node);
				disconnectSpies.push(sinon.spy(node, "disconnect"));
				return node;
			});
			sinon.stub(ctx, "createAnalyser").callsFake(() => {
				analyserCalls++;
				if (analyserCalls === 2) {
					throw new Error("analyser failed");
				}
				const node = origCreateAnalyser();
				createdNodes.push(node);
				disconnectSpies.push(sinon.spy(node, "disconnect"));
				return node;
			});

			expect(() => new Analyser({ channels: 2 })).to.throw(
				"analyser failed"
			);
			expect(createdNodes.length).to.equal(3);
			for (const spy of disconnectSpies) {
				expect(spy.callCount).to.be.greaterThan(0);
			}
		} finally {
			sinon.restore();
		}
	});
});
