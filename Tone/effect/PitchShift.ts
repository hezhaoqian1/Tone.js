import { CrossFade } from "../component/channel/CrossFade.js";
import { Delay } from "../core/context/Delay.js";
import { Param } from "../core/context/Param.js";
import { intervalToFrequencyRatio } from "../core/type/Conversions.js";
import { Interval, Seconds, Time } from "../core/type/Units.js";
import { optionsFromArguments } from "../core/util/Defaults.js";
import { readOnly } from "../core/util/Interface.js";
import { Signal } from "../signal/Signal.js";
import { LFO } from "../source/oscillator/LFO.js";
import { FeedbackEffect, FeedbackEffectOptions } from "./FeedbackEffect.js";

const MAX_DELAY_TIME = 180;
const MAX_FLOAT32 = 3.4028234663852886e38;

export interface PitchShiftOptions extends FeedbackEffectOptions {
	pitch: Interval;
	windowSize: Seconds;
	delayTime: Time;
}

/**
 * PitchShift does near-realtime pitch shifting to the incoming signal.
 * The effect is achieved by speeding up or slowing down the delayTime
 * of a DelayNode using a sawtooth wave.
 * Algorithm found in [this pdf](http://dsp-book.narod.ru/soundproc.pdf).
 * Additional reference by [Miller Pucket](http://msp.ucsd.edu/techniques/v0.11/book-html/node115.html).
 * @category Effect
 */
export class PitchShift extends FeedbackEffect<PitchShiftOptions> {
	readonly name: string = "PitchShift";

	/**
	 * The pitch signal
	 */
	private _frequency: Signal<"frequency">;

	/**
	 * Uses two DelayNodes to cover up the jump in the sawtooth wave.
	 */
	private _delayA: Delay;

	/**
	 * The first LFO.
	 */
	private _lfoA: LFO;

	/**
	 * The second DelayNode
	 */
	private _delayB: Delay;

	/**
	 * The second LFO.
	 */
	private _lfoB: LFO;

	/**
	 * Cross fade quickly between the two delay lines to cover up the jump in the sawtooth wave
	 */
	private _crossFade: CrossFade;

	/**
	 * LFO which alternates between the two delay lines to cover up the disparity in the
	 * sawtooth wave.
	 */
	private _crossFadeLFO: LFO;

	/**
	 * The delay node
	 */
	private _feedbackDelay: Delay;

	/**
	 * The amount of delay on the input signal
	 */
	readonly delayTime: Param<"time">;

	/**
	 * Hold the current pitch
	 */
	private _pitch: Interval;

	/**
	 * Hold the current windowSize
	 */
	private _windowSize: Seconds;

	/**
	 * @param pitch The interval to transpose the incoming signal by.
	 */
	constructor(pitch?: Interval);
	constructor(options?: Partial<PitchShiftOptions>);
	constructor() {
		const options = optionsFromArguments(
			PitchShift.getDefaults(),
			arguments,
			["pitch"]
		);
		super(options);

		try {
			const windowSize = this._toValidWindowSize(options.windowSize);
			const { min, max, frequency } = this._getPitchParameters(
				options.pitch,
				windowSize
			);
			const maxDelay = Math.max(1, windowSize);
			this._pitch = options.pitch;
			this._windowSize = windowSize;

			this._frequency = new Signal({
				context: this.context,
				value: frequency,
			});
			this._delayA = new Delay({
				maxDelay,
				context: this.context,
			});
			this._lfoA = new LFO({
				context: this.context,
				min,
				max,
				type: "sawtooth",
				units: "time",
			}).connect(this._delayA.delayTime);
			this._delayB = new Delay({
				maxDelay,
				context: this.context,
			});
			this._lfoB = new LFO({
				context: this.context,
				min,
				max,
				type: "sawtooth",
				phase: 180,
				units: "time",
			}).connect(this._delayB.delayTime);
			this._crossFade = new CrossFade({ context: this.context });
			this._crossFadeLFO = new LFO({
				context: this.context,
				min: 0,
				max: 1,
				type: "triangle",
				phase: 90,
				units: "normalRange",
			}).connect(this._crossFade.fade);
			this._feedbackDelay = new Delay({
				delayTime: options.delayTime,
				context: this.context,
			});
			this.delayTime = this._feedbackDelay.delayTime;
			readOnly(this, "delayTime");

			// connect the two delay lines up
			this._delayA.connect(this._crossFade.a);
			this._delayB.connect(this._crossFade.b);
			// connect the frequency
			this._frequency.fan(
				this._lfoA.frequency,
				this._lfoB.frequency,
				this._crossFadeLFO.frequency
			);
			// route the input
			this.effectSend.fan(this._delayA, this._delayB);
			this._crossFade.chain(this._feedbackDelay, this.effectReturn);

			// start the LFOs at the same time
			this._onContextRunning(() => {
				const now = this.immediate();
				this._lfoA.start(now);
				this._lfoB.start(now);
				this._crossFadeLFO.start(now);
			});
		} catch (err) {
			this.dispose();
			throw err;
		}
	}

