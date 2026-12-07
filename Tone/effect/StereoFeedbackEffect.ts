import { Merge } from "../component/channel/Merge.js";
import { Split } from "../component/channel/Split.js";
import { Gain } from "../core/context/Gain.js";
import { NormalRange } from "../core/type/Units.js";
import { readOnly } from "../core/util/Interface.js";
import { Signal } from "../signal/Signal.js";
import { StereoEffect, StereoEffectOptions } from "./StereoEffect.js";

export interface StereoFeedbackEffectOptions extends StereoEffectOptions {
	feedback: NormalRange;
}

/**
 * Base class for stereo feedback effects where the effectReturn is fed back into the same channel.
 */
export class StereoFeedbackEffect<
	Options extends StereoFeedbackEffectOptions,
> extends StereoEffect<Options> {
	/**
	 * The amount of feedback from the output
	 * back into the input of the effect (routed
	 * across left and right channels).
	 */
	readonly feedback: Signal<"normalRange">;

	/**
	 * the left side feedback
	 */
	protected _feedbackL: Gain;

	/**
	 * the right side feedback
	 */
	protected _feedbackR: Gain;

	/**
	 * Split the channels for feedback
	 */
	protected _feedbackSplit: Split;

	/**
	 * Merge the channels for feedback
	 */
	protected _feedbackMerge: Merge;

	constructor(options: StereoFeedbackEffectOptions) {
		super(options);

		let feedback: Signal<"normalRange"> | undefined;
		let feedbackL: Gain | undefined;
		let feedbackR: Gain | undefined;
		let feedbackSplit: Split | undefined;
		let feedbackMerge: Merge | undefined;
		try {
			feedback = new Signal({
				context: this.context,
				value: options.feedback,
				units: "normalRange",
			});
			feedbackL = new Gain({ context: this.context });
			feedbackR = new Gain({ context: this.context });

			feedbackSplit = new Split({ context: this.context, channels: 2 });
			feedbackMerge = new Merge({ context: this.context, channels: 2 });

			this._merge.connect(feedbackSplit);
			feedbackMerge.connect(this._split);

			// the left output connected to the left input
			feedbackSplit.connect(feedbackL, 0, 0);
			feedbackL.connect(feedbackMerge, 0, 0);

			// the right output connected to the right input
			feedbackSplit.connect(feedbackR, 1, 0);
			feedbackR.connect(feedbackMerge, 0, 1);

			// the feedback control
			feedback.fan(feedbackL.gain, feedbackR.gain);
		} catch (err) {
			feedback?.dispose();
			feedbackL?.dispose();
			feedbackR?.dispose();
			feedbackSplit?.dispose();
			feedbackMerge?.dispose();
			super.dispose();
			throw err;
		}

		this.feedback = feedback;
		this._feedbackL = feedbackL;
		this._feedbackR = feedbackR;
		this._feedbackSplit = feedbackSplit;
		this._feedbackMerge = feedbackMerge;
		readOnly(this, ["feedback"]);
	}

	static getDefaults(): StereoFeedbackEffectOptions {
		return Object.assign(StereoEffect.getDefaults(), {
			feedback: 0.5,
		});
	}

	dispose(): this {
		super.dispose();
		this.feedback.dispose();
		this._feedbackL.dispose();
		this._feedbackR.dispose();
		this._feedbackSplit.dispose();
		this._feedbackMerge.dispose();
		return this;
	}
}
