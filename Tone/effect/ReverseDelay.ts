import { Gain } from "../core/context/Gain.js";
import { Param } from "../core/context/Param.js";
import { connectSeries } from "../core/context/ToneAudioNode.js";
import { NormalRange, Seconds, Time } from "../core/type/Units.js";
import { assertRange } from "../core/util/Debug.js";
import { optionsFromArguments } from "../core/util/Defaults.js";
import {
	ToneAudioWorklet,
	ToneAudioWorkletOptions,
} from "../core/worklet/ToneAudioWorklet.js";
import { EffectOptions } from "./Effect.js";
import { Effect } from "./Effect.js";
import { workletName } from "./ReverseDelay.worklet.js";

export interface ReverseDelayOptions extends EffectOptions {
	delayTime: Time;
	feedback: NormalRange;
}

const MAX_FEEDBACK = 0.9999;

/**
 * A feedback delay effect that plays the echos in reverse.
 * Algorithm and gain function found in [this pdf](https://ccrma.stanford.edu/~jingjiez/portfolio/echoing-harmonics/pdfs/A%20Pitch%20Shifting%20Reverse%20Echo%20Audio%20Effect.pdf)
 *
 * @example
 * const reverse = new Tone.ReverseDelay(1.5, 0.75).toDestination();
 * const synth = new Tone.Synth().connect(reverse);
 * synth.triggerAttackRelease("C4", "2n");
 * @category Effect
 */
export class ReverseDelay extends Effect<ReverseDelayOptions> {
	readonly name: string = "ReverseDelay";

	/**
	 * The node that does the reverse delay effect.
	 */
	private _reverseDelayWorklet: ReverseDelayWorklet;

	/**
	 * Previous worklets currently fading out, mapped to their scheduled cleanup timeout IDs.
	 */
	private _fadingWorklets: Map<ReverseDelayWorklet, number> = new Map();

	/**
	 * @param delayTime The amount of time the incoming signal will be delayed and reversed.
	 * @param feedback The amount of signal which is fed back through the delay.
	 */
	constructor(delayTime?: Time, feedback?: NormalRange);
	constructor(options?: Partial<ReverseDelayOptions>);
	constructor() {
		const options = optionsFromArguments(
			ReverseDelay.getDefaults(),
			arguments,
			["delayTime", "feedback"]
		);
		super(options);

		try {
			this._reverseDelayWorklet = this._connectWorklet(
				this._toValidDelayTime(options.delayTime),
				options.feedback
			);
		} catch (err) {
			super.dispose();
			throw err;
		}
	}

	private _toValidDelayTime(delayTime: Time): Seconds {
		const delaySec = this.toSeconds(delayTime);
		if (
			!Number.isFinite(delaySec) ||
			delaySec < 0 ||
			!Number.isFinite(delaySec * this.context.sampleRate * 2)
		) {
			throw new RangeError(
				`delayTime must be a finite non-negative number of seconds, got: ${delaySec}`
			);
		}
		return delaySec === 0 ? 0 : delaySec;
	}

	private _connectWorklet(
		delayTime: Seconds,
		feedback: NormalRange
	): ReverseDelayWorklet {
		const worklet = new ReverseDelayWorklet({
			context: this.context,
			delayTime,
			feedback,
		});
		try {
			this.connectEffect(worklet);
		} catch (err) {
			this._cleanupWorklet(worklet);
			throw err;
		}

		return worklet;
	}

	private _cleanupWorklet(worklet: ReverseDelayWorklet): void {
		const idx = this._internalChannels.indexOf(worklet);
		if (idx !== -1) {
			this._internalChannels.splice(idx, 1);
		}
		if (!this.effectSend.disposed) {
			try {
				this.effectSend.disconnect(worklet);
			} catch {
				// ignore if already disconnected
			}
		}
		if (!worklet.disposed) {
			worklet.dispose();
		}
	}

	/**
	 * The amount of time the incoming signal is delayed and reversed
	 */
	get delayTime(): Time {
		return this._reverseDelayWorklet.delayTime;
	}

