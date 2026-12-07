import { Merge } from "../component/channel/Merge.js";
import { Gain } from "../core/context/Gain.js";
import { OfflineContext } from "../core/context/OfflineContext.js";
import { Seconds, Time } from "../core/type/Units.js";
import { assertRange } from "../core/util/Debug.js";
import { optionsFromArguments } from "../core/util/Defaults.js";
import { noOp } from "../core/util/Interface.js";
import { Noise } from "../source/Noise.js";
import { Effect, EffectOptions } from "./Effect.js";

export interface ReverbOptions extends EffectOptions {
	decay: Seconds;
	preDelay: Seconds;
}

/**
 * Simple convolution created with decaying noise.
 * Generates an Impulse Response Buffer
 * with Tone.Offline then feeds the IR into ConvolverNode.
 * The impulse response generation is async, so you have
 * to wait until {@link ready} resolves before it will make a sound.
 *
 * Inspiration from [ReverbGen](https://github.com/adelespinasse/reverbGen).
 * Copyright (c) 2014 Alan deLespinasse Apache 2.0 License.
 *
 * @category Effect
 */
export class Reverb extends Effect<ReverbOptions> {
	readonly name: string = "Reverb";

	/**
	 * Convolver node
	 */
	private _convolver: ConvolverNode;

	/**
	 * The duration of the reverb.
	 */
	private _decay: Seconds;

	/**
	 * The amount of time before the reverb is fully ramped in.
	 */
	private _preDelay: Seconds;

	/**
	 * Resolves when the reverb buffer is generated. Whenever either {@link decay}
	 * or {@link preDelay} are set, you have to wait until {@link ready} resolves
	 * before the IR is generated with the latest values.
	 */
	ready: Promise<void> = Promise.resolve();

	/**
	 * Monotonically increasing token to track the latest IR generation
	 * so stale or post-dispose renders are ignored.
	 */
	private _generation = 0;

	/**
	 * @param decay The amount of time it will reverberate for.
	 */
	constructor(decay?: Seconds);
	constructor(options?: Partial<ReverbOptions>);
	constructor() {
		const options = optionsFromArguments(Reverb.getDefaults(), arguments, [
			"decay",
		]);
		super(options);

		try {
			this._decay = this._toValidSeconds(options.decay, 0.001);
			this._preDelay = this._toValidSeconds(
				options.preDelay,
				0,
				this._decay
			);
			this._convolver = this.context.createConvolver();

			this.generate();

			this.connectEffect(this._convolver);
		} catch (err) {
			this.dispose();
			throw err;
		}
	}

	static getDefaults(): ReverbOptions {
		return Object.assign(Effect.getDefaults(), {
			decay: 1.5,
			preDelay: 0.01,
		});
	}

	/**
	 * Convert a time value to seconds and assert it is finite, within bounds,
	 * and does not overflow the offline render sample count when added to `other`.
	 */
	private _toValidSeconds(
		time: Time,
		min: Seconds,
		other: Seconds = 0
	): Seconds {
		const seconds = this.toSeconds(time);
		assertRange(seconds, min);
		if (
			!Number.isFinite(seconds) ||
			!Number.isFinite((seconds + other) * this.context.sampleRate)
		) {
			throw new RangeError(
				`Value must be a finite number, got: ${seconds}`
			);
		}
		return seconds === 0 ? 0 : seconds;
	}

	/**
	 * The duration of the reverb.
	 */
	get decay(): Time {
		return this._decay;
	}
	set decay(time) {
		if (this.disposed) {
			return;
		}
		this._decay = this._toValidSeconds(time, 0.001, this._preDelay);
		this.generate();
	}

	/**
	 * The amount of time before the reverb is fully ramped in.
	 */
	get preDelay(): Time {
		return this._preDelay;
	}
	set preDelay(time) {
		if (this.disposed) {
			return;
		}
		this._preDelay = this._toValidSeconds(time, 0, this._decay);
		this.generate();
	}

	/**
	 * Generate the Impulse Response. Returns a promise while the IR is being generated.
	 * @return Promise which returns this object.
	 */
	generate(): Promise<this> {
		if (this.disposed) {
			this.ready = Promise.resolve();
			return Promise.resolve(this);
		}
		const generation = ++this._generation;
		const promise = this._generate(generation);
		this.ready = promise.then(noOp);
		return promise;
	}

	/**
	 * Render and assign the Impulse Response for a specific generation token.
	 */
	private async _generate(generation: number): Promise<this> {
		// create a noise burst which decays over the duration in each channel
		let context: OfflineContext | undefined;
		let noiseL: Noise | undefined;
		let noiseR: Noise | undefined;
		let merge: Merge | undefined;
		let gainNode: Gain | undefined;
		try {
			context = new OfflineContext(
				2,
				this._decay + this._preDelay,
				this.context.sampleRate
			);
			noiseL = new Noise({ context });
			noiseR = new Noise({ context });
			merge = new Merge({ context });
			noiseL.connect(merge, 0, 0);
			noiseR.connect(merge, 0, 1);
			gainNode = new Gain({ context }).toDestination();
			merge.connect(gainNode);
			noiseL.start(0);
			noiseR.start(0);
			// predelay
			gainNode.gain.setValueAtTime(0, 0);
			gainNode.gain.setValueAtTime(1, this._preDelay);
			// decay
			gainNode.gain.exponentialApproachValueAtTime(
				0,
				this._preDelay,
				this._decay
			);

			// render the buffer
			const buffer = await context.render();
			try {
				if (!this.disposed && generation === this._generation) {
					this._convolver.buffer = buffer.get() as AudioBuffer;
				}
			} finally {
				buffer.dispose();
			}
		} finally {
			noiseL?.dispose();
			noiseR?.dispose();
			merge?.dispose();
			gainNode?.dispose();
			context?.dispose();
		}

		return this;
	}

	dispose(): this {
		this._generation++;
		super.dispose();
		this._convolver?.disconnect();
		return this;
	}
}
