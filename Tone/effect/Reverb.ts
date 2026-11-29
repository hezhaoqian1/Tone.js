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
	private _convolver: ConvolverNode = this.context.createConvolver();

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

		const decayTime = this.toSeconds(options.decay);
		assertRange(decayTime, 0.001);
		this._decay = decayTime;

		const preDelayTime = this.toSeconds(options.preDelay);
		assertRange(preDelayTime, 0);
		this._preDelay = preDelayTime;

		this.generate();

		this.connectEffect(this._convolver);
	}

	static getDefaults(): ReverbOptions {
		return Object.assign(Effect.getDefaults(), {
			decay: 1.5,
			preDelay: 0.01,
		});
	}

	/**
	 * The duration of the reverb.
	 */
	get decay(): Time {
		return this._decay;
	}
	set decay(time) {
		time = this.toSeconds(time);
		assertRange(time, 0.001);
		this._decay = time;
		this.generate();
	}

	/**
	 * The amount of time before the reverb is fully ramped in.
	 */
	get preDelay(): Time {
		return this._preDelay;
	}
	set preDelay(time) {
		time = this.toSeconds(time);
		assertRange(time, 0);
		this._preDelay = time;
		this.generate();
	}

	/**
	 * Generate the Impulse Response. Returns a promise while the IR is being generated.
	 * @return Promise which returns this object.
	 */
	generate(): Promise<this> {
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
		this._convolver.disconnect();
		return this;
	}
}