	set delayTime(delayTime) {
		if (this.disposed) {
			return;
		}
		const delaySec = this._toValidDelayTime(delayTime);
		const prev = this._reverseDelayWorklet;
		const next = this._connectWorklet(delaySec, this.feedback);

		// Prevent sudden stop when disposing previous worklet
		const fadeTime = delaySec;
		try {
			prev.output.gain.linearRampTo(0, fadeTime);
			const cleanupDelay =
				fadeTime +
				(this.context.lookAhead > 0
					? this.context.lookAhead + this.blockTime
					: 0);
			const timeoutId = this.context.setTimeout(() => {
				this._fadingWorklets.delete(prev);
				this._cleanupWorklet(prev);
			}, cleanupDelay);
			this._fadingWorklets.set(prev, timeoutId);
		} catch (err) {
			this._cleanupWorklet(next);
			throw err;
		}
		this._reverseDelayWorklet = next;
	}

	/**
	 * The amount of signal which is fed back through the delay.
	 */
	get feedback(): NormalRange {
		return this._reverseDelayWorklet.feedback.value;
	}

	set feedback(feedback) {
		if (this.disposed) {
			return;
		}
		assertRange(feedback, 0, MAX_FEEDBACK);
		this._reverseDelayWorklet.set({ feedback });
	}

	static getDefaults(): ReverseDelayOptions {
		return Object.assign(Effect.getDefaults(), {
			wet: 0.5,
			delayTime: 1,
			feedback: 0.5,
		});
	}

	dispose(): this {
		if (this.disposed) {
			return this;
		}
		const fadingWorklets = Array.from(this._fadingWorklets.entries());
		this._fadingWorklets.clear();
		for (const [worklet, timeoutId] of fadingWorklets) {
			this.context.clearTimeout(timeoutId);
			this._cleanupWorklet(worklet);
		}
		super.dispose();
		if (this._reverseDelayWorklet && !this._reverseDelayWorklet.disposed) {
			this._reverseDelayWorklet.dispose();
		}
		return this;
	}
}

export interface ReverseDelayWorkletOptions extends ToneAudioWorkletOptions {
	delayTime: Seconds;
	feedback: NormalRange;
}

/**
 * Internal class which creates an AudioWorklet to reverse the delay signal
 */
class ReverseDelayWorklet extends ToneAudioWorklet<ReverseDelayWorkletOptions> {
	readonly name: string = "ReverseDelayWorklet";

	readonly input: Gain;
	readonly output: Gain;

	readonly delayTime: Seconds;
	readonly feedback: Param<"normalRange">;

	constructor(options?: Partial<ReverseDelayOptions>);
	constructor() {
		const options = optionsFromArguments(
			ReverseDelayWorklet.getDefaults(),
			arguments,
			["delayTime", "feedback"]
		);

		super({
			...options,
			workletOptions: {
				processorOptions: {
					delayTime: options.delayTime,
				},
			},
		});

		try {
			this.input = new Gain({ context: this.context });
			this.output = new Gain({ context: this.context });

			this.delayTime = options.delayTime;
			this.feedback = new Param<"normalRange">({
				context: this.context,
				units: "normalRange",
				param: this._dummyParam,
				swappable: true,
				minValue: 0,
				maxValue: MAX_FEEDBACK,
			});
			assertRange(options.feedback, 0, MAX_FEEDBACK);
			this.feedback.setValueAtTime(options.feedback, 0);
		} catch (err) {
			this.dispose();
			throw err;
		}
	}

	static getDefaults(): ReverseDelayWorkletOptions {
		return Object.assign(ToneAudioWorklet.getDefaults(), {
			delayTime: 1,
			feedback: 0.5,
		});
	}

	protected _audioWorkletName(): string {
		return workletName;
	}

	onReady(node: AudioWorkletNode): void {
		connectSeries(this.input, node, this.output);
		const feedback = node.parameters.get("feedback") as AudioParam;
		this.feedback.setParam(feedback);
	}

	dispose(): this {
		if (this.disposed) {
			return this;
		}
		super.dispose();
		if (this.input && !this.input.disposed) {
			this.input.dispose();
		}
		if (this.output && !this.output.disposed) {
			this.output.dispose();
		}
		if (this.feedback && !this.feedback.disposed) {
			this.feedback.dispose();
		}
		return this;
	}
}
