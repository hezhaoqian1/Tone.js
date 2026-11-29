import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { ToneAudioBuffer } from "../../core/context/ToneAudioBuffer.js";
import { Signal } from "../../signal/Signal.js";
import { Convolver } from "./Convolver.js";

describe("Convolver", () => {
	BasicTests(Convolver);

	const ir = new ToneAudioBuffer();

	const testFile = "./test/audio/sineStereo.wav";

	before(() => {
		return ir.load(testFile);
	});

	context("API", () => {
		it("can pass in options in the constructor", () => {
			const convolver = new Convolver({
				normalize: false,
				url: testFile,
			});
			expect(convolver.normalize).to.be.false;
			convolver.dispose();
		});

		it("can get set normalize", () => {
			const convolver = new Convolver();
			convolver.normalize = false;
			expect(convolver.normalize).to.be.false;
			convolver.dispose();
		});

		it("invokes the onload function when loaded", (done) => {
			const convolver = new Convolver({
				url: testFile,
				onload(): void {
					convolver.dispose();
					done();
				},
			});
		});

		it("load returns a Promise", async () => {
			const convolver = new Convolver();
			await convolver.load(testFile);
			convolver.dispose();
		});

		it("load invokes the second callback", async () => {
			const convolver = new Convolver();
			await convolver.load(testFile);
			convolver.dispose();
		});

		it("can assign the buffer twice", () => {
			const convolver = new Convolver(ir);
			convolver.buffer = ir;
			convolver.dispose();
		});

		it("can be constructed with a buffer", () => {
			const convolver = new Convolver(ir);
			expect((convolver.buffer as ToneAudioBuffer).get()).to.equal(
				ir.get()
			);
			convolver.dispose();
		});

		it("can be constructed with loaded buffer", (done) => {
			const buffer = new ToneAudioBuffer({
				url: testFile,
				onload(): void {
					const convolver = new Convolver(buffer);
					expect(convolver.buffer).is.not.null;
					buffer.dispose();
					convolver.dispose();
					done();
				},
			});
		});

		it("can be constructed with unloaded buffer", (done) => {
			const convolver = new Convolver({
				url: new ToneAudioBuffer({
					url: testFile,
				}),
				onload(): void {
					expect(convolver.buffer).is.not.null;
					convolver.dispose();
					done();
				},
			});
			// is null before then
			expect(convolver.buffer).to.be.null;
		});

		it("preserves normalize=false across constructor loaded buffer and subsequent buffer swaps, and clears buffer when set to null", async () => {
			const makeImpulse = (amp: number): ToneAudioBuffer => {
				const arr = new Float32Array(256);
				arr[0] = amp;
				return ToneAudioBuffer.fromArray(arr);
			};

			const rawOutput = await Offline(() => {
				const ir1 = makeImpulse(0.1);
				const convolver = new Convolver({
					normalize: false,
					url: ir1,
				}).toDestination();
				expect(convolver.normalize).to.be.false;
				new Signal(1).connect(convolver);
			}, 0.1);

			const normalizedOutput = await Offline(() => {
				const ir1 = makeImpulse(0.1);
				const convolver = new Convolver({
					normalize: true,
					url: ir1,
				}).toDestination();
				expect(convolver.normalize).to.be.true;
				new Signal(1).connect(convolver);
			}, 0.1);

			expect(rawOutput.getValueAtTime(0.05) as number).to.be.closeTo(
				0.1,
				0.01
			);
			expect(
				normalizedOutput.getValueAtTime(0.05) as number
			).to.be.lessThan(0.05);

			const ir1 = makeImpulse(0.1);
			const ir2 = makeImpulse(0.25);
			const convolver = new Convolver({
				normalize: false,
				url: ir1,
			});
			expect(convolver.normalize).to.be.false;

			convolver.buffer = ir2;
			expect(convolver.normalize).to.be.false;
			expect(
				(convolver as unknown as { _convolver: ConvolverNode })
					._convolver.buffer
			).to.equal(ir2.get());

			convolver.buffer = null;
			expect(convolver.buffer).to.be.null;
			expect(convolver.normalize).to.be.false;
			expect(
				(convolver as unknown as { _convolver: ConvolverNode })
					._convolver.buffer
			).to.be.null;

			convolver.dispose();
			ir1.dispose();
			ir2.dispose();
		});

		it("does not invoke onload or assign buffer when disposed before url loads", async () => {
			let onloadCalled = false;
			const convolver = new Convolver({
				url: testFile,
				onload(): void {
					onloadCalled = true;
				},
			});
			convolver.dispose();
			await ToneAudioBuffer.loaded();
			expect(onloadCalled).to.be.false;
			expect(
				(convolver as unknown as { _convolver: ConvolverNode })
					._convolver.buffer
			).to.be.null;

			const convolver2 = new Convolver();
			const loadPromise = convolver2.load(testFile);
			convolver2.dispose();
			await loadPromise;
			expect(
				(convolver2 as unknown as { _convolver: ConvolverNode })
					._convolver.buffer
			).to.be.null;
		});
	});
});
