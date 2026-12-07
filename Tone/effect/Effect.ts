import { CrossFade } from "../component/channel/CrossFade.js";
import { Gain } from "../core/context/Gain.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../core/context/ToneAudioNode.js";
import { NormalRange } from "../core/type/Units.js";
import { readOnly } from "../core/util/Interface.js";
import { Signal } from "../signal/Signal.js";

export interface EffectOptions extends ToneAudioNodeOptions {
	wet: NormalRange;
}
/**
 * Effect is the base class for effects. Connect the effect between
 * the effectSend and effectReturn GainNodes, then control the amount of
 * effect which goes to the output using the wet control.
 */
export abstract class Effect<
	Options extends EffectOptions,
> extends ToneAudioNode<Options> {
	readonly name: string = "Effect";

	/**
	 * the drywet knob to control the amount of effect
	 */
	private _dryWet: CrossFade;

	/**
	 * The wet control is how much of the effected
	 * will pass through to the output. 1 = 100% effected
	 * signal, 0 = 100% dry signal.
	 */
	wet: Signal<"normalRange">;

	/**
	 * connect the effectSend to the input of the effect
	 */
	protected effectSend: Gain;

	/**
	 * connect the output of the effect to the effectReturn
	 */
	protected effectReturn: Gain;

	/**
	 * The effect input node
	 */
	input: Gain;

	/**
	 * The effect output
	 */
	output: CrossFade;

	constructor(options: EffectOptions) {
		super(options);

		let dryWet: CrossFade | undefined;
		let effectSend: Gain | undefined;
		let effectReturn: Gain | undefined;
		let input: Gain | undefined;
		try {
			dryWet = new CrossFade({ context: this.context });
			effectSend = new Gain({ context: this.context });
			effectReturn = new Gain({ context: this.context });
			input = new Gain({ context: this.context });

			// connections
			input.fan(dryWet.a, effectSend);
			effectReturn.connect(dryWet.b);
			dryWet.fade.setValueAtTime(options.wet, 0);
		} catch (err) {
			input?.dispose();
			effectSend?.dispose();
			effectReturn?.dispose();
			dryWet?.dispose();
			super.dispose();
			throw err;
		}

		this._dryWet = dryWet;
		this.wet = dryWet.fade;
		this.effectSend = effectSend;
		this.effectReturn = effectReturn;
		this.input = input;
		this.output = dryWet;
		this._internalChannels = [this.effectReturn, this.effectSend];
		readOnly(this, "wet");
	}

	static getDefaults(): EffectOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			wet: 1,
		});
	}

	/**
	 * chains the effect in between the effectSend and effectReturn
	 */
	protected connectEffect(effect: ToneAudioNode | AudioNode): this {
		// add it to the internal channels
		this._internalChannels.push(effect);
		this.effectSend.chain(effect, this.effectReturn);
		return this;
	}

	dispose(): this {
		super.dispose();
		this._dryWet.dispose();
		this.effectSend.dispose();
		this.effectReturn.dispose();
		this.wet.dispose();
		return this;
	}
}
