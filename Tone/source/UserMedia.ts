import { Volume } from "../component/channel/Volume.js";
import { Param } from "../core/context/Param.js";
import {
	connect,
	OutputNode,
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../core/context/ToneAudioNode.js";
import { Decibels } from "../core/type/Units.js";
import { assert } from "../core/util/Debug.js";
import { deepMerge, optionsFromArguments } from "../core/util/Defaults.js";
import { readOnly, RecursivePartial } from "../core/util/Interface.js";
import {
	isDefined,
	isFunction,
	isNumber,
	isObject,
} from "../core/util/TypeCheck.js";

export interface UserMediaOptions extends ToneAudioNodeOptions {
	volume: Decibels;
	mute: boolean;
}
/**
 * UserMedia uses MediaDevices.getUserMedia to open up and external microphone or audio input.
 * Check [MediaDevices API Support](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
 * to see which browsers are supported. Access to an external input
 * is limited to secure (HTTPS) connections.
 * @example
 * const meter = new Tone.Meter();
 * const mic = new Tone.UserMedia().connect(meter);
 * mic.open().then(() => {
 * 	// promise resolves when input is available
 * 	console.log("mic open");
 * 	// print the incoming mic levels in decibels
 * 	setInterval(() => console.log(meter.getValue()), 100);
 * }).catch(e => {
 * 	// promise is rejected when the user doesn't have or allow mic access
 * 	console.log("mic not open");
 * });
 * @category Source
 */

export class UserMedia extends ToneAudioNode<UserMediaOptions> {
	readonly name: string = "UserMedia";

	readonly input: undefined;
	readonly output: OutputNode;

	/**
	 * The MediaStreamNode
	 */
	private _mediaStream?: MediaStreamAudioSourceNode;

	/**
	 * The media stream created by getUserMedia.
	 */
	private _stream?: MediaStream;

	/**
	 * The open device
	 */
	private _device?: MediaDeviceInfo;

	/**
	 * Monotonic counter to invalidate stale in-flight open() requests
	 */
	private _openRequestId = 0;

	/**
	 * The output volume node
	 */
	private _volume: Volume;

	/**
	 * The volume of the output in decibels.
	 */
	readonly volume: Param<"decibels">;

	/**
	 * @param volume The level of the input in decibels
	 */
	constructor(volume?: Decibels);
	constructor(options?: Partial<UserMediaOptions>);
	constructor() {
		const options = optionsFromArguments(
			UserMedia.getDefaults(),
			arguments,
			["volume"]
		);
		super(options);

		this._volume = this.output = new Volume({
			context: this.context,
			mute: options.mute,
			volume: options.volume,
		});
		this.volume = this._volume.volume;
		readOnly(this, "volume");
	}

	static getDefaults(): UserMediaOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			mute: false,
			volume: 0,
		});
	}

	/**
	 * Open the media stream. If a string is passed in, it is assumed
	 * to be the label or id of the stream, if a number is passed in,
	 * it is the input number of the stream.
	 * @param  labelOrIdOrConstraints The label or id of the audio input media device, or a getUserMedia constraints object.
	 *                   			  With no argument, the default stream is opened.
	 * @return The promise is resolved when the stream is open.
	 */
	async open(
		labelOrIdOrConstraints?: string | number | MediaStreamConstraints
	): Promise<this> {
		assert(UserMedia.supported, "UserMedia is not supported");
		if (this.disposed) {
			return this;
		}
		// close any previous active or externally-ended stream
		if (this._stream || this._mediaStream) {
			this.close();
		}
		const requestId = ++this._openRequestId;
		let constraints: MediaStreamConstraints = {
			audio: {
				echoCancellation: false,
				sampleRate: this.context.sampleRate,
				noiseSuppression: false,
			},
		};
		let selectedDevice: MediaDeviceInfo | undefined;
		if (isObject(labelOrIdOrConstraints)) {
			// if the user passed in a constraints object
			constraints = deepMerge(constraints, labelOrIdOrConstraints);
		} else {
			// if the user passed in a label or id
			const devices = await UserMedia.enumerateDevices();
			if (this.disposed || requestId !== this._openRequestId) {
				return this;
			}
			if (isNumber(labelOrIdOrConstraints)) {
				selectedDevice = devices[labelOrIdOrConstraints];
			} else {
				selectedDevice = devices.find((device) => {
					return (
						device.label === labelOrIdOrConstraints ||
						device.deviceId === labelOrIdOrConstraints
					);
				});
				// didn't find a matching device
				if (!selectedDevice && devices.length > 0) {
					selectedDevice = devices[0];
				}
				assert(
					isDefined(selectedDevice),
					`No matching device ${labelOrIdOrConstraints}`
				);
			}
			// if there is a device, set the deviceId
			if (selectedDevice && isObject(constraints.audio)) {
				constraints.audio.deviceId = selectedDevice.deviceId;
			}
		}
		const stream = await navigator.mediaDevices.getUserMedia(constraints);
		if (this.disposed || requestId !== this._openRequestId) {
			this._stopStreamTracks(stream);
			return this;
		}
		// start a new source only if the previous one is closed
		if (!this._stream) {
			let mediaStreamNode: MediaStreamAudioSourceNode | undefined;
			try {
				// Wrap a MediaStreamSourceNode around the live input stream.
				mediaStreamNode = this.context.createMediaStreamSource(stream);
				// Connect the MediaStreamSourceNode to a gate gain node
				connect(mediaStreamNode, this.output);
				this._stream = stream;
				this._mediaStream = mediaStreamNode;
				this._device = selectedDevice;
			} catch (err) {
				mediaStreamNode?.disconnect();
				this._stopStreamTracks(stream);
				throw err;
			}
		} else {
			this._stopStreamTracks(stream);
		}
		return this;
	}

	/**
	 * Stop all tracks on a MediaStream.
	 */
	private _stopStreamTracks(stream: MediaStream): void {
		const tracks = isFunction(stream.getTracks)
			? stream.getTracks()
			: stream.getAudioTracks();
		tracks.forEach((track) => {
			track.stop();
		});
	}

	/**
	 * Close the media stream
	 */
	close(): this {
		this._openRequestId++;
		if (this._stream) {
			this._stopStreamTracks(this._stream);
			this._stream = undefined;
		}
		if (this._mediaStream) {
			// remove the old media stream
			this._mediaStream.disconnect();
			this._mediaStream = undefined;
		}
		this._device = undefined;
		return this;
	}

	/**
	 * Returns a promise which resolves with the list of audio input devices available.
	 * @return The promise that is resolved with the devices
	 * @example
	 * Tone.UserMedia.enumerateDevices().then((devices) => {
	 * 	// print the device labels
	 * 	console.log(devices.map(device => device.label));
	 * });
	 */
	static async enumerateDevices(): Promise<MediaDeviceInfo[]> {
		const allDevices = await navigator.mediaDevices.enumerateDevices();
		return allDevices.filter((device) => {
			return device.kind === "audioinput";
		});
	}

	/**
	 * Returns the playback state of the source, "started" when the microphone is open
	 * and "stopped" when the mic is closed.
	 */
	get state() {
		return this._stream?.active ? "started" : "stopped";
	}

	/**
	 * Returns an identifier for the represented device that is
	 * persisted across sessions. It is un-guessable by other applications and
	 * unique to the origin of the calling application. It is reset when the
	 * user clears cookies (for Private Browsing, a different identifier is
	 * used that is not persisted across sessions). Returns undefined when the
	 * device is not open.
	 */
	get deviceId(): string | undefined {
		return this._device?.deviceId;
	}

	/**
	 * Returns a group identifier. Two devices have the
	 * same group identifier if they belong to the same physical device.
	 * Returns null  when the device is not open.
	 */
	get groupId(): string | undefined {
		return this._device?.groupId;
	}

	/**
	 * Returns a label describing this device (for example "Built-in Microphone").
	 * Returns undefined when the device is not open or label is not available
	 * because of permissions.
	 */
	get label(): string | undefined {
		return this._device?.label;
	}

	/**
	 * Mute the output.
	 * @example
	 * const mic = new Tone.UserMedia();
	 * mic.open().then(() => {
	 * 	// promise resolves when input is available
	 * });
	 * // mute the output
	 * mic.mute = true;
	 */
	get mute(): boolean {
		return this._volume.mute;
	}
	set mute(mute) {
		this._volume.mute = mute;
	}

	/**
	 * Set multiple properties atomically so `mute` takes precedence over `volume`
	 * regardless of property iteration order.
	 */
	set(props: RecursivePartial<UserMediaOptions>): this {
		if (props && typeof props === "object" && isDefined(props.mute)) {
			const { mute, volume, ...rest } = props;
			super.set(rest as RecursivePartial<UserMediaOptions>);
			this._volume.set(isDefined(volume) ? { mute, volume } : { mute });
		} else {
			super.set(props);
		}
		return this;
	}

	dispose(): this {
		super.dispose();
		this.close();
		this._volume.dispose();
		this.volume.dispose();
		return this;
	}

	/**
	 * If getUserMedia is supported by the browser.
	 */
	static get supported(): boolean {
		return (
			isDefined(navigator.mediaDevices) &&
			isDefined(navigator.mediaDevices.getUserMedia)
		);
	}
}
