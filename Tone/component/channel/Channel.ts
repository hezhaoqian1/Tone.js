import { BaseContext } from "../../core/context/BaseContext.js";
import { Gain } from "../../core/context/Gain.js";
import { Param } from "../../core/context/Param.js";
import {
	InputNode,
	OutputNode,
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../../core/context/ToneAudioNode.js";
import { AudioRange, Decibels } from "../../core/type/Units.js";
import { assert } from "../../core/util/Debug.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { readOnly, RecursivePartial } from "../../core/util/Interface.js";
import { isDefined } from "../../core/util/TypeCheck.js";
import { PanVol } from "./PanVol.js";
import { Solo } from "./Solo.js";

interface ChannelBusEntry {
	bus: Gain;
	refs: number;
}

export interface ChannelOptions extends ToneAudioNodeOptions {
	pan: AudioRange;
	volume: Decibels;
	solo: boolean;
	mute: boolean;
	channelCount: number;
}

/**
 * Channel provides a channel strip interface with volume, pan, solo and mute controls.
 * @see {@link PanVol} and {@link Solo}
 * @example
 * // pan the incoming signal left and drop the volume 12db
 * const channel = new Tone.Channel(-0.25, -12);
 * @category Component
 */
export class Channel extends ToneAudioNode<ChannelOptions> {
	readonly name: string = "Channel";

	readonly input: InputNode;
	readonly output: OutputNode;

	/**
	 * The soloing interface
	 */
	private _solo: Solo;

	/**
	 * The panning and volume node
	 */
	private _panVol: PanVol;

	/**
	 * The L/R panning control. -1 = hard left, 1 = hard right.
	 * @min -1
	 * @max 1
	 */
	readonly pan: Param<"audioRange">;

	/**
	 * The volume control in decibels.
	 */
	readonly volume: Param<"decibels">;

	/**
	 * @param volume The output volume.
	 * @param pan the initial pan
	 */
	constructor(volume?: Decibels, pan?: AudioRange);
	constructor(options?: Partial<ChannelOptions>);
	constructor() {
		const options = optionsFromArguments(Channel.getDefaults(), arguments, [
			"volume",
			"pan",
		]);
		super(options);

		let panVol: PanVol | undefined;
		let solo: Solo | undefined;
		try {
			panVol = new PanVol({
				context: this.context,
				pan: options.pan,
				volume: options.volume,
				mute: options.mute,
				channelCount: options.channelCount,
			});
			solo = new Solo({
				solo: options.solo,
				context: this.context,
			});
			solo.channelCount = options.channelCount;
		} catch (e) {
			solo?.dispose();
			panVol?.dispose();
			super.dispose();
			throw e;
		}
		this._solo = this.input = solo;
		this._panVol = this.output = panVol;
		this.pan = this._panVol.pan;
		this.volume = this._panVol.volume;

		this._solo.connect(this._panVol);
		readOnly(this, ["pan", "volume"]);
	}

	static getDefaults(): ChannelOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			pan: 0,
			volume: 0,
			mute: false,
			solo: false,
			channelCount: 1,
		});
	}

	/**
	 * Solo/unsolo the channel. Soloing is only relative to other {@link Channel}s and {@link Solo} instances
	 */
	get solo(): boolean {
		return this._solo.solo;
	}
	set solo(solo) {
		this._solo.solo = solo;
	}

	/**
	 * If the current instance is muted, i.e. another instance is soloed,
	 * or the channel is muted
	 */
	get muted(): boolean {
		return this._solo.muted || this.mute;
	}

	/**
	 * Mute/unmute the volume
	 */
	get mute(): boolean {
		return this._panVol.mute;
	}
	set mute(mute) {
		this._panVol.mute = mute;
	}

	/**
	 * Set multiple properties atomically so `mute` takes precedence over `volume`
	 * regardless of property iteration order.
	 */
	set(props: RecursivePartial<ChannelOptions>): this {
		if (isDefined(props.mute)) {
			const { mute, volume, ...rest } = props;
			super.set(rest as RecursivePartial<ChannelOptions>);
			this._panVol.set(isDefined(volume) ? { mute, volume } : { mute });
		} else {
			super.set(props);
		}
		return this;
	}

	/**
	 * Store the send/receive channels by context and name.
	 */
	private static buses: WeakMap<BaseContext, Map<string, ChannelBusEntry>> =
		new WeakMap();

	/**
	 * The gain nodes created by {@link send} on this channel.
	 */
	private _sendKnobs: Set<Gain<"decibels">> = new Set();

	/**
	 * The bus gain nodes currently connected to this channel via {@link receive}.
	 */
	private _receivedBuses: Map<string, Gain> = new Map();

	/**
	 * The bus names currently referenced by this channel via {@link send} or {@link receive}.
	 */
	private _referencedBuses: Set<string> = new Set();

	/**
	 * Get the gain node belonging to the bus name for this context. Create it if
	 * it doesn't exist
	 * @param name The bus name
	 */
	private _getBus(name: string): Gain {
		assert(!this.disposed, "Channel is disposed");
		let contextBuses = Channel.buses.get(this.context);
		if (!contextBuses) {
			contextBuses = new Map();
			Channel.buses.set(this.context, contextBuses);
		}
		let entry = contextBuses.get(name);
		if (!entry) {
			entry = {
				bus: new Gain({ context: this.context }),
				refs: 0,
			};
			contextBuses.set(name, entry);
		}
		if (!this._referencedBuses.has(name)) {
			this._referencedBuses.add(name);
			entry.refs++;
		}
		return entry.bus;
	}

	/**
	 * Release this channel's bus references and prune buses with no remaining channels.
	 */
	private _releaseBuses(): void {
		const contextBuses = Channel.buses.get(this.context);
		if (contextBuses) {
			this._referencedBuses.forEach((name) => {
				const entry = contextBuses.get(name);
				if (entry) {
					entry.refs--;
					if (entry.refs <= 0) {
						contextBuses.delete(name);
						if (!entry.bus.disposed) {
							entry.bus.dispose();
						}
					}
				}
			});
			if (contextBuses.size === 0) {
				Channel.buses.delete(this.context);
			}
		}
		this._referencedBuses.clear();
	}

	/**
	 * Send audio to another channel using a string. `send` is a lot like
	 * {@link connect}, except it uses a string instead of an object. This can
	 * be useful in large applications to decouple sections since {@link send}
	 * and {@link receive} can be invoked separately in order to connect an object
	 * @param name The channel name to send the audio
	 * @param volume The amount of the signal to send.
	 * 	Defaults to 0db, i.e. send the entire signal
	 * @returns Returns the gain node of this connection.
	 */
	send(name: string, volume: Decibels = 0): Gain<"decibels"> {
		assert(!this.disposed, "Channel is disposed");
		const sendKnob = new Gain({
			context: this.context,
			units: "decibels",
			gain: volume,
		});
		const bus = this._getBus(name);
		this.connect(sendKnob);
		sendKnob.connect(bus);
		this._sendKnobs.add(sendKnob);
		return sendKnob;
	}

	/**
	 * Receive audio from a channel which was connected with {@link send}.
	 * @param name The channel name to receive audio from.
	 */
	receive(name: string): this {
		assert(!this.disposed, "Channel is disposed");
		const bus = this._getBus(name);
		bus.connect(this);
		this._receivedBuses.set(name, bus);
		return this;
	}

	dispose(): this {
		if (this.disposed) {
			return this;
		}
		this._receivedBuses.forEach((bus) => {
			try {
				bus.disconnect(this);
			} catch {
				// ignore if already disconnected
			}
		});
		this._receivedBuses.clear();
		this._sendKnobs.forEach((knob) => {
			if (!knob.disposed) {
				knob.dispose();
			}
		});
		this._sendKnobs.clear();
		this._releaseBuses();
		super.dispose();
		this._panVol.dispose();
		this.pan.dispose();
		this.volume.dispose();
		this._solo.dispose();
		return this;
	}
}
