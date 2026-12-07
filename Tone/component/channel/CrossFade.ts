import { Gain } from "../../core/context/Gain.js";
import {
	connect,
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../../core/context/ToneAudioNode.js";
import { NormalRange } from "../../core/type/Units.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { readOnly } from "../../core/util/Interface.js";
import { GainToAudio } from "../../signal/GainToAudio.js";
import { Signal } from "../../signal/Signal.js";
import { ToneConstantSource } from "../../signal/ToneConstantSource.js";

interface CrossFadeOptions extends ToneAudioNodeOptions {
	fade: NormalRange;
}

/**
 * Tone.Crossfade provides equal power fading between two inputs.
 * More on crossfading technique [here](https://en.wikipedia.org/wiki/Fade_(audio_engineering)#Crossfading).
 * ```
 *                                             +---------+
 *                                            +> input a +>--+
 * +-----------+   +---------------------+     |         |   |
 * | 1s signal +>--> stereoPannerNode  L +>----> gain    |   |
 * +-----------+   |                     |     +---------+   |
 *               +-> pan               R +>-+                |   +--------+
 *               | +---------------------+  |                +---> output +>
 *  +------+     |                          |  +---------+   |   +--------+
 *  | fade +>----+                          | +> input b +>--+
 *  +------+                                |  |         |
 *                                          +--> gain    |
 *                                             +---------+
 * ```
 * @example
 * const crossFade = new Tone.CrossFade().toDestination();
 * // connect two inputs Tone.to a/b
 * const inputA = new Tone.Oscillator(440, "square").connect(crossFade.a).start();
 * const inputB = new Tone.Oscillator(440, "sine").connect(crossFade.b).start();
 * // use the fade to control the mix between the two
 * crossFade.fade.value = 0.5;
 * @category Component
 */
export class CrossFade extends ToneAudioNode<CrossFadeOptions> {
	readonly name: string = "CrossFade";

	/**
	 * The crossfading is done by a StereoPannerNode
	 */
	private _panner: StereoPannerNode;

	/**
	 * Split the output of the panner node into two values used to control the gains.
	 */
	private _split: ChannelSplitterNode;

	/**
	 * Convert the fade value into an audio range value so it can be connected
	 * to the panner.pan AudioParam
	 */
	private _g2a: GainToAudio;

	/**
	 * The constant source which is used to control the panner
	 */
	private _constant: ToneConstantSource;

	/**
	 * The input which is at full level when fade = 0
	 */
	readonly a: Gain;

	/**
	 * The input which is at full level when fade = 1
	 */
	readonly b: Gain;

	/**
	 * The output is a mix between `a` and `b` at the ratio of `fade`
	 */
	readonly output: Gain;

	/**
	 * CrossFade has no input, you must choose either `a` or `b`
	 */
	readonly input: undefined;

	/**
	 * The mix between the two inputs. A fade value of 0
	 * will output 100% crossFade.a and
	 * a value of 1 will output 100% crossFade.b.
	 */
	readonly fade: Signal<"normalRange">;

	protected _internalChannels: Gain[];

	/**
	 * @param fade The initial fade value [0, 1].
	 */
	constructor(fade?: NormalRange);
	constructor(options?: Partial<CrossFadeOptions>);
	constructor() {
		const options = optionsFromArguments(
			CrossFade.getDefaults(),
			arguments,
			["fade"]
		);
		super(options);

		let panner: StereoPannerNode | undefined;
		let split: ChannelSplitterNode | undefined;
		let g2a: GainToAudio | undefined;
		let a: Gain | undefined;
		let b: Gain | undefined;
		let output: Gain | undefined;
		let fade: Signal<"normalRange"> | undefined;
		let constant: ToneConstantSource | undefined;
		try {
			panner = this.context.createStereoPanner();
			split = this.context.createChannelSplitter(2);
			g2a = new GainToAudio({ context: this.context });
			a = new Gain({
				context: this.context,
				gain: 0,
			});
			b = new Gain({
				context: this.context,
				gain: 0,
			});
			output = new Gain({ context: this.context });

			fade = new Signal({
				context: this.context,
				units: "normalRange",
				value: options.fade,
			});

			constant = new ToneConstantSource({
				context: this.context,
				offset: 1,
			});
			constant.start(0);
			constant.connect(panner);
			panner.connect(split);
			// this is necessary for standardized-audio-context
			// doesn't make any difference for the native AudioContext
			// https://github.com/chrisguttandin/standardized-audio-context/issues/647
			panner.channelCount = 1;
			panner.channelCountMode = "explicit";
			connect(split, a.gain, 0);
			connect(split, b.gain, 1);

			fade.chain(g2a, panner.pan);

			a.connect(output);
			b.connect(output);
		} catch (err) {
			fade?.dispose();
			g2a?.dispose();
			constant?.dispose();
			panner?.disconnect();
			split?.disconnect();
			a?.dispose();
			b?.dispose();
			output?.dispose();
			super.dispose();
			throw err;
		}

		this._panner = panner;
		this._split = split;
		this._g2a = g2a;
		this.a = a;
		this.b = b;
		this.output = output;
		this.fade = fade;
		this._constant = constant;
		this._internalChannels = [this.a, this.b];
		readOnly(this, "fade");
	}

	static getDefaults(): CrossFadeOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			fade: 0.5,
		});
	}

	dispose(): this {
		super.dispose();
		this.a.dispose();
		this.b.dispose();
		this.output.dispose();
		this.fade.dispose();
		this._g2a.dispose();
		this._panner.disconnect();
		this._split.disconnect();
		this._constant.dispose();
		return this;
	}
}
