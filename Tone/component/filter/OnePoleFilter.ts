import { Gain } from "../../core/context/Gain.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../../core/context/ToneAudioNode.js";
import { Frequency } from "../../core/type/Units.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";

export type OnePoleFilterType = "highpass" | "lowpass";

export interface OnePoleFilterOptions extends ToneAudioNodeOptions {
	frequency: Frequency;
	type: OnePoleFilterType;
}

/**
 * A one pole filter with 6db-per-octave rolloff. Either "highpass" or "lowpass".
 * Note that changing the type or frequency may result in a discontinuity which
 * can sound like a click or pop.
 * References:
 * * http://www.earlevel.com/main/2012/12/15/a-one-pole-filter/
 * * http://www.dspguide.com/ch19/2.htm
 * * https://github.com/vitaliy-bobrov/js-rocks/blob/master/src/app/audio/effects/one-pole-filters.ts
 * @category Component
 */
export class OnePoleFilter extends ToneAudioNode<OnePoleFilterOptions> {
	readonly name: string = "OnePoleFilter";

	/**
	 * Hold the current frequency
	 */
	private _frequency: Frequency;

	/**
	 * Hold the current computed frequency in hertz
	 */
	private _computedFrequency: number;

	/**
	 * the current one pole type
	 */
	private _type: OnePoleFilterType;

	/**
	 * the current one pole filter
	 */
	private _filter!: IIRFilterNode;

	readonly input: Gain;
	readonly output: Gain;

	/**
	 * @param frequency The frequency
	 * @param type The  filter type, either "lowpass" or "highpass"
	 */
	constructor(frequency?: Frequency, type?: OnePoleFilterType);
	constructor(options?: Partial<OnePoleFilterOptions>);
	constructor() {
		const options = optionsFromArguments(
			OnePoleFilter.getDefaults(),
			arguments,
			["frequency", "type"]
		);
		super(options);

		try {
			const computedFrequency = this._toValidFrequency(options.frequency);
			this._frequency = options.frequency;
			this._computedFrequency = computedFrequency;
			this._type = options.type;
			this.input = new Gain({ context: this.context });
			this.output = new Gain({ context: this.context });
			this._createFilter();
		} catch (e) {
			super.dispose();
			throw e;
		}
	}

	static getDefaults(): OnePoleFilterOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			frequency: 880,
			type: "lowpass" as OnePoleFilterType,
		});
	}

	/**
	 * Convert and validate a frequency in hertz
	 */
	private _toValidFrequency(frequency: Frequency): number {
		const freq = this.toFrequency(frequency);
		if (!Number.isFinite(freq) || freq <= 0) {
			throw new RangeError(
				`Frequency must be a finite positive number, got: ${freq}`
			);
		}
		const t = 1 / (2 * Math.PI * freq);
		const a0 =
			this.context.sampleRate > 0 ? 1 / (t * this.context.sampleRate) : 1;
		if (!Number.isFinite(t) || t <= 0 || !Number.isFinite(a0) || a0 <= 0) {
			throw new RangeError(
				`Frequency must produce finite positive filter coefficients, got: ${freq}`
			);
		}
		return freq;
	}

	/**
	 * Create a filter and dispose the old one
	 */
	private _createFilter(
		frequency = this._computedFrequency,
		type = this._type
	) {
		const oldFilter = this._filter;
		const t = 1 / (2 * Math.PI * frequency);
		let newFilter: IIRFilterNode;
		if (type === "lowpass") {
			const a0 = 1 / (t * this.context.sampleRate);
			const b1 = a0 - 1;
			newFilter = this.context.createIIRFilter([a0, 0], [1, b1]);
		} else {
			const b1 = 1 / (t * this.context.sampleRate) - 1;
			newFilter = this.context.createIIRFilter([1, -1], [1, b1]);
		}

		this.input.chain(newFilter, this.output);
		this._filter = newFilter;
		if (oldFilter) {
			this.input.disconnect(oldFilter);
			oldFilter.disconnect();
		}
	}

	/**
	 * The frequency value.
	 */
	get frequency(): Frequency {
		return this._frequency;
	}
	set frequency(fq) {
		if (this.disposed) {
			return;
		}
		const computedFreq = this._toValidFrequency(fq);
		if (computedFreq !== this._computedFrequency) {
			this._createFilter(computedFreq, this._type);
			this._computedFrequency = computedFreq;
		}
		this._frequency = fq;
	}

	/**
	 * The OnePole Filter type, either "highpass" or "lowpass"
	 */
	get type(): OnePoleFilterType {
		return this._type;
	}
	set type(t) {
		if (this.disposed || t === this._type) {
			return;
		}
		this._createFilter(this._computedFrequency, t);
		this._type = t;
	}

	/**
	 * Get the frequency response curve. This curve represents how the filter
	 * responses to frequencies between 20hz-20khz.
	 * @param  len The number of values to return
	 * @return The frequency response curve between 20-20kHz
	 */
	getFrequencyResponse(len = 128): Float32Array {
		const freqValues = new Float32Array(len);
		if (freqValues.length === 0) {
			return freqValues;
		}
		const maxIndex = freqValues.length - 1;
		for (let i = 0; i < freqValues.length; i++) {
			const norm = Math.pow(maxIndex > 0 ? i / maxIndex : 0, 2);
			const freq = norm * (20000 - 20) + 20;
			freqValues[i] = freq;
		}
		const magValues = new Float32Array(freqValues.length);
		const phaseValues = new Float32Array(freqValues.length);
		this._filter.getFrequencyResponse(freqValues, magValues, phaseValues);
		return magValues;
	}

	dispose(): this {
		super.dispose();
		this.input.dispose();
		this.output.dispose();
		this._filter.disconnect();
		return this;
	}
}
