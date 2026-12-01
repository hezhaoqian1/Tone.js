import { expect, use } from "chai";
import sinon from "sinon";
import sinonChai from "sinon-chai";
use(sinonChai);

import { BasicTests } from "../../test/helper/Basic.js";
import { Context } from "../core/context/Context.js";
import { OfflineContext } from "../core/context/OfflineContext.js";
import { UserMedia } from "./UserMedia.js";

describe("UserMedia", () => {
	// run the common tests
	BasicTests(UserMedia);

	context("Source Tests", () => {
		it("can be constructed with the input number", () => {
			const extIn = new UserMedia();
			extIn.dispose();
		});

		it("can be constructed with an options object", () => {
			const extIn = new UserMedia({
				volume: -10,
				mute: false,
			});
			expect(extIn.volume.value).to.be.closeTo(-10, 0.1);
			expect(extIn.mute).to.be.false;
			extIn.dispose();
		});

		it("properties return undefined before open", () => {
			const extIn = new UserMedia();
			expect(extIn.deviceId).to.be.undefined;
			expect(extIn.groupId).to.be.undefined;
			expect(extIn.label).to.be.undefined;
			extIn.dispose();
		});

		it("indicates if the browser has UserMedia support", () => {
			expect(UserMedia.supported).to.be.a("boolean");
		});
	});

	context("Opening and closing", () => {
		beforeEach(() => {
			const mockTrack = { stop: sinon.stub() };
			const mockStream = {
				active: true,
				getAudioTracks: () => [mockTrack],
			} as unknown as MediaStream;
			const mockMediaStreamSource = {
				connect: sinon.stub(),
				disconnect: sinon.stub(),
				numberOfOutputs: 1,
			} as unknown as MediaStreamAudioSourceNode;
			sinon.stub(UserMedia, "enumerateDevices").resolves([
				{
					deviceId: "default",
					groupId: "default",
					label: "Default Device",
				},
				{
					deviceId: "other",
					groupId: "default",
					label: "Other Device",
				},
			] as MediaDeviceInfo[]);
			sinon
				.stub(navigator.mediaDevices, "getUserMedia")
				.resolves(mockStream);
			sinon
				.stub(Context.prototype, "createMediaStreamSource")
				.returns(mockMediaStreamSource);
		});

		afterEach(() => {
			sinon.restore();
		});

		it("open returns a promise", async () => {
			const extIn = new UserMedia();
			const promise = extIn.open();
			expect(promise).to.be.instanceOf(Promise);
			await promise;
			extIn.dispose();
		});

		it("can open an input", async () => {
			const extIn = new UserMedia();
			await extIn.open();
			extIn.dispose();
		});

		it("can open an input by name", async () => {
			const extIn = new UserMedia();
			const devices = await UserMedia.enumerateDevices();
			const name = devices[0].deviceId;

			await extIn.open(name);

			expect(extIn.deviceId).to.equal(name);
			expect(navigator.mediaDevices.getUserMedia).to.have.been.calledWith(
				sinon.match.hasNested("audio.deviceId", name)
			);
			extIn.dispose();
		});

		it("can open an input by index", async () => {
			const extIn = new UserMedia();

			await extIn.open(0);

			expect(navigator.mediaDevices.getUserMedia).to.have.been.calledWith(
				sinon.match.hasNested("audio.deviceId", "default")
			);
			extIn.dispose();
		});

		it("can pass in additional constraints", async () => {
			const extIn = new UserMedia();
			await extIn.open({
				preferCurrentTab: true,
			});
			expect(navigator.mediaDevices.getUserMedia).to.have.been.calledWith(
				sinon.match.hasNested("preferCurrentTab", true)
			);
			extIn.dispose();
		});

		it("throws an error if it cant find the device name", async () => {
			const extIn = new UserMedia();
			try {
				await extIn.open("doesn't exist");
				throw new Error("shouldn't reach here");
			} catch {
				extIn.dispose();
			}
		});

		it("is 'started' after media is open and 'stopped' otherwise", async () => {
			const extIn = new UserMedia();
			expect(extIn.state).to.equal("stopped");

			await extIn.open();

			expect(extIn.state).to.equal("started");
			extIn.dispose();
		});

		it("has a label, group and device id when open", async () => {
			const extIn = new UserMedia();
			expect(extIn.deviceId).to.be.undefined;
			expect(extIn.groupId).to.be.undefined;
			expect(extIn.label).to.be.undefined;

			await extIn.open();

			expect(extIn.deviceId).to.be.a("string");
			expect(extIn.groupId).to.be.a("string");
			expect(extIn.label).to.be.a("string");
			extIn.dispose();
		});

		it("can reopen an input", async () => {
			const extIn = new UserMedia();
			await extIn.open();
			extIn.close();
			await extIn.open();
			extIn.dispose();
		});

		it("can close an input", async () => {
			const extIn = new UserMedia();
			await extIn.open();
			extIn.close();
			extIn.dispose();
		});

		it("can enumerate devices", async () => {
			const devices = await UserMedia.enumerateDevices();
			expect(devices).to.be.instanceOf(Array);
		});

		it("doesn't work in OfflineContext", async () => {
			const context = new OfflineContext(2, 2, 44100);
			const extIn = new UserMedia({ context });
			try {
				await extIn.open();
				throw new Error("shouldn't reach here");
			} catch {
				// expected to throw in OfflineContext
			}
		});

		it("stops acquired tracks if closed or disposed while open() is in flight", async () => {
			const trackOnClose = { stop: sinon.stub() };
			const streamOnClose = {
				active: true,
				getAudioTracks: () => [trackOnClose],
				getTracks: () => [trackOnClose],
			} as unknown as MediaStream;
			const trackOnDispose = { stop: sinon.stub() };
			const streamOnDispose = {
				active: true,
				getAudioTracks: () => [trackOnDispose],
				getTracks: () => [trackOnDispose],
			} as unknown as MediaStream;

			let resolveClose!: (stream: MediaStream) => void;
			let resolveDispose!: (stream: MediaStream) => void;
			const getUserMediaStub = navigator.mediaDevices
				.getUserMedia as sinon.SinonStub;
			getUserMediaStub.onFirstCall().returns(
				new Promise<MediaStream>((resolve) => {
					resolveClose = resolve;
				})
			);
			getUserMediaStub.onSecondCall().returns(
				new Promise<MediaStream>((resolve) => {
					resolveDispose = resolve;
				})
			);
			const createSourceStub = Context.prototype
				.createMediaStreamSource as sinon.SinonStub;

			const extClose = new UserMedia();
			try {
				const openClosePromise = extClose.open({ audio: true });
				extClose.close();
				resolveClose(streamOnClose);
				await openClosePromise;
				expect(trackOnClose.stop.callCount).to.equal(1);
				expect(extClose.state).to.equal("stopped");
				expect(createSourceStub.callCount).to.equal(0);
			} finally {
				extClose.dispose();
			}

			const extDispose = new UserMedia();
			const openDisposePromise = extDispose.open({ audio: true });
			extDispose.dispose();
			resolveDispose(streamOnDispose);
			await openDisposePromise;
			expect(trackOnDispose.stop.callCount).to.equal(1);
			expect(extDispose.state).to.equal("stopped");
			expect(createSourceStub.callCount).to.equal(0);

			// Calling open() after dispose should not request devices or media
			const enumStub = UserMedia.enumerateDevices as sinon.SinonStub;
			const enumCallsBefore = enumStub.callCount;
			const gumCallsBefore = getUserMediaStub.callCount;
			await extDispose.open();
			expect(enumStub.callCount).to.equal(enumCallsBefore);
			expect(getUserMediaStub.callCount).to.equal(gumCallsBefore);
		});

		it("cancels in-flight enumerateDevices when closed or disposed", async () => {
			let resolveCloseDevices!: (devices: MediaDeviceInfo[]) => void;
			let resolveDisposeDevices!: (devices: MediaDeviceInfo[]) => void;
			const enumStub = UserMedia.enumerateDevices as sinon.SinonStub;
			enumStub.onFirstCall().returns(
				new Promise<MediaDeviceInfo[]>((resolve) => {
					resolveCloseDevices = resolve;
				})
			);
			enumStub.onSecondCall().returns(
				new Promise<MediaDeviceInfo[]>((resolve) => {
					resolveDisposeDevices = resolve;
				})
			);
			const getUserMediaStub = navigator.mediaDevices
				.getUserMedia as sinon.SinonStub;

			const extClose = new UserMedia();
			try {
				const pendingClose = extClose.open();
				extClose.close();
				resolveCloseDevices([
					{
						deviceId: "default",
						groupId: "default",
						label: "Default Device",
					} as MediaDeviceInfo,
				]);
				await pendingClose;
				expect(getUserMediaStub.callCount).to.equal(0);
				expect(extClose.state).to.equal("stopped");
				expect(extClose.deviceId).to.equal(undefined);
			} finally {
				extClose.dispose();
			}

			const extDispose = new UserMedia();
			const pendingDispose = extDispose.open();
			extDispose.dispose();
			resolveDisposeDevices([
				{
					deviceId: "default",
					groupId: "default",
					label: "Default Device",
				} as MediaDeviceInfo,
			]);
			await pendingDispose;
			expect(getUserMediaStub.callCount).to.equal(0);
			expect(extDispose.state).to.equal("stopped");
			expect(extDispose.deviceId).to.equal(undefined);
		});

		it("stops superseded stream tracks when open() is called concurrently in either order", async () => {
			const makeStream = () => {
				const track = { stop: sinon.stub() };
				return {
					track,
					stream: {
						active: true,
						getAudioTracks: () => [track],
						getTracks: () => [track],
					} as unknown as MediaStream,
				};
			};

			// Order A: second resolves first, stale first resolves second
			const staleA = makeStream();
			const latestA = makeStream();
			let resolveFirstA!: (stream: MediaStream) => void;
			let resolveSecondA!: (stream: MediaStream) => void;
			const getUserMediaStub = navigator.mediaDevices
				.getUserMedia as sinon.SinonStub;
			getUserMediaStub.onCall(0).returns(
				new Promise<MediaStream>((resolve) => {
					resolveFirstA = resolve;
				})
			);
			getUserMediaStub.onCall(1).returns(
				new Promise<MediaStream>((resolve) => {
					resolveSecondA = resolve;
				})
			);

			const extA = new UserMedia();
			try {
				const firstPromise = extA.open({ audio: true });
				const secondPromise = extA.open({ audio: true });
				resolveSecondA(latestA.stream);
				await secondPromise;
				expect(extA.state).to.equal("started");
				expect(latestA.track.stop.callCount).to.equal(0);

				resolveFirstA(staleA.stream);
				await firstPromise;
				expect(staleA.track.stop.callCount).to.equal(1);
				expect(latestA.track.stop.callCount).to.equal(0);
				expect(extA.state).to.equal("started");
			} finally {
				extA.dispose();
			}
			expect(latestA.track.stop.callCount).to.equal(1);

			// Order B: stale first resolves first, latest second resolves second
			const staleB = makeStream();
			const latestB = makeStream();
			let resolveFirstB!: (stream: MediaStream) => void;
			let resolveSecondB!: (stream: MediaStream) => void;
			getUserMediaStub.onCall(2).returns(
				new Promise<MediaStream>((resolve) => {
					resolveFirstB = resolve;
				})
			);
			getUserMediaStub.onCall(3).returns(
				new Promise<MediaStream>((resolve) => {
					resolveSecondB = resolve;
				})
			);

			const extB = new UserMedia();
			try {
				const firstPromise = extB.open({ audio: true });
				const secondPromise = extB.open({ audio: true });
				resolveFirstB(staleB.stream);
				await firstPromise;
				expect(staleB.track.stop.callCount).to.equal(1);
				expect(extB.state).to.equal("stopped");

				resolveSecondB(latestB.stream);
				await secondPromise;
				expect(latestB.track.stop.callCount).to.equal(0);
				expect(extB.state).to.equal("started");
			} finally {
				extB.dispose();
			}
			expect(latestB.track.stop.callCount).to.equal(1);
		});

		it("stops all tracks on setup error and cleans up externally ended streams on reopen", async () => {
			// Restore createMediaStreamSource so OfflineContext genuinely throws
			(
				Context.prototype.createMediaStreamSource as sinon.SinonStub
			).restore();
			const audioTrack = { stop: sinon.stub() };
			const videoTrack = { stop: sinon.stub() };
			const stream = {
				active: true,
				getAudioTracks: () => [audioTrack],
				getTracks: () => [audioTrack, videoTrack],
			} as unknown as MediaStream;
			const getUserMediaStub = navigator.mediaDevices
				.getUserMedia as sinon.SinonStub;
			getUserMediaStub.resolves(stream);

			const offlineCtx = new OfflineContext(2, 2, 44100);
			const extOffline = new UserMedia({ context: offlineCtx });
			try {
				let threw = false;
				try {
					await extOffline.open("default");
				} catch {
					threw = true;
				}
				expect(threw).to.equal(true);
				expect(audioTrack.stop.callCount).to.equal(1);
				expect(videoTrack.stop.callCount).to.equal(1);
				expect(extOffline.state).to.equal("stopped");
				expect(extOffline.deviceId).to.equal(undefined);
			} finally {
				extOffline.dispose();
			}

			// Re-stub createMediaStreamSource to verify reopening after external stream end
			const source1 = {
				connect: sinon.stub(),
				disconnect: sinon.stub(),
				numberOfOutputs: 1,
			} as unknown as MediaStreamAudioSourceNode;
			const source2 = {
				connect: sinon.stub(),
				disconnect: sinon.stub(),
				numberOfOutputs: 1,
			} as unknown as MediaStreamAudioSourceNode;
			const createStub = sinon.stub(
				Context.prototype,
				"createMediaStreamSource"
			);
			createStub.onFirstCall().returns(source1);
			createStub.onSecondCall().returns(source2);

			const track1 = { stop: sinon.stub() };
			const stream1 = {
				active: true,
				getAudioTracks: () => [track1],
				getTracks: () => [track1],
			};
			const track2 = { stop: sinon.stub() };
			const stream2 = {
				active: true,
				getAudioTracks: () => [track2],
				getTracks: () => [track2],
			};
			getUserMediaStub.reset();
			getUserMediaStub
				.onFirstCall()
				.resolves(stream1 as unknown as MediaStream);
			getUserMediaStub
				.onSecondCall()
				.resolves(stream2 as unknown as MediaStream);

			const extReopen = new UserMedia();
			try {
				await extReopen.open({ audio: true });
				expect(extReopen.state).to.equal("started");
				stream1.active = false;
				expect(extReopen.state).to.equal("stopped");

				await extReopen.open({ audio: true });
				expect(track1.stop.callCount).to.equal(1);
				expect(
					(source1.disconnect as sinon.SinonStub).callCount
				).to.equal(1);
				expect(track2.stop.callCount).to.equal(0);
				expect(extReopen.state).to.equal("started");
			} finally {
				extReopen.dispose();
			}
			expect(track2.stop.callCount).to.equal(1);
		});

		it("applies constructor mute immediately without lookAhead bleed", async () => {
			const ctx = new Context({ clockSource: "offline", lookAhead: 0.1 });
			try {
				const mic = new UserMedia({
					context: ctx,
					mute: true,
					volume: -6,
				});
				expect(mic.mute).to.be.true;
				expect(mic.volume.getValueAtTime(mic.immediate())).to.equal(
					-Infinity
				);
				mic.mute = false;
				expect(mic.volume.value).to.be.closeTo(-6, 0.01);
				mic.dispose();
			} finally {
				await ctx.close();
				ctx.dispose();
			}
		});

		it("applies mute and volume atomically in set() regardless of key order and preserves mute on sibling errors", () => {
			const mic = new UserMedia({ volume: -6 });
			mic.set({ mute: true, volume: -12 });
			expect(mic.mute).to.be.true;
			mic.set({ volume: -18, mute: true });
			expect(mic.mute).to.be.true;
			expect(() =>
				mic.set({
					mute: false,
					volume: 0,
					channelCount: 0,
				} as unknown as Parameters<UserMedia["set"]>[0])
			).to.throw(Error);
			expect(mic.mute).to.be.true;
			mic.set(mic.get());
			expect(mic.mute).to.be.true;
			mic.mute = false;
			expect(mic.volume.value).to.be.closeTo(-18, 0.01);

			mic.mute = true;
			mic.set({ mute: false, volume: -9 });
			expect(mic.mute).to.be.false;
			expect(mic.volume.value).to.be.closeTo(-9, 0.01);
			mic.dispose();
		});
	});
});
