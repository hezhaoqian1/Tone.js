import { Gain } from "../../core/context/Gain.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../../core/context/ToneAudioNode.js";
import { Frequency, Positive } from "../../core/type/Units.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { readOnly, writable } from "../../core/util/Interface.js";
import { Signal } from "../../signal/Signal.js";
import { Filter } from "../filter/Filter.js";

interface MultibandSplitOptions extends ToneAudioNodeOptions {
	Q: Positive;
	lowFrequency: Frequency;
	highFrequency: Frequency;
}

/**
 * Split the incoming signal into three bands (low, mid, high)
 * with two crossover frequency controls.
 * ```
 *            +----------------------+
 *          +-> input < lowFrequency +------------------> low
 *          | +----------------------+
 *          |
 *          | +--------------------------------------+
 * input ---+-> lowFrequency < input < highFrequency +--> mid
 *          | +--------------------------------------+
 *          |
 *          | +-----------------------+
 *          +-> highFrequency < input +-----------------> high
 *            +-----------------------+
 * ```
 * @category Component
 */
export class MultibandSplit extends ToneAudioNode<MultibandSplitOptions> {
	readonly name: string = "MultibandSplit";

	/**
	 * the input
	 */
	readonly input: Gain;

	/**
	 * no output node, use either low, mid or high outputs
	 */
	readonly output = undefined;

	/**
	 * The low band.
	 */
	readonly low: Filter;

	/**
	 * the lower filter of the mid band
	 */
	private _lowMidFilter: Filter;

	/**
	 * The mid band output.
	 */
	readonly mid: Filter;

	/**
	 * The high band output.
	 */
	readonly high: Filter;

	/**
	 * The low/mid crossover frequency.
	 */
	readonly lowFrequency: Signal<"frequency">;

	/**
	 * The mid/high crossover frequency.
	 */
	readonly highFrequency: Signal<"frequency">;

	protected _internalChannels: Filter[];

	/**
	 * The Q or Quality of the filter
	 */
	readonly Q: Signal<"positive">;

	/**
	 * @param lowFrequency the low/mid crossover frequency
	 * @param highFrequency the mid/high crossover frequency
	 */
	constructor(lowFrequency?: Frequency, highFrequency?: Frequency);
	constructor(options?: Partial<MultibandSplitOptions>);
	constructor() {
		const options = optionsFromArguments(
			MultibandSplit.getDefaults(),
			arguments,
			["lowFrequency", "highFrequency"]
		);
		super(options);

		let input: Gain | undefined;
		let low: Filter | undefined;
		let lowMidFilter: Filter | undefined;
		let mid: Filter | undefined;
		let high: Filter | undefined;
		let lowFrequency: Signal<"frequency"> | undefined;
		let highFrequency: Signal<"frequency"> | undefined;
		let Q: Signal<"positive"> | undefined;
		try {
			input = new Gain({ context: this.context });
			low = new Filter({
				context: this.context,
				frequency: 0,
				type: "lowpass",
			});
			lowMidFilter = new Filter({
				context: this.context,
				frequency: 0,
				type: "highpass",
			});
			mid = new Filter({
				context: this.context,
				frequency: 0,
				type: "lowpass",
			});
			high = new Filter({
				context: this.context,
				frequency: 0,
				type: "highpass",
			});
			lowFrequency = new Signal({
				context: this.context,
				units: "frequency",
				value: options.lowFrequency,
			});
			highFrequency = new Signal({
				context: this.context,
				units: "frequency",
				value: options.highFrequency,
			});
			Q = new Signal({
				context: this.context,
				units: "positive",
				value: options.Q,
			});

			input.fan(low, high);
			input.chain(lowMidFilter, mid);
			// the frequency control signal
			lowFrequency.fan(low.frequency, lowMidFilter.frequency);
			highFrequency.fan(mid.frequency, high.frequency);
			// the Q value
			Q.connect(low.Q);
			Q.connect(lowMidFilter.Q);
			Q.connect(mid.Q);
			Q.connect(high.Q);
		} catch (err) {
			lowFrequency?.dispose();
			highFrequency?.dispose();
			Q?.dispose();
			low?.dispose();
			lowMidFilter?.dispose();
			mid?.dispose();
			high?.dispose();
			input?.dispose();
			super.dispose();
			throw err;
		}

		this.input = input;
		this.low = low;
		this._lowMidFilter = lowMidFilter;
		this.mid = mid;
		this.high = high;
		this.lowFrequency = lowFrequency;
		this.highFrequency = highFrequency;
		this.Q = Q;
		this._internalChannels = [this.low, this.mid, this.high];

		readOnly(this, ["high", "mid", "low", "highFrequency", "lowFrequency"]);
	}

	static getDefaults(): MultibandSplitOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			Q: 1,
			highFrequency: 2500,
			lowFrequency: 400,
		});
	}

	/**
	 * Clean up.
	 */
	dispose(): this {
		super.dispose();
		writable(this, ["high", "mid", "low", "highFrequency", "lowFrequency"]);
		this.low.dispose();
		this._lowMidFilter.dispose();
		this.mid.dispose();
		this.high.dispose();
		this.lowFrequency.dispose();
		this.highFrequency.dispose();
		this.Q.dispose();
		return this;
	}
}
