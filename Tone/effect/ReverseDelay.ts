import { Gain } from "../core/context/Gain.js";
import { Param } from "../core/context/Param.js";
import { connectSeries } from "../core/context/ToneAudioNode.js";
import { NormalRange, Seconds, Time } from "../core/type/Units.js";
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

		this._reverseDelayWorklet = this._connectWorklet(
			options.delayTime,
			options.feedback
		);
	}

	private _connectWorklet(
		delayTime: Time,
		feedback: NormalRange
	): ReverseDelayWorklet {
		const worklet = new ReverseDelayWorklet({
			context: this.context,
			delayTime: this.toSeconds(delayTime),
			feedback,
		});
		this.connectEffect(worklet);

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
		const prev = this._reverseDelayWorklet;
		this._reverseDelayWorklet = this._connectWorklet(
			delayTime,
			this.feedback
		);

		// Prevent sudden stop when disposing previous worklet
		const fadeTime = this.toSeconds(this.delayTime);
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
		if (!this._reverseDelayWorklet.disposed) {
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

		this.input = new Gain({ context: this.context });
		this.output = new Gain({ context: this.context });

		this.delayTime = options.delayTime;
		this.feedback = new Param<"normalRange">({
			context: this.context,
			value: options.feedback,
			units: "normalRange",
			param: this._dummyParam,
			swappable: true,
			minValue: 0,
			maxValue: 0.9999,
		});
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
		super.dispose();
		this.input.dispose();
		this.output.dispose();
		this.feedback.dispose();
		return this;
	}
}
