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
	 * Cleanup callbacks for unsettled start()/stop() promises
	 */
	private _pendingCleanups = new Set<() => void>();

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
	 * Clean up listeners and resolve all unsettled start()/stop() promises.
	 */
	private _cleanupPending(): void {
		const cleanups = Array.from(this._pendingCleanups);
		this._pendingCleanups.clear();
		cleanups.forEach((cleanup) => {
			cleanup();
		});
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
				this._pendingCleanups.delete(disposeCleanup);
			};

			this._recorder.addEventListener(event, handleStart, false);
			this._recorder.addEventListener("error", handleError, false);
			this._pendingCleanups.add(disposeCleanup);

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
		this._cleanupPending();
		return await new Promise<Blob>((resolve, reject) => {
			const chunks: Blob[] = [];
			const createBlob = (): Blob => {
				if (chunks.length === 1) {
					return chunks[0];
				}
				const type =
					this._recorder.mimeType ||
					chunks.find((chunk) => chunk.type)?.type ||
					"";
				return new Blob(chunks, { type });
			};
			const disposeCleanup = () => {
				cleanup();
				resolve(createBlob());
			};
			const handleData = (blobEvent: BlobEvent) => {
				if (blobEvent.data) {
					chunks.push(blobEvent.data);
				}
			};
			const handleStop = () => {
				cleanup();
				resolve(createBlob());
			};
			const handleError = (errEvent: Event) => {
				cleanup();
				reject(this._errorFromEvent(errEvent));
			};
			const cleanup = () => {
				this._recorder.removeEventListener(
					"dataavailable",
					handleData,
					false
				);
				this._recorder.removeEventListener("stop", handleStop, false);
				this._recorder.removeEventListener("error", handleError, false);
				this._pendingCleanups.delete(disposeCleanup);
			};

			this._recorder.addEventListener("dataavailable", handleData, false);
			this._recorder.addEventListener("stop", handleStop, false);
			this._recorder.addEventListener("error", handleError, false);
			this._pendingCleanups.add(disposeCleanup);

			try {
				this._recorder.stop();
			} catch (err) {
				cleanup();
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
