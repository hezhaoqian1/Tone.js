import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { getContext } from "../../core/Global.js";
import { Noise } from "../../source/Noise.js";
import { Waveform } from "./Waveform.js";

describe("Waveform", () => {
	BasicTests(Waveform);

	it("can get and set properties", () => {
		const anl = new Waveform();
		anl.set({
			size: 128,
		});
		const values = anl.get();
		expect(values.size).to.equal(128);
		anl.dispose();
	});

	it("can correctly set the size", () => {
		const anl = new Waveform(512);
		expect(anl.size).to.equal(512);
		anl.size = 1024;
		expect(anl.size).to.equal(1024);
		anl.dispose();
	});

	it("can run waveform analysis", (done) => {
		const noise = new Noise();
		const anl = new Waveform(256);
		noise.connect(anl);
		noise.start();

		setTimeout(() => {
			const analysis = anl.getValue();
			expect(analysis.length).to.equal(256);
			analysis.forEach((value) => {
				expect(value).is.within(-1, 1);
			});
			anl.dispose();
			noise.dispose();
			done();
		}, 300);
	});

	it("disposes internal nodes if constructor setup throws", () => {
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

			expect(() => new Waveform(100)).to.throw();
			expect(createdNodes.length).to.equal(3);
			for (const spy of disconnectSpies) {
				expect(spy.callCount).to.be.greaterThan(0);
			}

			createdNodes.length = 0;
			disconnectSpies.length = 0;
			expect(() => new Waveform({ size: 100 })).to.throw();
			expect(createdNodes.length).to.equal(3);
			for (const spy of disconnectSpies) {
				expect(spy.callCount).to.be.greaterThan(0);
			}
		} finally {
			sinon.restore();
		}
	});
});
