import { expect } from "chai";
import sinon from "sinon";

import { connectFrom } from "../../../test/helper/Connect.js";
import { wait } from "../../../test/helper/Wait.js";
import { Context } from "../../core/context/Context.js";
import { Gain } from "../../core/context/Gain.js";
import { OfflineContext } from "../../core/context/OfflineContext.js";
import { ToneWithContext } from "../../core/context/ToneWithContext.js";
import { Synth } from "../../instrument/Synth.js";
import { Recorder } from "./Recorder.js";

describe("Recorder", () => {
	context("basic", () => {
		it("can be created and disposed", () => {
			const rec = new Recorder();
			rec.dispose();
		});

		it("handles input connections", () => {
			const rec = new Recorder();
			connectFrom().connect(rec);
			rec.dispose();
		});

		it("reports if it is supported or not", () => {
			expect(Recorder.supported).to.be.a("boolean");
		});

		it("can get the mime type", () => {
			const rec = new Recorder();
			expect(rec.mimeType).to.be.a("string");
			rec.dispose();
		});

		it("can set a different context", () => {
			const testContext = new Context();
			const rec = new Recorder({
				context: testContext,
			});
			for (const member in rec) {
				if (rec[member] instanceof ToneWithContext) {
					expect(rec[member].context, `member: ${member}`).to.equal(
						testContext
					);
				}
			}
			testContext.dispose();
			rec.dispose();
			return testContext.close();
		});
	});

	context("start/stop/pause", () => {
		it("can be started", () => {
			const rec = new Recorder();
			rec.start();
			expect(rec.state).to.equal("started");
			rec.dispose();
		});

		it("can be paused after starting", async () => {
			const rec = new Recorder();
			rec.start();
			expect(rec.state).to.equal("started");
			await wait(100);
			rec.pause();
			expect(rec.state).to.equal("paused");
			rec.dispose();
		});

		it("can be resumed after pausing", async () => {
			const rec = new Recorder();
			rec.start();
			expect(rec.state).to.equal("started");
			await wait(100);
			rec.pause();
			expect(rec.state).to.equal("paused");
			await wait(100);
			rec.start();
			expect(rec.state).to.equal("started");
			rec.dispose();
		});

		it("resolves start after resuming a paused recording", async () => {
			const rec = new Recorder();
			const synth = new Synth().connect(rec);
			synth.triggerAttack("C3");
			await rec.start();
			expect(rec.state).to.equal("started");
			await wait(100);
			rec.pause();
			expect(rec.state).to.equal("paused");
			await wait(100);

			const resumed = await Promise.race([
				rec.start().then(() => true),
				wait(1000).then(() => false),
			]);
			expect(rec.state).to.equal("started");
			expect(resumed, "start() should resolve on resume").to.equal(true);
			rec.dispose();
			synth.dispose();
		});

		it("can be stopped after starting", async () => {
			const rec = new Recorder();
			rec.start();
			expect(rec.state).to.equal("started");
			await wait(100);
			rec.stop();
			expect(rec.state).to.equal("stopped");
			rec.dispose();
		});

		it("throws an error if stopped or paused before starting", async () => {
			const rec = new Recorder();
			let didThrow = false;
			try {
				await rec.stop();
			} catch (e) {
				didThrow = true;
			}
			expect(didThrow).to.be.true;
			expect(() => {
				rec.pause();
			}).to.throw(Error);
			rec.dispose();
		});

		it("stop returns a blob", async () => {
			const rec = new Recorder();
			rec.start();
			await wait(100);
			const recording = await rec.stop();
			expect(recording).to.be.instanceOf(Blob);
			rec.dispose();
		});

		it("can record some sound", async () => {
			const rec = new Recorder();
			const synth = new Synth().connect(rec);
			rec.start();
			synth.triggerAttack("C3");
			await wait(200);
			const recording = await rec.stop();
			expect(recording.size).to.be.greaterThan(0);
			rec.dispose();
			synth.dispose();
		});
	});

	context("cleanup and error handling", () => {
		afterEach(() => {
			sinon.restore();
		});

		it("cleans up input, stream, and tracks if constructor fails", async () => {
			// 1. Unsupported MediaRecorder fails before creating Gain
			const supportedStub = sinon
				.stub(Recorder, "supported")
				.get(() => false);
			const createGainSpy = sinon.spy(Context.prototype, "createGain");
			expect(() => new Recorder()).to.throw(
				"Media Recorder API is not available"
			);
			expect(createGainSpy.callCount).to.equal(0);
			supportedStub.restore();
			createGainSpy.restore();

			// 2. OfflineContext failure disposes input Gain
			const gainDisposeSpy = sinon.spy(Gain.prototype, "dispose");
			const offlineCtx = new OfflineContext(2, 1, 44100);
			try {
				expect(() => new Recorder({ context: offlineCtx })).to.throw(
					Error
				);
				expect(gainDisposeSpy.callCount).to.equal(1);
			} finally {
				await offlineCtx.close();
				offlineCtx.dispose();
			}

			// 3. Unsupported mimeType cleans up input, stream disconnect, and stream tracks
			gainDisposeSpy.resetHistory();
			let createdDest: MediaStreamAudioDestinationNode | undefined;
			let destDisconnectSpy: sinon.SinonSpy | undefined;
			const trackStopSpies: sinon.SinonSpy[] = [];
			const origCreateDest =
				Context.prototype.createMediaStreamDestination;
			sinon
				.stub(Context.prototype, "createMediaStreamDestination")
				.callsFake(function (this: Context) {
					const dest = origCreateDest.call(this);
					createdDest = dest;
					destDisconnectSpy = sinon.spy(dest, "disconnect");
					dest.stream.getTracks().forEach((track) => {
						trackStopSpies.push(sinon.spy(track, "stop"));
					});
					return dest;
				});
			expect(
				() =>
					new Recorder({
						mimeType: "audio/invalid-unsupported-mime-type",
					})
			).to.throw(Error);
			expect(gainDisposeSpy.callCount).to.equal(1);
			expect(destDisconnectSpy?.callCount).to.equal(1);
			const tracks = createdDest?.stream.getTracks() ?? [];
			expect(tracks.length).to.be.greaterThan(0);
			tracks.forEach((track, i) => {
				expect(trackStopSpies[i].callCount).to.equal(1);
				expect(track.readyState).to.equal("ended");
			});
		});

		it("stops active/paused recorder, ends stream tracks, resolves pending promises on dispose, and guards disposed state", async () => {
			type RecorderInternals = {
				_recorder: MediaRecorder;
				_stream: MediaStreamAudioDestinationNode;
			};

			// 1. Active recording with unsettled start() -> dispose()
			const rec = new Recorder();
			const internals = rec as unknown as RecorderInternals;
			const tracks = internals._stream.stream.getTracks();
			expect(tracks.length).to.be.greaterThan(0);
			tracks.forEach((t) => expect(t.readyState).to.equal("live"));
			const stopRecorderSpy = sinon.spy(internals._recorder, "stop");
			const removeListenerSpy = sinon.spy(
				internals._recorder,
				"removeEventListener"
			);
			const streamDisconnectSpy = sinon.spy(
				internals._stream,
				"disconnect"
			);
			const trackStopSpies = tracks.map((t) => sinon.spy(t, "stop"));

			const startPromise = rec.start();
			expect(rec.state).to.equal("started");
			rec.dispose();
			expect(rec.disposed).to.equal(true);
			expect(rec.state).to.equal("stopped");
			expect(internals._recorder.state).to.equal("inactive");
			expect(stopRecorderSpy.callCount).to.equal(1);
			expect(streamDisconnectSpy.callCount).to.equal(1);
			tracks.forEach((t, i) => {
				expect(trackStopSpies[i].callCount).to.equal(1);
				expect(t.readyState).to.equal("ended");
			});
			expect(
				removeListenerSpy
					.getCalls()
					.map((c) => c.args[0])
					.filter((e) => e === "start" || e === "error")
			).to.include.members(["start", "error"]);
			await startPromise;

			// Double dispose is idempotent
			rec.dispose();
			expect(stopRecorderSpy.callCount).to.equal(1);
			expect(streamDisconnectSpy.callCount).to.equal(1);
			trackStopSpies.forEach((s) => expect(s.callCount).to.equal(1));

			// Post-dispose calls reject / throw
			let startRejected = false;
			try {
				await rec.start();
			} catch {
				startRejected = true;
			}
			expect(startRejected).to.equal(true);
			let stopRejected = false;
			try {
				await rec.stop();
			} catch {
				stopRejected = true;
			}
			expect(stopRejected).to.equal(true);
			expect(() => rec.pause()).to.throw(Error);

			// 2. Paused recording -> dispose() stops underlying MediaRecorder
			const pausedRec = new Recorder();
			const pausedInternals = pausedRec as unknown as RecorderInternals;
			const pausedStartPromise = pausedRec.start();
			pausedRec.pause();
			expect(pausedRec.state).to.equal("paused");
			const pausedStopSpy = sinon.spy(pausedInternals._recorder, "stop");
			pausedRec.dispose();
			expect(pausedStopSpy.callCount).to.equal(1);
			expect(pausedInternals._recorder.state).to.equal("inactive");
			expect(pausedRec.state).to.equal("stopped");
			await pausedStartPromise;

			// 3. Pending stop() -> dispose() removes listeners and resolves cleanly to Blob
			const stoppingRec = new Recorder();
			const stoppingInternals =
				stoppingRec as unknown as RecorderInternals;
			const stoppingStartPromise = stoppingRec.start();
			const stoppingRemoveSpy = sinon.spy(
				stoppingInternals._recorder,
				"removeEventListener"
			);
			const stopPromise = stoppingRec.stop();
			stoppingRec.dispose();
			expect(
				stoppingRemoveSpy
					.getCalls()
					.map((c) => c.args[0])
					.filter(
						(e) =>
							e === "dataavailable" ||
							e === "stop" ||
							e === "error"
					)
			).to.include.members(["dataavailable", "stop", "error"]);
			await stoppingStartPromise;
			const disposedBlob = await stopPromise;
			expect(disposedBlob).to.be.instanceOf(Blob);
		});

		it("cleans up listeners and rejects start() on synchronous throw or error event", async () => {
			type RecorderInternals = { _recorder: MediaRecorder };
			const rec = new Recorder();
			const internals = rec as unknown as RecorderInternals;
			try {
				const syncErr = new Error("start failed");
				const startStub = sinon
					.stub(internals._recorder, "start")
					.throws(syncErr);
				const removeSpy = sinon.spy(
					internals._recorder,
					"removeEventListener"
				);
				let caught: unknown;
				try {
					await rec.start();
				} catch (err) {
					caught = err;
				}
				expect(caught).to.equal(syncErr);
				expect(
					removeSpy
						.getCalls()
						.map((c) => c.args[0])
						.filter((e) => e === "start" || e === "error")
				).to.include.members(["start", "error"]);
				startStub.restore();

				// Async error event during start()
				removeSpy.resetHistory();
				const noopStartStub = sinon
					.stub(internals._recorder, "start")
					.returns();
				const mediaErr = new DOMException("encoder error");
				const p = rec.start();
				internals._recorder.dispatchEvent(
					new ErrorEvent("error", { error: mediaErr })
				);
				let asyncCaught: unknown;
				try {
					await p;
				} catch (err) {
					asyncCaught = err;
				}
				expect(asyncCaught).to.equal(mediaErr);
				expect(
					removeSpy
						.getCalls()
						.map((c) => c.args[0])
						.filter((e) => e === "start" || e === "error")
				).to.include.members(["start", "error"]);
				noopStartStub.restore();

				// Sync throw during resume()
				const pendingStart = rec.start();
				rec.pause();
				removeSpy.resetHistory();
				const resumeErr = new Error("resume failed");
				const resumeStub = sinon
					.stub(internals._recorder, "resume")
					.throws(resumeErr);
				let resumeCaught: unknown;
				try {
					await rec.start();
				} catch (err) {
					resumeCaught = err;
				}
				expect(resumeCaught).to.equal(resumeErr);
				expect(
					removeSpy
						.getCalls()
						.map((c) => c.args[0])
						.filter((e) => e === "resume" || e === "error")
				).to.include.members(["resume", "error"]);
				resumeStub.restore();
				rec.dispose();
				await pendingStart;
			} finally {
				sinon.restore();
				rec.dispose();
			}
		});

		it("accumulates all chunks until stop, handles empty stop, and cleans up on stop errors", async () => {
			type RecorderInternals = { _recorder: MediaRecorder };
			const rec = new Recorder();
			const internals = rec as unknown as RecorderInternals;
			try {
				rec.start();
				const removeSpy = sinon.spy(
					internals._recorder,
					"removeEventListener"
				);

				// 1. Sync throw in _recorder.stop() cleans up listeners immediately
				const stopErr = new Error("stop failed");
				const stopThrowStub = sinon
					.stub(internals._recorder, "stop")
					.throws(stopErr);
				let syncCaught: unknown;
				try {
					await rec.stop();
				} catch (err) {
					syncCaught = err;
				}
				expect(syncCaught).to.equal(stopErr);
				expect(
					removeSpy
						.getCalls()
						.map((c) => c.args[0])
						.filter(
							(e) =>
								e === "dataavailable" ||
								e === "stop" ||
								e === "error"
						)
				).to.include.members(["dataavailable", "stop", "error"]);
				stopThrowStub.restore();

				// 2. Multiple dataavailable chunks followed by stop
				removeSpy.resetHistory();
				const stopNoopStub = sinon
					.stub(internals._recorder, "stop")
					.returns();
				const multiPromise = rec.stop();
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", {
						data: new Blob(["hello "], { type: "audio/webm" }),
					})
				);
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", {
						data: new Blob(["world"], { type: "audio/webm" }),
					})
				);
				internals._recorder.dispatchEvent(new Event("stop"));
				const merged = await multiPromise;
				expect(await merged.text()).to.equal("hello world");

				// 3. Single chunk returns exact Blob instance
				const onlyChunk = new Blob(["solo"], { type: "audio/webm" });
				const singlePromise = rec.stop();
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", { data: onlyChunk })
				);
				internals._recorder.dispatchEvent(new Event("stop"));
				expect(await singlePromise).to.equal(onlyChunk);

				// 4. Zero chunks before stop resolves empty Blob
				const emptyPromise = rec.stop();
				internals._recorder.dispatchEvent(new Event("stop"));
				const emptyBlob = await emptyPromise;
				expect(emptyBlob).to.be.instanceOf(Blob);
				expect(emptyBlob.size).to.equal(0);

				// 5. Async error during stop rejects and removes listeners
				removeSpy.resetHistory();
				const mediaErr = new DOMException("stop error");
				const errPromise = rec.stop();
				internals._recorder.dispatchEvent(
					new ErrorEvent("error", { error: mediaErr })
				);
				let errCaught: unknown;
				try {
					await errPromise;
				} catch (err) {
					errCaught = err;
				}
				expect(errCaught).to.equal(mediaErr);
				expect(
					removeSpy
						.getCalls()
						.map((c) => c.args[0])
						.filter(
							(e) =>
								e === "dataavailable" ||
								e === "stop" ||
								e === "error"
						)
				).to.include.members(["dataavailable", "stop", "error"]);
				stopNoopStub.restore();
			} finally {
				sinon.restore();
				rec.dispose();
			}
		});

		const stubAsyncRecorder = (recorder: MediaRecorder) => {
			let state: RecordingState = "inactive";
			sinon.stub(recorder, "state").get(() => state);
			sinon.stub(recorder, "start").callsFake(() => {
				state = "recording";
			});
			sinon.stub(recorder, "pause").callsFake(() => {
				state = "paused";
			});
			sinon.stub(recorder, "resume").callsFake(() => {
				state = "recording";
			});
			const stopStub = sinon.stub(recorder, "stop").callsFake(() => {
				state = "inactive";
			});
			const addSpy = sinon.spy(recorder, "addEventListener");
			const removeSpy = sinon.spy(recorder, "removeEventListener");
			return { stopStub, addSpy, removeSpy };
		};

		const assertNoListenerLeak = (
			addSpy: sinon.SinonSpy,
			removeSpy: sinon.SinonSpy
		): void => {
			const added = new Map<string, unknown[]>();
			addSpy.getCalls().forEach((call) => {
				const key = `${String(call.args[0])}:${Boolean(call.args[2])}`;
				const list = added.get(key) ?? [];
				list.push(call.args[1]);
				added.set(key, list);
			});
			removeSpy.getCalls().forEach((call) => {
				const key = `${String(call.args[0])}:${Boolean(call.args[2])}`;
				const list = added.get(key);
				expect(list, `unexpected removeEventListener(${key})`).to.not.be
					.undefined;
				if (list) {
					const idx = list.indexOf(call.args[1]);
					expect(
						idx,
						`unmatched removeEventListener(${key})`
					).to.not.equal(-1);
					list.splice(idx, 1);
				}
			});
			added.forEach((list, key) => {
				expect(list.length, `leaked listener(s) for ${key}`).to.equal(
					0
				);
			});
		};

		it("isolates rapid stop-start-stop takes in FIFO order without listener leaks", async () => {
			type RecorderInternals = { _recorder: MediaRecorder };
			const rec = new Recorder();
			const internals = rec as unknown as RecorderInternals;
			try {
				const { addSpy, removeSpy } = stubAsyncRecorder(
					internals._recorder
				);

				const s1 = rec.start();
				let t1Settled = false;
				const t1 = rec.stop().then((blob) => {
					t1Settled = true;
					return blob;
				});
				const s2 = rec.start();
				let t2Settled = false;
				const t2 = rec.stop().then((blob) => {
					t2Settled = true;
					return blob;
				});

				await s1;
				await s2;
				await Promise.resolve();
				expect(
					t1Settled,
					"take 1 must not resolve prematurely on take 2 stop()"
				).to.equal(false);
				expect(t2Settled).to.equal(false);

				const take1Blob = new Blob(["take-1-audio"], {
					type: "audio/webm",
				});
				const take2Blob = new Blob(["take-2-audio"], {
					type: "audio/webm",
				});

				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", { data: take1Blob })
				);
				await Promise.resolve();
				expect(t1Settled).to.equal(false);

				internals._recorder.dispatchEvent(new Event("stop"));
				const resolved1 = await t1;
				expect(resolved1).to.equal(take1Blob);
				expect(await resolved1.text()).to.equal("take-1-audio");
				expect(t2Settled).to.equal(false);

				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", { data: take2Blob })
				);
				internals._recorder.dispatchEvent(new Event("stop"));
				const resolved2 = await t2;
				expect(resolved2).to.equal(take2Blob);
				expect(await resolved2.text()).to.equal("take-2-audio");

				expect(
					addSpy
						.getCalls()
						.filter((call) => call.args[0] === "dataavailable")
						.length
				).to.equal(1);
				assertNoListenerLeak(addSpy, removeSpy);
			} finally {
				sinon.restore();
				rec.dispose();
			}
		});

		it("preserves FIFO isolation across 3 rapid multi-chunk sequential takes", async () => {
			type RecorderInternals = { _recorder: MediaRecorder };
			const rec = new Recorder();
			const internals = rec as unknown as RecorderInternals;
			try {
				const { addSpy, removeSpy } = stubAsyncRecorder(
					internals._recorder
				);

				const s1 = rec.start();
				const t1 = rec.stop();
				const s2 = rec.start();
				rec.pause();
				const s2Resume = rec.start();
				const t2 = rec.stop();
				const s3 = rec.start();
				const t3 = rec.stop();

				await Promise.all([s1, s2, s2Resume, s3]);

				// Flush take 1 (2 chunks)
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", {
						data: new Blob(["take1-"], { type: "audio/webm" }),
					})
				);
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", {
						data: new Blob(["part2"], { type: "audio/webm" }),
					})
				);
				internals._recorder.dispatchEvent(new Event("stop"));

				// Flush take 2 (3 chunks)
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", {
						data: new Blob(["take2-"], { type: "audio/webm" }),
					})
				);
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", {
						data: new Blob(["mid-"], { type: "audio/webm" }),
					})
				);
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", {
						data: new Blob(["end"], { type: "audio/webm" }),
					})
				);
				internals._recorder.dispatchEvent(new Event("stop"));

				// Flush take 3 (single chunk)
				const take3Only = new Blob(["take3-single"], {
					type: "audio/webm",
				});
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", { data: take3Only })
				);
				internals._recorder.dispatchEvent(new Event("stop"));

				const [blob1, blob2, blob3] = await Promise.all([t1, t2, t3]);
				expect(await blob1.text()).to.equal("take1-part2");
				expect(await blob2.text()).to.equal("take2-mid-end");
				expect(blob3).to.equal(take3Only);
				expect(await blob3.text()).to.equal("take3-single");

				assertNoListenerLeak(addSpy, removeSpy);
			} finally {
				sinon.restore();
				rec.dispose();
			}
		});

		it("resolves all pending FIFO stop entries and detaches listeners on dispose", async () => {
			type RecorderInternals = { _recorder: MediaRecorder };
			const rec = new Recorder();
			const internals = rec as unknown as RecorderInternals;
			try {
				const { addSpy, removeSpy } = stubAsyncRecorder(
					internals._recorder
				);

				const s1 = rec.start();
				const t1 = rec.stop();
				const partialChunk = new Blob(["partial-1"], {
					type: "audio/webm",
				});
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", { data: partialChunk })
				);

				const s2 = rec.start();
				const t2 = rec.stop();

				rec.dispose();
				rec.dispose();

				await Promise.all([s1, s2]);
				const [blob1, blob2] = await Promise.all([t1, t2]);
				expect(blob1).to.equal(partialChunk);
				expect(await blob1.text()).to.equal("partial-1");
				expect(blob2).to.be.instanceOf(Blob);
				expect(blob2.size).to.equal(0);

				expect(
					removeSpy
						.getCalls()
						.map((c) => c.args[0])
						.filter(
							(e) =>
								e === "dataavailable" ||
								e === "stop" ||
								e === "error"
						)
				).to.include.members(["dataavailable", "stop", "error"]);
				assertNoListenerLeak(addSpy, removeSpy);

				// Late events after dispose are ignored safely
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", {
						data: new Blob(["late"], { type: "audio/webm" }),
					})
				);
				internals._recorder.dispatchEvent(new Event("stop"));
			} finally {
				sinon.restore();
				rec.dispose();
			}
		});

		it("preserves queued stop entries when a later stop throws or head stop errors", async () => {
			type RecorderInternals = { _recorder: MediaRecorder };
			const rec = new Recorder();
			const internals = rec as unknown as RecorderInternals;
			try {
				const { stopStub, addSpy, removeSpy } = stubAsyncRecorder(
					internals._recorder
				);

				// 1. Sync throw on second stop() leaves first pending stop intact
				const s1 = rec.start();
				const t1 = rec.stop();
				const s2 = rec.start();
				const syncErr = new Error("second stop failed");
				stopStub.onSecondCall().throws(syncErr);
				let syncCaught: unknown;
				try {
					await rec.stop();
				} catch (err) {
					syncCaught = err;
				}
				expect(syncCaught).to.equal(syncErr);
				await Promise.all([s1, s2]);

				const take1Blob = new Blob(["first-survived"], {
					type: "audio/webm",
				});
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", { data: take1Blob })
				);
				internals._recorder.dispatchEvent(new Event("stop"));
				expect(await t1).to.equal(take1Blob);
				assertNoListenerLeak(addSpy, removeSpy);

				// 2. Async error rejects only the head pending stop; next stop resolves
				sinon.restore();
				const { addSpy: addSpy2, removeSpy: removeSpy2 } =
					stubAsyncRecorder(internals._recorder);

				const s3 = rec.start();
				const errStop = rec.stop();
				const s4 = rec.start();
				const okStop = rec.stop();
				await Promise.all([s3, s4]);

				const mediaErr = new DOMException("head stop failed");
				internals._recorder.dispatchEvent(
					new ErrorEvent("error", { error: mediaErr })
				);
				let headCaught: unknown;
				try {
					await errStop;
				} catch (err) {
					headCaught = err;
				}
				expect(headCaught).to.equal(mediaErr);

				const take3Blob = new Blob(["tail-survived"], {
					type: "audio/webm",
				});
				internals._recorder.dispatchEvent(
					new BlobEvent("dataavailable", { data: take3Blob })
				);
				internals._recorder.dispatchEvent(new Event("stop"));
				expect(await okStop).to.equal(take3Blob);
				assertNoListenerLeak(addSpy2, removeSpy2);
			} finally {
				sinon.restore();
				rec.dispose();
			}
		});
	});
});
