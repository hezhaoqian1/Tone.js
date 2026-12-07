import { theWindow } from "../../core/context/AudioContext.js";
import { Gain } from "../../core/context/Gain.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../../core/context/ToneAudioNode.js";
import { assert } from "../../core/util/Debug.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { PlaybackState } from "../../core/util/StateTimeline.js";
import { isFunction } from "../../core/util/TypeCheck.js";

export interface RecorderOptions extends ToneAudioNodeOptions {
	mimeType?: string;
}

interface PendingStop {
	chunks: Blob[];
	resolve: (blob: Blob) => void;
	reject: (reason?: unknown) => void;
}

/**
 * A wrapper around the MediaRecorder API. Unlike the rest of Tone.js, this module does not offer
 * any sample-accurate scheduling because it is not a feature of the MediaRecorder API.
 * This is only natively supported in Chrome and Firefox.
 * For a cross-browser shim, install [audio-recorder-polyfill](https://www.npmjs.com/package/audio-recorder-polyfill).
 * @example
 * const recorder = new Tone.Recorder();
 * const synth = new Tone.Synth().connect(recorder);
 * // start recording
 * recorder.start();
 * // generate a few notes
 * synth.triggerAttackRelease("C3", 0.5);
 * synth.triggerAttackRelease("C4", 0.5, "+1");
 * synth.triggerAttackRelease("C5", 0.5, "+2");
 * // wait for the notes to end and stop the recording
 * setTimeout(async () => {
 * 	// the recorded audio is returned as a blob
 * 	const recording = await recorder.stop();
 * 	// download the recording by creating an anchor element and blob url
 * 	const url = URL.createObjectURL(recording);
 * 	const anchor = document.createElement("a");
 * 	anchor.download = "recording.webm";
 * 	anchor.href = url;
 * 	anchor.click();
 * }, 4000);
 * @category Component
 */
export class Recorder extends ToneAudioNode<RecorderOptions> {
	readonly name = "Recorder";

	/**
	 * Recorder uses the Media Recorder API
	 */
	private _recorder: MediaRecorder;

	/**
	 * MediaRecorder requires
	 */
	private _stream: MediaStreamAudioDestinationNode;

	/**
	 * Cleanup callbacks for unsettled start()/resume() promises
	 */
	private _pendingStartCleanups = new Set<() => void>();

	/**
	 * FIFO queue of unsettled stop() entries awaiting async flush events
	 */
	private _pendingStops: PendingStop[] = [];

	/**
	 * Whether shared MediaRecorder stop listeners are currently attached
	 */
	private _stopListenersAttached = false;

	readonly input: Gain;
	readonly output: undefined;

	constructor(options?: Partial<RecorderOptions>);
	constructor() {
		const options = optionsFromArguments(Recorder.getDefaults(), arguments);
		super(options);

		assert(Recorder.supported, "Media Recorder API is not available");

		this.input = new Gain({
			context: this.context,
		});

		let stream: MediaStreamAudioDestinationNode | undefined;
		try {
			stream = this.context.createMediaStreamDestination();
			this.input.connect(stream);
			this._recorder = new MediaRecorder(stream.stream, {
				mimeType: options.mimeType,
			});
			this._stream = stream;
		} catch (err) {
			this.input.dispose();
			if (stream) {
				this._stopStreamTracks(stream.stream);
				stream.disconnect();
			}
			throw err;
		}
	}

	static getDefaults(): RecorderOptions {
		return ToneAudioNode.getDefaults();
	}

	/**
	 * The mime type is the format that the audio is encoded in. For Chrome
	 * that is typically webm encoded as "vorbis".
	 */
	get mimeType(): string {
		return this._recorder.mimeType;
	}

	/**
	 * Test if your platform supports the Media Recorder API. If it's not available,
	 * try installing this (polyfill)[https://www.npmjs.com/package/audio-recorder-polyfill].
	 */
	static get supported(): boolean {
		return theWindow !== null && Reflect.has(theWindow, "MediaRecorder");
	}

	/**
	 * Get the playback state of the Recorder, either "started", "stopped" or "paused"
	 */
	get state(): PlaybackState {
		if (this.disposed || this._recorder.state === "inactive") {
			return "stopped";
		} else if (this._recorder.state === "paused") {
			return "paused";
		} else {
			return "started";
		}
	}

	/**
	 * Stop all tracks on a MediaStream.
	 */
	private _stopStreamTracks(stream?: MediaStream): void {
		if (!stream) {
			return;
		}
		const tracks = isFunction(stream.getTracks)
			? stream.getTracks()
			: isFunction(stream.getAudioTracks)
				? stream.getAudioTracks()
				: [];
		tracks.forEach((track) => {
			track.stop();
		});
	}

	/**
	 * Extract an error value from a MediaRecorder error event.
	 */
	private _errorFromEvent(event: Event): unknown {
		const recorderError = (event as Partial<ErrorEvent>).error;
		if (recorderError) {
			return recorderError;
		}
		const message = (event as Partial<ErrorEvent>).message;
		return new Error(message || "MediaRecorder error");
	}

	/**
	 * Combine recorded chunks into a single Blob.
	 */
	private _createBlob(chunks: Blob[]): Blob {
		if (chunks.length === 1) {
			return chunks[0];
		}
		const type =
			this._recorder.mimeType ||
			chunks.find((chunk) => chunk.type)?.type ||
			"";
		return new Blob(chunks, { type });
	}