	static getDefaults(): PitchShiftOptions {
		return Object.assign(FeedbackEffect.getDefaults(), {
			pitch: 0,
			windowSize: 0.1,
			delayTime: 0,
			feedback: 0,
		});
	}

	/**
	 * Convert and validate a windowSize in seconds against the delay line limit.
	 */
	private _toValidWindowSize(
		size: Seconds,
		maxWindowSize?: Seconds
	): Seconds {
		const sizeSec = this.toSeconds(size);
		if (
			!Number.isFinite(sizeSec) ||
			sizeSec <= 0 ||
			(maxWindowSize !== undefined
				? sizeSec > maxWindowSize
				: sizeSec >= MAX_DELAY_TIME)
		) {
			throw new RangeError(
				maxWindowSize !== undefined
					? `windowSize must be within (0, ${maxWindowSize}], got: ${sizeSec}`
					: `windowSize must be within (0, ${MAX_DELAY_TIME}), got: ${sizeSec}`
			);
		}
		return sizeSec;
	}

	/**
	 * Compute the delay LFO range and modulation frequency for the given pitch and window size.
	 */
	private _getPitchParameters(
		interval: Interval,
		windowSize: Seconds
	): { min: Seconds; max: Seconds; frequency: number } {
		if (!Number.isFinite(interval)) {
			throw new RangeError(
				`pitch must be a finite number, got: ${interval}`
			);
		}
		const isNegative = interval < 0;
		const factor = isNegative
			? 1 - intervalToFrequencyRatio(interval)
			: intervalToFrequencyRatio(interval) - 1;
		const frequency = factor * (1.2 / windowSize);
		if (
			!Number.isFinite(frequency) ||
			frequency < 0 ||
			frequency > MAX_FLOAT32
		) {
			throw new RangeError(
				`Computed pitch modulation frequency must be within [0, ${MAX_FLOAT32}], got: ${frequency}`
			);
		}
		return isNegative
			? { min: 0, max: windowSize, frequency }
			: { min: windowSize, max: 0, frequency };
	}

	/**
	 * Apply validated pitch and window size parameters atomically.
	 */
	private _applyPitchParameters(
		interval: Interval,
		windowSize: Seconds
	): void {
		const { min, max, frequency } = this._getPitchParameters(
			interval,
			windowSize
		);
		this._lfoA.min = min;
		this._lfoA.max = max;
		this._lfoB.min = min;
		this._lfoB.max = max;
		this._frequency.value = frequency;
		this._pitch = interval;
		this._windowSize = windowSize;
	}

	/**
	 * Repitch the incoming signal by some interval (measured in semi-tones).
	 * @example
	 * const pitchShift = new Tone.PitchShift().toDestination();
	 * const osc = new Tone.Oscillator().connect(pitchShift).start().toDestination();
	 * pitchShift.pitch = -12; // down one octave
	 * pitchShift.pitch = 7; // up a fifth
	 */
	get pitch() {
		return this._pitch;
	}
	set pitch(interval) {
		this._applyPitchParameters(interval, this._windowSize);
	}

	/**
	 * The window size corresponds roughly to the sample length in a looping sampler.
	 * Smaller values are desirable for a less noticeable delay time of the pitch shifted
	 * signal, but larger values will result in smoother pitch shifting for larger intervals.
	 * A nominal range of 0.03 to 0.1 is recommended.
	 */
	get windowSize(): Seconds {
		return this._windowSize;
	}
	set windowSize(size) {
		const windowSize = this._toValidWindowSize(size, this._delayA.maxDelay);
		this._applyPitchParameters(this._pitch, windowSize);
	}

	dispose(): this {
		super.dispose();
		this._frequency?.dispose();
		this._delayA?.dispose();
		this._delayB?.dispose();
		this._lfoA?.dispose();
		this._lfoB?.dispose();
		this._crossFade?.dispose();
		this._crossFadeLFO?.dispose();
		this._feedbackDelay?.dispose();
		return this;
	}
}
