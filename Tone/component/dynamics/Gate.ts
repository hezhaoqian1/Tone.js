import { Gain } from "../../core/context/Gain.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../../core/context/ToneAudioNode.js";
import { dbToGain, gainToDb } from "../../core/type/Conversions.js";
import { Decibels, Time } from "../../core/type/Units.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { GreaterThan } from "../../signal/GreaterThan.js";
import { Follower } from "../analysis/Follower.js";

export interface GateOptions extends ToneAudioNodeOptions {
	threshold: Decibels;
	smoothing: Time;
}

/**
 * Gate only passes a signal through when the incoming
 * signal exceeds a specified threshold. It uses {@link Follower} to follow the ampltiude
 * of the incoming signal and compares it to the {@link threshold} value using {@link GreaterThan}.
 *
 * @example
 * const gate = new Tone.Gate(-30, 0.2).toDestination();
 * const mic = new Tone.UserMedia().connect(gate);
 * // the gate will only pass through the incoming
 * // signal when it's louder than -30db
 * @category Component
 */
export class Gate extends ToneAudioNode<GateOptions> {
	readonly name: string = "Gate";

	readonly input: ToneAudioNode;
	readonly output: ToneAudioNode;

	/**
	 * Follow the incoming signal
	 */
	private _follower: Follower;

	/**
	 * Test if it's greater than the threshold
	 */
	private _gt: GreaterThan;

	/**
	 * Gate the incoming signal when it does not exceed the threshold
	 */
	private _gate: Gain;

	/**
	 * @param threshold The threshold above which the gate will open.
	 * @param smoothing The follower's smoothing time
	 */
	constructor(threshold?: Decibels, smoothing?: Time);
	constructor(options?: Partial<GateOptions>);
	constructor() {
		const options = optionsFromArguments(Gate.getDefaults(), arguments, [
			"threshold",
			"smoothing",
		]);
		super(options);

		let follower: Follower | undefined;
		let gt: GreaterThan | undefined;
		let input: Gain | undefined;
		let gate: Gain | undefined;
		try {
			follower = new Follower({
				context: this.context,
				smoothing: options.smoothing,
			});
			gt = new GreaterThan({
				context: this.context,
				value: dbToGain(options.threshold),
			});
			input = new Gain({ context: this.context });
			gate = new Gain({ context: this.context, gain: 0 });

			this._follower = follower;
			this._gt = gt;
			this.input = input;
			this._gate = this.output = gate;

			// connections
			this.input.connect(this._gate);
			// the control signal
			this.input.chain(this._follower, this._gt);
			// defer wiring the comparator into gain until the context is running so
			// WaveShaper clamping curves are applied before audio resumes
			this._onContextRunning(() => {
				if (!this.disposed) {
					this._gt.connect(this._gate.gain);
				}
			});
		} catch (error) {
			super.dispose();
			input?.dispose();
			follower?.dispose();
			gt?.dispose();
			gate?.dispose();
			throw error;
		}
	}

	static getDefaults(): GateOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			smoothing: 0.1,
			threshold: -40,
		});
	}

	/**
	 * The threshold of the gate in decibels
	 */
	get threshold(): Decibels {
		return gainToDb(this._gt.value);
	}
	set threshold(thresh) {
		this._gt.value = dbToGain(thresh);
	}

	/**
	 * The attack/decay speed of the gate.
	 * @see {@link Follower.smoothing}
	 */
	get smoothing(): Time {
		return this._follower.smoothing;
	}
	set smoothing(smoothingTime) {
		this._follower.smoothing = smoothingTime;
	}

	dispose(): this {
		super.dispose();
		this.input.dispose();
		this._follower.dispose();
		this._gt.dispose();
		this._gate.dispose();
		return this;
	}
}