	private _handleStopData = (blobEvent: BlobEvent): void => {
		const head = this._pendingStops[0];
		if (head && blobEvent.data) {
			head.chunks.push(blobEvent.data);
		}
	};

	private _handleStopEvent = (): void => {
		const head = this._pendingStops.shift();
		if (this._pendingStops.length === 0) {
			this._detachStopListeners();
		}
		if (head) {
			head.resolve(this._createBlob(head.chunks));
		}
	};

	private _handleStopError = (errEvent: Event): void => {
		const head = this._pendingStops.shift();
		if (this._pendingStops.length === 0) {
			this._detachStopListeners();
		}
		if (head) {
			head.reject(this._errorFromEvent(errEvent));
		}
	};

	private _attachStopListeners(): void {
		if (this._stopListenersAttached) {
			return;
		}
		this._stopListenersAttached = true;
		this._recorder.addEventListener(
			"dataavailable",
			this._handleStopData,
			false
		);
		this._recorder.addEventListener("stop", this._handleStopEvent, false);
		this._recorder.addEventListener("error", this._handleStopError, false);
	}

	private _detachStopListeners(): void {
		if (!this._stopListenersAttached) {
			return;
		}
		this._stopListenersAttached = false;
		this._recorder.removeEventListener(
			"dataavailable",
			this._handleStopData,
			false
		);
		this._recorder.removeEventListener(
			"stop",
			this._handleStopEvent,
			false
		);
		this._recorder.removeEventListener(
			"error",
			this._handleStopError,
			false
		);
	}

	/**
	 * Clean up listeners and resolve all unsettled start()/resume() promises.
	 */
	private _cleanupPendingStarts(): void {
		const cleanups = Array.from(this._pendingStartCleanups);
		this._pendingStartCleanups.clear();
		cleanups.forEach((cleanup) => {
			cleanup();
		});
	}

	/**
	 * Clean up listeners and resolve all unsettled stop() promises.
	 */
	private _cleanupPendingStops(): void {
		const pendingStops = this._pendingStops.splice(0);
		this._detachStopListeners();
		pendingStops.forEach((entry) => {
			entry.resolve(this._createBlob(entry.chunks));
		});
	}

	/**
	 * Clean up listeners and resolve all unsettled start()/stop() promises.
	 */
	private _cleanupPending(): void {
		this._cleanupPendingStarts();
		this._cleanupPendingStops();
	}

	/**
	 * Start/Resume the Recorder. Returns a promise which resolves
	 * when the recorder has started.
	 */
	async start(): Promise<void> {
		assert(!this.disposed, "Recorder is disposed");
		assert(this.state !== "started", "Recorder is already started");
		const isStopped = this.state === "stopped";
		const event = isStopped ? "start" : "resume";
		return await new Promise<void>((resolve, reject) => {
			const disposeCleanup = () => {
				cleanup();
				resolve();
			};
			const handleStart = () => {
				cleanup();
				resolve();
			};
			const handleError = (errEvent: Event) => {
				cleanup();
				reject(this._errorFromEvent(errEvent));
			};
			const cleanup = () => {
				this._recorder.removeEventListener(event, handleStart, false);
				this._recorder.removeEventListener("error", handleError, false);
				this._pendingStartCleanups.delete(disposeCleanup);
			};

			this._recorder.addEventListener(event, handleStart, false);
			this._recorder.addEventListener("error", handleError, false);
			this._pendingStartCleanups.add(disposeCleanup);

			try {
				if (isStopped) {
					this._recorder.start();
				} else {
					this._recorder.resume();
				}
			} catch (err) {
				cleanup();
				reject(err);
			}
		});
	}

	/**
	 * Stop the recorder. Returns a promise with the recorded content until this point
	 * encoded as {@link mimeType}
	 */
	async stop(): Promise<Blob> {
		assert(!this.disposed, "Recorder is disposed");
		assert(this.state !== "stopped", "Recorder is not started");
		this._cleanupPendingStarts();
		return await new Promise<Blob>((resolve, reject) => {
			const entry: PendingStop = {
				chunks: [],
				resolve,
				reject,
			};
			this._pendingStops.push(entry);
			this._attachStopListeners();

			try {
				this._recorder.stop();
			} catch (err) {
				const index = this._pendingStops.indexOf(entry);
				if (index !== -1) {
					this._pendingStops.splice(index, 1);
				}
				if (this._pendingStops.length === 0) {
					this._detachStopListeners();
				}
				reject(err);
			}
		});
	}

	/**
	 * Pause the recorder
	 */
	pause(): this {
		assert(!this.disposed, "Recorder is disposed");
		assert(this.state === "started", "Recorder must be started");
		this._recorder.pause();
		return this;
	}

	dispose(): this {
		if (this.disposed) {
			return this;
		}
		super.dispose();
		this._cleanupPending();
		if (this._recorder.state !== "inactive") {
			try {
				this._recorder.stop();
			} catch {
				// ignore if recorder cannot be stopped
			}
		}
		this._stopStreamTracks(this._stream.stream);
		this._stream.disconnect();
		return this;
	}
}
