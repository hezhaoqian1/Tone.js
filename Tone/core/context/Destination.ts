import { Volume } from "../../component/channel/Volume.js";
import { Decibels } from "../type/Units.js";
import { optionsFromArguments } from "../util/Defaults.js";
import { RecursivePartial } from "../util/Interface.js";
import { isDefined } from "../util/TypeCheck.js";
import { onContextClose, onContextInit } from "./ContextInitialization.js";
import { Gain } from "./Gain.js";
import { Param } from "./Param.js";
import {
	connect,
	connectSeries,
	disconnect,
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "./ToneAudioNode.js";

interface DestinationOptions extends ToneAudioNodeOptions {
	volume: Decibels;
	mute: boolean;
}

/**
 * A single master output that is connected to the
 * AudioDestinationNode (i.e. your speakers).
 *
 * It provides useful conveniences, such as the ability
 * to set the volume and mute the entire application.
 *
 * It also gives you the ability to apply master effects to your application.
 *
 * @example
 * const oscillator = new Tone.Oscillator().start();
 * // The audio will go from the oscillator to the speakers.
 * oscillator.connect(Tone.getDestination());
 * // A convenience for connecting to the master output is also provided:
 * oscillator.toDestination();
 * @category Core
 */
export class DestinationInstance extends ToneAudioNode<DestinationOptions> {
	readonly name: string = "Destination";

	input: Volume;
	output: Gain;

	/**
	 * The volume of the master output in decibels.
	 *
	 * -Infinity is silent, and 0 is no change.
	 *
	 * @example
	 * const osc = new Tone.Oscillator().toDestination();
	 * osc.start();
	 * // Ramp the volume down to silent over 10 seconds.
	 * Tone.getDestination().volume.rampTo(-Infinity, 10);
	 */
	volume: Param<"decibels">;

	/**
	 * The currently chained master effect nodes, tracked so re-chaining
	 * or disposing disconnects prior chain edges cleanly.
	 */
	private _chainedNodes: Array<AudioNode | ToneAudioNode> = [];

	constructor(options: Partial<DestinationOptions>);
	constructor() {
		const options = optionsFromArguments(
			DestinationInstance.getDefaults(),
			arguments
		);
		super(options);

		this.input = new Volume({
			context: this.context,
			mute: options.mute,
			volume: options.volume,
		});
		this.volume = this.input.volume;
		try {
			this.output = new Gain({ context: this.context });
		} catch (err) {
			this.input.dispose();
			this.volume.dispose();
			throw err;
		}

		connectSeries(
			this.input,
			this.output,
			this.context.rawContext.destination
		);

		this._internalChannels = [
			this.input,
			this.context.rawContext.destination,
			this.output,
		];
	}

	static getDefaults(): DestinationOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			mute: false,
			volume: 0,
		});
	}

	/**
	 * Mute the output.
	 * @example
	 * const oscillator = new Tone.Oscillator().start().toDestination();
	 * setTimeout(() => {
	 * 	// Mute the output.
	 * 	Tone.Destination.mute = true;
	 * }, 1000);
	 */
	get mute(): boolean {
		return this.input.mute;
	}
	set mute(mute: boolean) {
		this.input.mute = mute;
	}

	/**
	 * Set multiple properties atomically so `mute` takes precedence over `volume`
	 * regardless of property iteration order.
	 */
	set(props: RecursivePartial<DestinationOptions>): this {
		if (isDefined(props.mute)) {
			const { mute, volume, ...rest } = props;
			super.set(rest as RecursivePartial<DestinationOptions>);
			this.input.set(isDefined(volume) ? { mute, volume } : { mute });
		} else {
			super.set(props);
		}
		return this;
	}

	/**
	 * Disconnect the pairwise edges of the current master effects chain
	 * without disturbing unrelated taps on user effect nodes.
	 */
	private _disconnectChainedNodes(): void {
		const nodes: Array<AudioNode | ToneAudioNode> = [
			this.input,
			...this._chainedNodes,
			this.output,
		];
		for (let i = 0; i < nodes.length - 1; i++) {
			const src = nodes[i];
			const dst = nodes[i + 1];
			try {
				if (src instanceof ToneAudioNode) {
					src.disconnect(dst);
				} else {
					disconnect(src, dst);
				}
			} catch {
				// ignore if already disconnected or disposed
			}
		}
		this._chainedNodes = [];
	}

	/**
	 * Add a master effects chain.
	 *
	 * NOTE: This will disconnect any nodes that were previously chained in the master effects chain.
	 *
	 * @param args All arguments will be connected in a row, and the master output will be routed through it.
	 * @example
	 * // Route all audio through a filter and compressor.
	 * const lowpass = new Tone.Filter(800, "lowpass");
	 * const compressor = new Tone.Compressor(-18);
	 * Tone.Destination.chain(lowpass, compressor);
	 */
	chain(...args: Array<AudioNode | ToneAudioNode>): this {
		if (this.disposed) {
			return this;
		}
		this._disconnectChainedNodes();
		const nodes: Array<AudioNode | ToneAudioNode> = [
			this.input,
			...args,
			this.output,
		];
		const connectedPairs: Array<
			[AudioNode | ToneAudioNode, AudioNode | ToneAudioNode]
		> = [];
		try {
			for (let i = 0; i < nodes.length - 1; i++) {
				const src = nodes[i];
				const dst = nodes[i + 1];
				if (src instanceof ToneAudioNode) {
					src.connect(dst);
				} else {
					connect(src, dst);
				}
				connectedPairs.push([src, dst]);
			}
			this._chainedNodes = args.slice();
		} catch (err) {
			for (let i = connectedPairs.length - 1; i >= 0; i--) {
				const [src, dst] = connectedPairs[i];
				try {
					if (src instanceof ToneAudioNode) {
						src.disconnect(dst);
					} else {
						disconnect(src, dst);
					}
				} catch {
					// ignore rollback disconnect errors
				}
			}
			this.input.connect(this.output);
			throw err;
		}
		return this;
	}

	/**
	 * The maximum number of channels the system can output.
	 * @example
	 * console.log(Tone.Destination.maxChannelCount);
	 */
	get maxChannelCount(): number {
		return this.context.rawContext.destination.maxChannelCount;
	}

	/**
	 * Clean up
	 */
	dispose(): this {
		this._disconnectChainedNodes();
		super.dispose();
		this.volume.dispose();
		return this;
	}
}

//-------------------------------------
// 	INITIALIZATION
//-------------------------------------

onContextInit((context) => {
	context.destination = new DestinationInstance({ context });
});

onContextClose((context) => {
	context.destination.dispose();
});
