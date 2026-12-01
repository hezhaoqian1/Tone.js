import { Gain } from "../../core/context/Gain.js";
import { Param } from "../../core/context/Param.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../../core/context/ToneAudioNode.js";
import { dbToGain } from "../../core/type/Conversions.js";
import { Decibels } from "../../core/type/Units.js";
import { assertRange } from "../../core/util/Debug.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { readOnly, RecursivePartial } from "../../core/util/Interface.js";
import { isDefined } from "../../core/util/TypeCheck.js";

interface VolumeOptions extends ToneAudioNodeOptions {
	volume: Decibels;
	mute: boolean;
}

/**
 * Volume is a simple volume node, useful for creating a volume fader.
 *
 * @example
 * const vol = new Tone.Volume(-12).toDestination();
 * const osc = new Tone.Oscillator().connect(vol).start();
 * @category Component
 */
export class Volume extends ToneAudioNode<VolumeOptions> {
	readonly name: string = "Volume";

	/**
	 * the output node
	 */
	output: Gain<"decibels">;

	/**
	 * Input and output are the same
	 */
	input: Gain<"decibels">;

	/**
	 * The unmuted volume
	 */
	private _unmutedVolume: Decibels;

	/**
	 * The volume control in decibels.
	 * @example
	 * const vol = new Tone.Volume().toDestination();
	 * const osc = new Tone.Oscillator().connect(vol).start();
	 * vol.volume.value = -20;
	 */
	volume: Param<"decibels">;

	/**
	 * @param volume the initial volume in decibels
	 */
	constructor(volume?: Decibels);
	constructor(options?: Partial<VolumeOptions>);
	constructor() {
		const options = optionsFromArguments(Volume.getDefaults(), arguments, [
			"volume",
		]);
		super(options);

		this.input = this.output = new Gain({
			context: this.context,
			gain: options.mute ? -Infinity : options.volume,
			units: "decibels",
		});
		this.volume = this.output.gain;
		readOnly(this, "volume");
		if (options.mute) {
			try {
				this._assertVolumeRange(options.volume);
			} catch (err) {
				this.input.dispose();
				this.volume.dispose();
				throw err;
			}
		}
		this._unmutedVolume = options.volume;
	}

	/**
	 * Validate a decibel volume in linear gain space against this node's AudioParam bounds.
	 */
	private _assertVolumeRange(volume: Decibels): void {
		assertRange(
			dbToGain(volume),
			this.volume.minValue === -Infinity
				? 0
				: dbToGain(this.volume.minValue),
			this.volume.maxValue
		);
	}

	static getDefaults(): VolumeOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			mute: false,
			volume: 0,
		});
	}

	/**
	 * Mute the output.
	 * @example
	 * const vol = new Tone.Volume(-12).toDestination();
	 * const osc = new Tone.Oscillator().connect(vol).start();
	 * // mute the output
	 * vol.mute = true;
	 */
	get mute(): boolean {
		return this.volume.value === -Infinity;
	}
	set mute(mute: boolean) {
		if (!this.mute && mute) {
			this._unmutedVolume = this.volume.value;
			// maybe it should ramp here?
			this.volume.value = -Infinity;
		} else if (this.mute && !mute) {
			this.volume.value = this._unmutedVolume;
		}
	}

	/**
	 * Set multiple properties atomically so `mute` always takes precedence over `volume`
	 * regardless of property iteration order, without transient AudioParam writes while muted.
	 */
	set(props: RecursivePartial<VolumeOptions>): this {
		if (isDefined(props.mute)) {
			const { mute, volume, ...rest } = props;
			if (isDefined(volume)) {
				this._assertVolumeRange(volume);
			}
			super.set(rest as RecursivePartial<VolumeOptions>);
			if (mute) {
				if (isDefined(volume) && volume !== -Infinity) {
					this._unmutedVolume = volume;
				} else if (!this.mute) {
					this._unmutedVolume = this.volume.value;
				}
				if (!this.mute) {
					this.volume.value = -Infinity;
				}
			} else if (isDefined(volume)) {
				if (this.volume.value !== volume) {
					this.volume.value = volume;
				}
			} else {
				this.mute = false;
			}
		} else {
			super.set(props);
		}
		return this;
	}

	/**
	 * clean up
	 */
	dispose(): this {
		super.dispose();
		this.input.dispose();
		this.volume.dispose();
		return this;
	}
}
