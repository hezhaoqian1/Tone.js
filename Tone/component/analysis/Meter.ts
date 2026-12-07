import { dbToGain, gainToDb } from "../../core/type/Conversions.js";
import { NormalRange } from "../../core/type/Units.js";
import { warn } from "../../core/util/Debug.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { MeterBase, MeterBaseOptions } from "./MeterBase.js";

export interface MeterOptions<ChannelCount extends number>
	extends MeterBaseOptions<ChannelCount> {
	smoothing: NormalRange;
	normalRange: boolean;
	channelCount: ChannelCount;
}

/**
 * Meter gets the [RMS](https://en.wikipedia.org/wiki/Root_mean_square)
 * of an input signal. It can also get the raw value of the input signal.
 * Setting `normalRange` to `true` will covert the output to a range of
 * 0-1. See an example using a graphical display
 * [here](https://tonejs.github.io/examples/meter).
 * @see {@link DCMeter}.
 *
 * @example
 * const meter = new Tone.Meter();
 * const mic = new Tone.UserMedia();
 * mic.open();
 * // connect mic to the meter
 * mic.connect(meter);
 * // the current level of the mic
 * setInterval(() => console.log(meter.getValue()), 100);
 * @category Component
 */
export class Meter<ChannelCount extends number = 1> extends MeterBase<
	MeterOptions<ChannelCount>,
	ChannelCount
> {
	readonly name: string = "Meter";

	/**
	 * If the output should be in decibels or normal range between 0-1. If `normalRange` is false,
	 * the output range will be the measured decibel value, otherwise the decibel value will be converted to
	 * the range of 0-1
	 */
	normalRange: boolean;

	/**
	 * A value from between 0 and 1 where 0 represents no time averaging with the last analysis frame.
	 */
	smoothing: number;

	/**
	 * The previous frame's value for each channel.
	 */
	private _rms: number[];

	/**
	 * @param smoothing The amount of smoothing applied between frames.
	 */
	constructor(smoothing?: NormalRange);
	constructor(options?: Partial<MeterOptions<ChannelCount>>);
	constructor() {
		const options = optionsFromArguments(Meter.getDefaults(), arguments, [
			"smoothing",
		]);
		super(options);

		this.smoothing = options.smoothing;
		this.normalRange = options.normalRange;
		this._rms = new Array(this.channels);
		this._rms.fill(0);
	}

	static getDefaults(): MeterOptions<1> {
		return Object.assign(MeterBase.getDefaults(), {
			smoothing: 0.8,
			normalRange: false,
			channelCount: 1 as const,
		});
	}

	/**
	 * Use {@link getValue} instead. For the previous getValue behavior, use DCMeter.
	 * @deprecated
	 */
	getLevel(): number | number[] {
		warn("'getLevel' has been changed to 'getValue'");
		return this.getValue();
	}

	/**
	 * Below this threshold, stop smoothing.
	 */
	private minValue = dbToGain(-100);

	/**
	 * Get the current value of the incoming signal.
	 * Output is in decibels when {@link normalRange} is `false`.
	 * If {@link channels} = 1, then the output is a single number
	 * representing the value of the input signal. When {@link channels} > 1,
	 * then each channel is returned as a value in a number array.
	 */
	getValue(): ChannelCount extends 1 ? number : number[] {
		const aValues = this._analyser.getValue();
		const channelValues =
			this.channels === 1
				? [aValues as Float32Array]
				: (aValues as Float32Array[]);
		const vals = channelValues.map((values, channel) => {
			const totalSquared = values.reduce(
				(total, current) => total + current * current,
				0
			);
			const rms = Math.sqrt(totalSquared / values.length);
			// the rms can only fall at the rate of the smoothing
			// but can jump up instantly
			const prev = Number.isFinite(this._rms[channel])
				? this._rms[channel]
				: 0;
			const smoothed = Math.max(rms, prev * this.smoothing);
			const value = smoothed < this.minValue ? 0 : smoothed;
			this._rms[channel] = Number.isFinite(smoothed) ? value : prev;
			return this.normalRange ? value : gainToDb(value);
		});
		if (this.channels === 1) {
			return vals[0] as ChannelCount extends 1 ? number : number[];
		} else {
			return vals as ChannelCount extends 1 ? number : number[];
		}
	}

	/**
	 * The number of channels of analysis.
	 */
	get channels(): ChannelCount {
		return this._analyser.channels;
	}

	dispose(): this {
		if (this.disposed) {
			return this;
		}
		super.dispose();
		if (!this._analyser.disposed) {
			this._analyser.dispose();
		}
		return this;
	}
}
