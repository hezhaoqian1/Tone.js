import { expect } from "chai";
import sinon from "sinon";
import { Note } from "tonal";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { EffectTests } from "../../test/helper/EffectTests.js";
import { Offline } from "../../test/helper/Offline.js";
import { Noise, Oscillator } from "../source/index.js";
import { LFO } from "../source/oscillator/LFO.js";
import { AutoFilter } from "./AutoFilter.js";

describe("AutoFilter", () => {
	BasicTests(AutoFilter);
	EffectTests(AutoFilter);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const autoFilter = new AutoFilter({
					baseFrequency: 200,
					octaves: 4,
					frequency: 4,
					type: "sine",
				}).toDestination();
				new Noise().connect(autoFilter).start();
				autoFilter.start(0.2);
			},
			"autoFilter.wav",
			0.1
		);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const autoFilter = new AutoFilter({
				baseFrequency: 2000,
				octaves: 2,
				type: "sawtooth",
			});
			expect(autoFilter.baseFrequency).to.be.closeTo(2000, 0.1);
			expect(autoFilter.octaves).to.equal(2);
			expect(autoFilter.type).to.equal("sawtooth");
			autoFilter.dispose();
		});

		it("can be started and stopped", () => {
			const autoFilter = new AutoFilter();
			autoFilter.start().stop("+0.2");
			autoFilter.dispose();
		});

		it("can get/set the options", () => {
			const autoFilter = new AutoFilter();
			autoFilter.set({
				baseFrequency: 1200,
				frequency: 2.4,
				type: "triangle",
			});
			expect(autoFilter.get().baseFrequency).to.be.closeTo(1200, 0.01);
			expect(autoFilter.get().frequency).to.be.closeTo(2.4, 0.01);
			expect(autoFilter.get().type).to.equal("triangle");
			autoFilter.dispose();
		});

		it("can set the frequency and depth", () => {
			const autoFilter = new AutoFilter();
			autoFilter.depth.value = 0.4;
			autoFilter.frequency.value = 0.4;
			expect(autoFilter.depth.value).to.be.closeTo(0.4, 0.01);
			expect(autoFilter.frequency.value).to.be.closeTo(0.4, 0.01);
			autoFilter.dispose();
		});

		it("can set the filter options", () => {
			const autoFilter = new AutoFilter();
			autoFilter.filter.Q.value = 2;
			expect(autoFilter.filter.Q.value).to.be.closeTo(2, 0.01);
			autoFilter.dispose();
		});

		it("accepts baseFrequency and octaves as frequency values", () => {
			const autoFilter = new AutoFilter("2n", "C2", 4);
			expect(autoFilter.baseFrequency).to.be.closeTo(
				Note.freq("C2") as number,
				0.01
			);
			expect(autoFilter.octaves).to.equal(4);
			autoFilter.dispose();
		});

		it("can sync the frequency to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const autoFilter = new AutoFilter(2);
				autoFilter.sync();
				autoFilter.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
				// transport.start(0)
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(4, 0.1);
		});

		it("can unsync the frequency to the transport", async () => {
			const buffer = await Offline(({ transport }) => {
				const autoFilter = new AutoFilter(2);
				autoFilter.sync();
				autoFilter.frequency.toDestination();
				transport.bpm.setValueAtTime(transport.bpm.value * 2, 0.05);
				autoFilter.unsync();
			}, 0.1);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(2, 0.1);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(2, 0.1);
		});

		it("initializes LFO cutoff range and type immediately without a lookAhead choke or pop", async () => {
			const buffer = await Offline((context) => {
				context.lookAhead = 0.1;
				context.now = () => context.currentTime + context.lookAhead;
				const autoFilter = new AutoFilter({
					baseFrequency: 200,
					octaves: 4,
					filter: {
						Q: 6,
						rolloff: -12,
						type: "lowpass",
					},
				}).toDestination();
				new Oscillator(222.5, "sine").connect(autoFilter).start(0);
			}, 0.15);

			let sumSq = 0;
			let count = 0;
			buffer.forEachBetween(
				(sample) => {
					sumSq += sample * sample;
					count++;
				},
				0.02,
				0.08
			);
			const rms = Math.sqrt(sumSq / count);
			expect(rms).to.be.greaterThan(0.5);

			const samples = buffer.toArray()[0];
			const startIdx = Math.floor(0.095 * buffer.sampleRate);
			const endIdx = Math.floor(0.105 * buffer.sampleRate);
			let maxStep = 0;
			let maxAbs = 0;
			for (let i = startIdx; i < endIdx; i++) {
				maxStep = Math.max(
					maxStep,
					Math.abs(samples[i] - samples[i - 1])
				);
				maxAbs = Math.max(maxAbs, Math.abs(samples[i]));
			}
			expect(maxStep).to.be.lessThan(0.06);
			expect(maxAbs).to.be.lessThan(1.15);

			let autoFilter: AutoFilter | undefined;
			try {
				const minSpy = sinon.spy(LFO.prototype, "min", ["set"]);
				const maxSpy = sinon.spy(LFO.prototype, "max", ["set"]);
				const typeSpy = sinon.spy(LFO.prototype, "type", ["set"]);
				autoFilter = new AutoFilter({
					baseFrequency: 200,
					octaves: 4,
					type: "square",
				});
				expect(minSpy.set.callCount).to.equal(0);
				expect(maxSpy.set.callCount).to.equal(0);
				expect(typeSpy.set.callCount).to.equal(0);
				expect(autoFilter.baseFrequency).to.be.closeTo(200, 0.01);
				expect(autoFilter.octaves).to.equal(4);
				expect(autoFilter.type).to.equal("square");
			} finally {
				sinon.restore();
				autoFilter?.dispose();
			}
		});
	});
});
