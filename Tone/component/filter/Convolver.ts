import { Gain } from "../../core/context/Gain.js";
import { ToneAudioBuffer } from "../../core/context/ToneAudioBuffer.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../../core/context/ToneAudioNode.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { noOp } from "../../core/util/Interface.js";

export interface ConvolverOptions extends ToneAudioNodeOptions {
	onload: () => void;
	normalize: boolean;
	url?: string | AudioBuffer | ToneAudioBuffer;
}

/**
 * Convolver is a wrapper around the Native Web Audio
 * [ConvolverNode](http://webaudio.github.io/web-audio-api/#the-convolvernode-interface).
 * Convolution is useful for reverb and filter emulation. Read more about convolution reverb on
 * [Wikipedia](https://en.wikipedia.org/wiki/Convolution_reverb).
 *
 * @example
 * // initializing the convolver with an impulse response
 * const convolver = new Tone.Convolver("./path/to/ir.wav").toDestination();
 * @category Component
 */
export class Convolver extends ToneAudioNode<ConvolverOptions> {
	readonly name: string = "Convolver";

	/**
	 * The native ConvolverNode
	 */
	private _convolver: ConvolverNode = this.context.createConvolver();

	/**
	 * The Buffer belonging to the convolver
	 */
	private _buffer: ToneAudioBuffer;

	/**
	 * Monotonic counter used to invalidate superseded or disposed loads.
	 */
	private _loadGeneration = 0;

	/**
	 * One-shot callback invoked when the initial constructor impulse response finishes loading.
	 */
	private _onload: () => void;

	readonly input: Gain;
	readonly output: Gain;

	/**
	 * @param url The URL of the impulse response or the ToneAudioBuffer containing the impulse response.
	 * @param onload The callback to invoke when the url is loaded.
	 */
	constructor(
		url?: string | AudioBuffer | ToneAudioBuffer,
		onload?: () => void
	);
	constructor(options?: Partial<ConvolverOptions>);
	constructor() {
		const options = optionsFromArguments(
			Convolver.getDefaults(),
			arguments,
			["url", "onload"]
		);
		super(options);

		this._onload = options.url !== undefined ? options.onload : noOp;

		this.input = new Gain({ context: this.context });
		this.output = new Gain({ context: this.context });

		// initially set normalization before assigning any loaded buffer
		this.normalize = options.normalize;

		// connect it up
		this.input.chain(this._convolver, this.output);

		this._buffer = this._createBuffer(options.url);

		// if it's already loaded, set it immediately
		if (this._buffer.loaded) {
			this._onload = noOp;
			this._applyConvolverBuffer(this._buffer.get() ?? null);
		}
	}

	static getDefaults(): ConvolverOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			normalize: true,
			onload: noOp,
		});
	}

	/**
	 * Create an internal ToneAudioBuffer wired to the generation-guarded onload handler.
	 */
	private _createBuffer(
		url?: string | AudioBuffer | ToneAudioBuffer,
		loadGeneration: number = this._loadGeneration
	): ToneAudioBuffer {
		return new ToneAudioBuffer(
			url,
			this._createOnloadHandler(loadGeneration)
		);
	}

	/**
	 * Create a generation-guarded onload callback for the internal buffer.
	 */
	private _createOnloadHandler(
		loadGeneration: number
	): (loadedBuffer: ToneAudioBuffer) => void {
		return (loadedBuffer: ToneAudioBuffer) => {
			this._handleBufferLoad(loadedBuffer, loadGeneration);
		};
	}

	/**
	 * Apply a decoded AudioBuffer when an async load or unloaded ToneAudioBuffer completes.
	 */
	private _handleBufferLoad(
		loadedBuffer: ToneAudioBuffer,
		loadGeneration: number
	): void {
		if (
			this.disposed ||
			loadGeneration !== this._loadGeneration ||
			loadedBuffer !== this._buffer
		) {
			return;
		}
		try {
			this._applyConvolverBuffer(loadedBuffer.get() ?? null);
		} catch (error) {
			this._onload = noOp;
			this._loadGeneration++;
			const previousBuffer = this._convolver.buffer;
			this._buffer.dispose();
			this._buffer = this._createBuffer(previousBuffer ?? undefined);
			throw error;
		}
		if (loadGeneration === 0) {
			const onload = this._onload;
			this._onload = noOp;
			onload();
		}
	}

	/**
	 * Apply a native AudioBuffer (or null) to the underlying ConvolverNode atomically.
	 * Preserves the previous ConvolverNode and audio graph connections if assignment throws.
	 */
	private _applyConvolverBuffer(buff: AudioBuffer | null): void {
		if (this._convolver.buffer) {
			const candidate = this.context.createConvolver();
			candidate.normalize = this._convolver.normalize;
			candidate.buffer = buff;
			// swap connections only after candidate accepts the buffer
			this.input.disconnect();
			this._convolver.disconnect();
			this._convolver = candidate;
			this.input.chain(this._convolver, this.output);
		} else {
			this._convolver.buffer = buff;
		}
	}

	/**
	 * Load an impulse response url as an audio buffer.
	 * Decodes the audio asynchronously and invokes
	 * the callback once the audio buffer loads.
	 * @param url The url of the buffer to load. filetype support depends on the browser.
	 */
	async load(url: string): Promise<void> {
		if (this.disposed) {
			return;
		}
		this._onload = noOp;
		const loadGeneration = ++this._loadGeneration;
		const targetBuffer = this._buffer;
		targetBuffer.onload = this._createOnloadHandler(loadGeneration);
		await targetBuffer.load(url);
	}

	/**
	 * The convolver's buffer
	 */
	get buffer(): ToneAudioBuffer | null {
		if (this._buffer.length) {
			return this._buffer;
		} else {
			return null;
		}
	}
	set buffer(buffer) {
		if (this.disposed) {
			return;
		}
		if (buffer) {
			const incoming: ToneAudioBuffer | AudioBuffer = buffer;
			if (incoming instanceof ToneAudioBuffer && !incoming.loaded) {
				this._onload = noOp;
				const loadGeneration = ++this._loadGeneration;
				this._buffer.onload = this._createOnloadHandler(loadGeneration);
				this._buffer.set(incoming);
				return;
			}
			const nextBuffer =
				incoming instanceof ToneAudioBuffer
					? (incoming.get() ?? null)
					: incoming;
			this._applyConvolverBuffer(nextBuffer);
			this._onload = noOp;
			this._loadGeneration++;
			this._buffer.onload = this._createOnloadHandler(
				this._loadGeneration
			);
			this._buffer.set(incoming);
		} else {
			this._applyConvolverBuffer(null);
			this._onload = noOp;
			this._loadGeneration++;
			this._buffer.dispose();
			this._buffer = this._createBuffer();
		}
	}

	/**
	 * The normalize property of the ConvolverNode interface is a boolean that
	 * controls whether the impulse response from the buffer will be scaled by
	 * an equal-power normalization when the buffer attribute is set, or not.
	 */
	get normalize(): boolean {
		return this._convolver.normalize;
	}
	set normalize(norm) {
		this._convolver.normalize = norm;
	}

	dispose(): this {
		this._loadGeneration++;
		this._onload = noOp;
		super.dispose();
		this._buffer.dispose();
		this._convolver.disconnect();
		return this;
	}
}
