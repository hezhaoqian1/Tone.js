import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { Offline } from "../../../test/helper/Offline.js";
import { ToneAudioBuffer } from "../../core/context/ToneAudioBuffer.js";
import { getContext } from "../../core/Global.js";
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

	context("load race and atomic buffer updates", () => {
		afterEach(() => {
			sinon.restore();
		});

		it("updates the ConvolverNode once per load without double-swapping and invokes constructor onload at most once", async () => {
			const ctx = getContext();
			const firstDecoded = ctx.createBuffer(1, 64, ctx.sampleRate);
			const secondDecoded = ctx.createBuffer(1, 128, ctx.sampleRate);
			const initialDecoded = ctx.createBuffer(1, 96, ctx.sampleRate);
			const subsequentDecoded = ctx.createBuffer(1, 160, ctx.sampleRate);
			const pendingDecoded = ctx.createBuffer(1, 192, ctx.sampleRate);
			const directDecoded = ctx.createBuffer(1, 224, ctx.sampleRate);

			let resolvePending: ((buffer: AudioBuffer) => void) | undefined;
			let loadStub: sinon.SinonStub | undefined;
			let createConvolverSpy: sinon.SinonSpy | undefined;
			let convolver: Convolver | undefined;
			let urlConvolver: Convolver | undefined;
			let pendingBuffer: ToneAudioBuffer | undefined;
			try {
				loadStub = sinon.stub(ToneAudioBuffer, "load");
				loadStub.onCall(0).resolves(firstDecoded);
				loadStub.onCall(1).resolves(secondDecoded);
				loadStub.onCall(2).resolves(initialDecoded);
				loadStub.onCall(3).resolves(subsequentDecoded);
				loadStub.onCall(4).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolvePending = resolve;
						})
				);
				loadStub.onCall(5).resolves(directDecoded);
				createConvolverSpy = sinon.spy(ctx, "createConvolver");

				let omittedUrlOnloadCount = 0;
				convolver = new Convolver({
					onload(): void {
						omittedUrlOnloadCount++;
					},
				});
				const internal = convolver as unknown as {
					_convolver: ConvolverNode;
				};
				const initialNode = internal._convolver;
				expect(createConvolverSpy.callCount).to.equal(1);

				await convolver.load("first.wav");
				expect(createConvolverSpy.callCount).to.equal(1);
				expect(internal._convolver).to.equal(initialNode);
				expect(internal._convolver.buffer).to.equal(firstDecoded);
				expect(convolver.buffer?.get()).to.equal(firstDecoded);
				expect(omittedUrlOnloadCount).to.equal(0);

				await convolver.load("second.wav");
				expect(createConvolverSpy.callCount).to.equal(2);
				expect(internal._convolver).to.not.equal(initialNode);
				expect(internal._convolver.buffer).to.equal(secondDecoded);
				expect(convolver.buffer?.get()).to.equal(secondDecoded);
				expect(omittedUrlOnloadCount).to.equal(0);

				let initialOnloadCount = 0;
				urlConvolver = new Convolver({
					onload(): void {
						initialOnloadCount++;
					},
					url: "initial.wav",
				});
				const urlInternal = urlConvolver as unknown as {
					_convolver: ConvolverNode;
				};
				await ToneAudioBuffer.loaded();
				expect(urlInternal._convolver.buffer).to.equal(initialDecoded);
				expect(urlConvolver.buffer?.get()).to.equal(initialDecoded);
				expect(initialOnloadCount).to.equal(1);

				await urlConvolver.load("subsequent.wav");
				expect(urlInternal._convolver.buffer).to.equal(
					subsequentDecoded
				);
				expect(urlConvolver.buffer?.get()).to.equal(subsequentDecoded);
				expect(initialOnloadCount).to.equal(1);

				pendingBuffer = new ToneAudioBuffer("subsequent-pending.wav");
				expect(pendingBuffer.loaded).to.be.false;
				urlConvolver.buffer = pendingBuffer;
				resolvePending?.(pendingDecoded);
				await ToneAudioBuffer.loaded();
				expect(urlInternal._convolver.buffer).to.equal(pendingDecoded);
				expect(urlConvolver.buffer?.get()).to.equal(pendingDecoded);
				expect(initialOnloadCount).to.equal(1);

				// direct buffer.load() continues syncing _convolver after synchronous set buffer
				urlConvolver.buffer = ir;
				expect(urlInternal._convolver.buffer).to.equal(ir.get());
				expect(urlConvolver.buffer).to.not.be.null;
				await urlConvolver.buffer?.load("direct-buffer-load.wav");
				expect(urlInternal._convolver.buffer).to.equal(directDecoded);
				expect(urlConvolver.buffer?.get()).to.equal(directDecoded);
				expect(initialOnloadCount).to.equal(1);
			} finally {
				pendingBuffer?.dispose();
				urlConvolver?.dispose();
				convolver?.dispose();
				resolvePending?.(pendingDecoded);
				await ToneAudioBuffer.loaded();
				createConvolverSpy?.restore();
				loadStub?.restore();
			}
		});

		it("ignores stale overlapping loads without cancelling newer loads or mutating after sync buffer, null, or dispose", async () => {
			const ctx = getContext();
			const bufInit = ctx.createBuffer(1, 48, ctx.sampleRate);
			const buf1 = ctx.createBuffer(1, 64, ctx.sampleRate);
			const buf2 = ctx.createBuffer(1, 128, ctx.sampleRate);
			const buf3 = ctx.createBuffer(1, 256, ctx.sampleRate);
			const bufBeforeSync = ctx.createBuffer(1, 80, ctx.sampleRate);
			const bufAfterNull = ctx.createBuffer(1, 96, ctx.sampleRate);
			const bufAfterDispose = ctx.createBuffer(1, 160, ctx.sampleRate);

			let resolveInit: ((buffer: AudioBuffer) => void) | undefined;
			let resolve1: ((buffer: AudioBuffer) => void) | undefined;
			let resolve2: ((buffer: AudioBuffer) => void) | undefined;
			let resolve3: ((buffer: AudioBuffer) => void) | undefined;
			let resolveBeforeSync: ((buffer: AudioBuffer) => void) | undefined;
			let resolveAfterNull: ((buffer: AudioBuffer) => void) | undefined;
			let resolveAfterDispose:
				| ((buffer: AudioBuffer) => void)
				| undefined;

			let loadStub: sinon.SinonStub | undefined;
			let createConvolverSpy: sinon.SinonSpy | undefined;
			let convolver: Convolver | undefined;
			let disposedConvolver: Convolver | undefined;
			let fastIr: ToneAudioBuffer | undefined;
			const pendingLoads: Promise<void>[] = [];
			try {
				loadStub = sinon.stub(ToneAudioBuffer, "load");
				loadStub.onCall(0).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolveInit = resolve;
						})
				);
				loadStub.onCall(1).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolve1 = resolve;
						})
				);
				loadStub.onCall(2).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolve2 = resolve;
						})
				);
				loadStub.onCall(3).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolve3 = resolve;
						})
				);
				loadStub.onCall(4).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolveBeforeSync = resolve;
						})
				);
				loadStub.onCall(5).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolveAfterNull = resolve;
						})
				);
				loadStub.onCall(6).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolveAfterDispose = resolve;
						})
				);

				createConvolverSpy = sinon.spy(ctx, "createConvolver");
				fastIr = new ToneAudioBuffer(
					ctx.createBuffer(1, 192, ctx.sampleRate)
				);
				let onloadCount = 0;
				convolver = new Convolver({
					onload(): void {
						onloadCount++;
					},
					url: "superseded-init.wav",
				});
				const internal = convolver as unknown as {
					_convolver: ConvolverNode;
				};

				const p1 = convolver.load("slow.wav");
				const p2 = convolver.load("fast.wav");
				pendingLoads.push(p1, p2);

				// p2 resolves first; superseded constructor onload must not fire
				resolve2?.(buf2);
				await p2;
				const nodeAfterP2 = internal._convolver;
				expect(internal._convolver.buffer).to.equal(buf2);
				expect(convolver.buffer?.get()).to.equal(buf2);
				expect(onloadCount).to.equal(0);

				// p3 starts while stale constructor load and p1 are still in flight
				const p3 = convolver.load("newest.wav");
				pendingLoads.push(p3);
				const callsBeforeStale = createConvolverSpy.callCount;

				// stale constructor load and p1 resolve before p3: must not swap _convolver, fire onload, or cancel p3
				resolveInit?.(bufInit);
				resolve1?.(buf1);
				await p1;
				expect(createConvolverSpy.callCount).to.equal(callsBeforeStale);
				expect(internal._convolver).to.equal(nodeAfterP2);
				expect(internal._convolver.buffer).to.equal(buf2);
				expect(convolver.buffer?.get()).to.equal(buf2);
				expect(onloadCount).to.equal(0);

				// p3 resolves and wins cleanly
				resolve3?.(buf3);
				await p3;
				expect(internal._convolver.buffer).to.equal(buf3);
				expect(convolver.buffer?.get()).to.equal(buf3);
				expect(onloadCount).to.equal(0);

				// stale load superseded by synchronous set buffer must not cut or replace fastIr's ConvolverNode
				const pBeforeSync = convolver.load("slow-before-sync.wav");
				pendingLoads.push(pBeforeSync);
				convolver.buffer = fastIr;
				const nodeAfterSync = internal._convolver;
				const callsAfterSync = createConvolverSpy.callCount;
				expect(nodeAfterSync.buffer).to.equal(fastIr.get());
				expect(convolver.buffer?.get()).to.equal(fastIr.get());
				resolveBeforeSync?.(bufBeforeSync);
				await pBeforeSync;
				expect(createConvolverSpy.callCount).to.equal(callsAfterSync);
				expect(internal._convolver).to.equal(nodeAfterSync);
				expect(internal._convolver.buffer).to.equal(fastIr.get());
				expect(convolver.buffer?.get()).to.equal(fastIr.get());
				expect(onloadCount).to.equal(0);

				// load resolving after buffer = null is ignored
				const pNull = convolver.load("before-null.wav");
				pendingLoads.push(pNull);
				convolver.buffer = null;
				const nodeAfterNull = internal._convolver;
				expect(convolver.buffer).to.be.null;
				expect(internal._convolver.buffer).to.be.null;
				resolveAfterNull?.(bufAfterNull);
				await pNull;
				expect(internal._convolver).to.equal(nodeAfterNull);
				expect(convolver.buffer).to.be.null;
				expect(internal._convolver.buffer).to.be.null;
				expect(onloadCount).to.equal(0);

				// load resolving after dispose() is ignored, and post-dispose load() is a no-op
				let disposedOnloadCount = 0;
				disposedConvolver = new Convolver({
					onload(): void {
						disposedOnloadCount++;
					},
				});
				const disposedInternal = disposedConvolver as unknown as {
					_convolver: ConvolverNode;
				};
				const pDispose = disposedConvolver.load("before-dispose.wav");
				pendingLoads.push(pDispose);
				disposedConvolver.dispose();
				resolveAfterDispose?.(bufAfterDispose);
				await pDispose;
				expect(disposedConvolver.buffer).to.be.null;
				expect(disposedInternal._convolver.buffer).to.be.null;
				expect(disposedOnloadCount).to.equal(0);

				const stubCallsBeforePostDispose = loadStub.callCount;
				await disposedConvolver.load("after-dispose.wav");
				expect(loadStub.callCount).to.equal(stubCallsBeforePostDispose);
				expect(disposedInternal._convolver.buffer).to.be.null;
			} finally {
				convolver?.dispose();
				disposedConvolver?.dispose();
				fastIr?.dispose();
				resolveInit?.(bufInit);
				resolve1?.(buf1);
				resolve2?.(buf2);
				resolve3?.(buf3);
				resolveBeforeSync?.(bufBeforeSync);
				resolveAfterNull?.(bufAfterNull);
				resolveAfterDispose?.(bufAfterDispose);
				await Promise.allSettled(pendingLoads);
				await ToneAudioBuffer.loaded();
				createConvolverSpy?.restore();
				loadStub?.restore();
			}
		});

		it("defers unloaded ToneAudioBuffer updates without tearing down an active IR and populates after buffer = null", async () => {
			const ctx = getContext();
			const decodedWhileActive = ctx.createBuffer(1, 96, ctx.sampleRate);
			const decodedAfterNull = ctx.createBuffer(1, 128, ctx.sampleRate);

			let resolveActive: ((buffer: AudioBuffer) => void) | undefined;
			let resolveAfterNull: ((buffer: AudioBuffer) => void) | undefined;
			let loadStub: sinon.SinonStub | undefined;
			let convolver: Convolver | undefined;
			let pendingActive: ToneAudioBuffer | undefined;
			let pendingAfterNull: ToneAudioBuffer | undefined;
			try {
				loadStub = sinon.stub(ToneAudioBuffer, "load");
				loadStub.onCall(0).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolveActive = resolve;
						})
				);
				loadStub.onCall(1).callsFake(
					() =>
						new Promise<AudioBuffer>((resolve) => {
							resolveAfterNull = resolve;
						})
				);

				let onloadCount = 0;
				convolver = new Convolver({
					normalize: false,
					onload(): void {
						onloadCount++;
					},
					url: ir,
				});
				const internal = convolver as unknown as {
					_convolver: ConvolverNode;
				};
				const initialNode = internal._convolver;
				expect(initialNode.buffer).to.equal(ir.get());
				expect(onloadCount).to.equal(0);

				// assigning an unloaded buffer while an IR is active preserves the current ConvolverNode until loaded
				pendingActive = new ToneAudioBuffer(
					"deferred-while-active.wav"
				);
				expect(pendingActive.loaded).to.be.false;
				convolver.buffer = pendingActive;
				expect(internal._convolver).to.equal(initialNode);
				expect(internal._convolver.buffer).to.equal(ir.get());
				expect(convolver.buffer?.get()).to.equal(ir.get());
				expect(convolver.normalize).to.be.false;

				resolveActive?.(decodedWhileActive);
				await ToneAudioBuffer.loaded();
				expect(internal._convolver).to.not.equal(initialNode);
				expect(internal._convolver.buffer).to.equal(decodedWhileActive);
				expect(convolver.buffer?.get()).to.equal(decodedWhileActive);
				expect(convolver.normalize).to.be.false;
				expect(onloadCount).to.equal(0);

				// assigning an unloaded buffer after buffer = null populates _convolver when loaded
				convolver.buffer = null;
				expect(convolver.buffer).to.be.null;
				expect(internal._convolver.buffer).to.be.null;
				expect(convolver.normalize).to.be.false;

				pendingAfterNull = new ToneAudioBuffer(
					"deferred-after-null.wav"
				);
				expect(pendingAfterNull.loaded).to.be.false;

				convolver.buffer = pendingAfterNull;
				expect(convolver.buffer).to.be.null;
				expect(internal._convolver.buffer).to.be.null;

				resolveAfterNull?.(decodedAfterNull);
				await ToneAudioBuffer.loaded();

				expect(convolver.buffer).to.not.be.null;
				expect(convolver.buffer?.get()).to.equal(decodedAfterNull);
				expect(internal._convolver.buffer).to.equal(decodedAfterNull);
				expect(convolver.normalize).to.be.false;
				expect(onloadCount).to.equal(0);
			} finally {
				pendingActive?.dispose();
				pendingAfterNull?.dispose();
				convolver?.dispose();
				resolveActive?.(decodedWhileActive);
				resolveAfterNull?.(decodedAfterNull);
				await ToneAudioBuffer.loaded();
				loadStub?.restore();
			}
		});

		it("preserves the previous working ConvolverNode and buffer when assigning an invalid buffer throws", async () => {
			const makeImpulse = (amp: number): ToneAudioBuffer => {
				const arr = new Float32Array(256);
				arr[0] = amp;
				return ToneAudioBuffer.fromArray(arr);
			};

			const ctx = getContext();
			let validIr: ToneAudioBuffer | undefined;
			let invalidBuffer: ToneAudioBuffer | undefined;
			let convolver: Convolver | undefined;
			let loadStub: sinon.SinonStub | undefined;

			try {
				validIr = makeImpulse(0.25);
				const invalidAudioBuffer = ctx.createBuffer(
					3,
					128,
					ctx.sampleRate
				);
				invalidBuffer = new ToneAudioBuffer(invalidAudioBuffer);
				convolver = new Convolver({
					normalize: false,
					url: validIr,
				});
				loadStub = sinon
					.stub(ToneAudioBuffer, "load")
					.resolves(invalidAudioBuffer);

				const activeConvolver = convolver;
				const invalid = invalidBuffer;
				const internal = activeConvolver as unknown as {
					_convolver: ConvolverNode;
				};
				const previousNode = internal._convolver;
				expect(previousNode.buffer).to.equal(validIr.get());

				expect(() => {
					activeConvolver.buffer = invalid;
				}).to.throw();

				expect(internal._convolver).to.equal(previousNode);
				expect(internal._convolver.buffer).to.equal(validIr.get());
				expect(activeConvolver.buffer?.get()).to.equal(validIr.get());
				expect(activeConvolver.normalize).to.be.false;

				let loadRejected = false;
				try {
					await activeConvolver.load("invalid-3ch.wav");
				} catch {
					loadRejected = true;
				}
				expect(loadRejected).to.be.true;
				expect(internal._convolver).to.equal(previousNode);
				expect(internal._convolver.buffer).to.equal(validIr.get());
				expect(activeConvolver.buffer?.get()).to.equal(validIr.get());
				expect(activeConvolver.normalize).to.be.false;
			} finally {
				loadStub?.restore();
				convolver?.dispose();
				validIr?.dispose();
				invalidBuffer?.dispose();
			}

			// verify live audio graph still convolves with the previous IR after a failed swap
			const output = await Offline((context) => {
				const offlineValidIr = makeImpulse(0.25);
				const offlineInvalid = new ToneAudioBuffer(
					context.createBuffer(3, 128, context.sampleRate)
				);
				const offlineConvolver = new Convolver({
					normalize: false,
					url: offlineValidIr,
				}).toDestination();
				new Signal(1).connect(offlineConvolver);

				expect(() => {
					offlineConvolver.buffer = offlineInvalid;
				}).to.throw();
				offlineInvalid.dispose();
			}, 0.1);

			expect(output.getValueAtTime(0.05) as number).to.be.closeTo(
				0.25,
				0.01
			);
		});
	});
});
