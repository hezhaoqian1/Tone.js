import { BaseContext } from "../../core/context/BaseContext.js";
import { Gain } from "../../core/context/Gain.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../../core/context/ToneAudioNode.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";

export interface SoloOptions extends ToneAudioNodeOptions {
	solo: boolean;
}

/**
 * Solo lets you isolate a specific audio stream. When an instance is set to `solo=true`,
 * it will mute all other instances of Solo.
 * @example
 * const soloA = new Tone.Solo().toDestination();
 * const oscA = new Tone.Oscillator("C4", "sawtooth").connect(soloA);
 * const soloB = new Tone.Solo().toDestination();
 * const oscB = new Tone.Oscillator("E4", "square").connect(soloB);
 * soloA.solo = true;
 * // no audio will pass through soloB
 * @category Component
 */
export class Solo extends ToneAudioNode<SoloOptions> {
	readonly name: string = "Solo";

	readonly input: Gain;
	readonly output: Gain;

	/**
	 * @param solo If the connection should be initially solo'ed.
	 */
	constructor(solo?: boolean);
	constructor(options?: Partial<SoloOptions>);
	constructor() {
		const options = optionsFromArguments(Solo.getDefaults(), arguments, [
			"solo",
		]);
		super(options);

		const initiallyMuted = !options.solo && !this._noSolos();
		this.input = this.output = new Gain({
			context: this.context,
			gain: initiallyMuted ? 0 : 1,
		});

		let allSolos = Solo._allSolos.get(this.context);
		if (!allSolos) {
			allSolos = new Set();
			Solo._allSolos.set(this.context, allSolos);
		}
		allSolos.add(this);

		// set initially
		if (options.solo) {
			this._addSolo();
			const immediate = this.immediate();
			allSolos.forEach((instance) => {
				if (instance !== this && !instance._isSoloed()) {
					instance.input.gain.cancelScheduledValues(immediate);
					instance.input.gain.setValueAtTime(0, immediate);
				}
			});
		}
	}

	static getDefaults(): SoloOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			solo: false,
		});
	}

	/**
	 * Hold all of the solo'ed tracks belonging to a specific context
	 */
	private static _allSolos: WeakMap<BaseContext, Set<Solo>> = new WeakMap();

	/**
	 * Hold the currently solo'ed instance(s)
	 */
	private static _soloed: WeakMap<BaseContext, Set<Solo>> = new WeakMap();

	/**
	 * Isolates this instance and mutes all other instances of Solo.
	 * Only one instance can be soloed at a time. A soloed
	 * instance will report `solo=false` when another instance is soloed.
	 */
	get solo(): boolean {
		return this._isSoloed();
	}
	set solo(solo) {
		if (this.disposed) {
			return;
		}
		if (solo) {
			this._addSolo();
		} else {
			this._removeSolo();
		}
		Solo._allSolos
			.get(this.context)
			?.forEach((instance) => instance._updateSolo());
	}

	/**
	 * If the current instance is muted, i.e. another instance is soloed
	 */
	get muted(): boolean {
		return this.input.gain.value === 0;
	}

	/**
	 * Add this to the soloed set
	 */
	private _addSolo(): void {
		let soloed = Solo._soloed.get(this.context);
		if (!soloed) {
			soloed = new Set();
			Solo._soloed.set(this.context, soloed);
		}
		soloed.add(this);
	}

	/**
	 * Remove this from the soloed set
	 */
	private _removeSolo(): void {
		const soloed = Solo._soloed.get(this.context);
		if (soloed) {
			soloed.delete(this);
			if (soloed.size === 0) {
				Solo._soloed.delete(this.context);
			}
		}
	}

	/**
	 * Is this on the soloed set
	 */
	private _isSoloed(): boolean {
		const soloed = Solo._soloed.get(this.context);
		return soloed !== undefined && soloed.has(this);
	}

	/**
	 * Returns true if no one is soloed
	 */
	private _noSolos(): boolean {
		const soloed = Solo._soloed.get(this.context);
		return soloed === undefined || soloed.size === 0;
	}

	/**
	 * Solo the current instance and unsolo all other instances.
	 */
	private _updateSolo(): void {
		if (this._isSoloed()) {
			this.input.gain.value = 1;
		} else if (this._noSolos()) {
			// no one is soloed
			this.input.gain.value = 1;
		} else {
			this.input.gain.value = 0;
		}
	}

	dispose(): this {
		super.dispose();
		const allSolos = Solo._allSolos.get(this.context);
		if (allSolos) {
			allSolos.delete(this);
			if (allSolos.size === 0) {
				Solo._allSolos.delete(this.context);
			}
		}
		const wasSoloed = this._isSoloed();
		this._removeSolo();
		if (wasSoloed && allSolos && allSolos.size > 0) {
			allSolos.forEach((instance) => instance._updateSolo());
		}
		return this;
	}
}
