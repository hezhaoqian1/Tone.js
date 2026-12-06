import { getContext } from "../Global.js";
import { Tone } from "../Tone.js";
import { mtof } from "../type/Conversions.js";
import { FrequencyClass } from "../type/Frequency.js";
import { TimeClass } from "../type/Time.js";
import { TimeBaseClass } from "../type/TimeBase.js";
import { TransportTimeClass } from "../type/TransportTime.js";
import {
	Frequency,
	Hertz,
	MidiNote,
	Seconds,
	Ticks,
	Time,
} from "../type/Units.js";
import { assertUsedScheduleTime } from "../util/Debug.js";
import {
	getDefaultsFromInstance,
	optionsFromArguments,
} from "../util/Defaults.js";
import { readOnly, RecursivePartial } from "../util/Interface.js";
import {
	isArray,
	isBoolean,
	isDefined,
	isNumber,
	isString,
	isUndef,
} from "../util/TypeCheck.js";
import { BaseContext } from "./BaseContext.js";
import { onContextRunning } from "./OnRunning.js";

// Semitone index for note letters A..G (ASCII 65..71 or 97..103).
const NOTE_LETTER_TO_SEMITONE = [9, 11, 0, 2, 4, 5, 7];

/**
 * Zero-allocation parser for standard Scientific Pitch Notation (e.g. "C4", "F#4", "Ab-1").
 * Returns the MIDI note number, or `NaN` to defer to {@link FrequencyClass}.
 */
function parseSimpleNoteToMidi(str: string): number {
	const len = str.length;
	if (len < 2 || len > 8) {
		return NaN;
	}
	const c0 = str.charCodeAt(0);
	let letterIndex: number;
	if (c0 >= 65 && c0 <= 71) {
		letterIndex = c0 - 65;
	} else if (c0 >= 97 && c0 <= 103) {
		letterIndex = c0 - 97;
	} else {
		return NaN;
	}
	let semitone = NOTE_LETTER_TO_SEMITONE[letterIndex];
	let pos = 1;
	const c1 = str.charCodeAt(1);
	if (c1 === 35) {
		semitone += 1;
		pos = 2;
	} else if (c1 === 98 || c1 === 66) {
		semitone -= 1;
		pos = 2;
	}
	if (pos >= len) {
		return NaN;
	}
	let sign = 1;
	if (str.charCodeAt(pos) === 45) {
		sign = -1;
		pos++;
		if (pos >= len) {
			return NaN;
		}
	}
	let octave = 0;
	for (; pos < len; pos++) {
		const digit = str.charCodeAt(pos) - 48;
		if (digit < 0 || digit > 9) {
			return NaN;
		}
		octave = octave * 10 + digit;
	}
	return semitone + (sign * octave + 1) * 12;
}

function isWritableProperty(target: object, key: string): boolean {
	let current: object | null = target;
	while (current !== null) {
		const descriptor = Object.getOwnPropertyDescriptor(current, key);
		if (descriptor) {
			return (
				Boolean(descriptor.set) ||
				(descriptor.get === undefined && Boolean(descriptor.writable))
			);
		}
		current = Object.getPrototypeOf(current);
	}
	return false;
}

/**
 * A unit which process audio
 */
export interface ToneWithContextOptions {
	context: BaseContext;
}

/**
 * The Base class for all nodes that have an AudioContext.
 */
export abstract class ToneWithContext<
	Options extends ToneWithContextOptions,
> extends Tone {
	/**
	 * The context belonging to the node.
	 */
	readonly context: BaseContext;

	/**
	 * The default context to use if no AudioContext is passed in to the constructor.
	 * Probably should not be set manually. Used internally.
	 * @hidden
	 */
	readonly defaultContext?: BaseContext;

	/**
	 * Pass in a constructor as the first argument
	 */
	constructor(context?: BaseContext);
	constructor(options?: Partial<ToneWithContextOptions>);
	constructor() {
		super();
		const options = optionsFromArguments(
			ToneWithContext.getDefaults(),
			arguments,
			["context"]
		);
		if (this.defaultContext) {
			this.context = this.defaultContext;
		} else {
			this.context = options.context ?? getContext();
		}
		readOnly(this, "context");
	}

	static getDefaults(): ToneWithContextOptions {
		return {
			context: getContext(),
		};
	}

	/**
	 * Return the current time of the Context clock plus the lookAhead.
	 * @example
	 * setInterval(() => {
	 * 	console.log(Tone.now());
	 * }, 100);
	 */
	now(): Seconds {
		return this.context.currentTime + this.context.lookAhead;
	}

	/**
	 * Return the current time of the Context clock without any lookAhead.
	 * @example
	 * setInterval(() => {
	 * 	console.log(Tone.immediate());
	 * }, 100);
	 */
	immediate(): Seconds {
		return this.context.currentTime;
	}

	/**
	 * The duration in seconds of one sample.
	 */
	get sampleTime(): Seconds {
		return 1 / this.context.sampleRate;
	}

	/**
	 * The number of seconds of 1 processing block (128 samples)
	 * @example
	 * console.log(Tone.Destination.blockTime);
	 */
	get blockTime(): Seconds {
		return 128 / this.context.sampleRate;
	}

	/**
	 * Convert the incoming time to seconds.
	 * This is calculated against the current {@link TransportInstance} bpm
	 * @example
	 * const gain = new Tone.Gain();
	 * setInterval(() => console.log(gain.toSeconds("4n")), 100);
	 * // ramp the tempo to 60 bpm over 30 seconds
	 * Tone.getTransport().bpm.rampTo(60, 30);
	 */
	toSeconds(time?: Time): Seconds {
		assertUsedScheduleTime(time);
		if (typeof time === "number") {
			return time;
		} else if (time === undefined) {
			return this.context.now();
		} else if (time instanceof TimeBaseClass) {
			return time.toSeconds();
		}
		return new TimeClass(this.context, time).toSeconds();
	}

	/**
	 * Convert the input to a frequency number
	 * @example
	 * const gain = new Tone.Gain();
	 * console.log(gain.toFrequency("4n"));
	 */
	toFrequency(freq: Frequency): Hertz {
		if (typeof freq === "number") {
			return freq;
		} else if (typeof freq === "string") {
			const midi = parseSimpleNoteToMidi(freq);
			if (!Number.isNaN(midi)) {
				return mtof(midi as MidiNote);
			}
		} else if (freq === undefined) {
			return 0;
		} else if ((freq as unknown) instanceof TimeBaseClass) {
			return (
				freq as unknown as TimeBaseClass<number, string>
			).toFrequency();
		}
		return new FrequencyClass(this.context, freq).toFrequency();
	}

	/**
	 * Convert the input time into ticks
	 * @example
	 * const gain = new Tone.Gain();
	 * console.log(gain.toTicks("4n"));
	 */
	toTicks(time?: Time | TimeClass): Ticks {
		if (time === 0) {
			return 0;
		} else if (typeof time === "number") {
			const transport = this.context.transport;
			const quarterTime = 60 / transport.bpm.value;
			const ticks = isFinite(quarterTime)
				? (time / quarterTime) * transport.PPQ
				: isFinite(time)
					? 0
					: time;
			if (!isFinite(ticks)) {
				return ticks;
			}
			const rounded = Math.round(ticks);
			return Math.abs(ticks - rounded) <
				Math.max(1e-12, Math.abs(ticks) * 1e-12)
				? rounded
				: ticks;
		} else if (
			time instanceof TimeBaseClass &&
			time.context === this.context &&
			(time instanceof TransportTimeClass ||
				time.defaultUnits === "i" ||
				time.defaultUnits === "s")
		) {
			return time.toTicks();
		}
		return new TransportTimeClass(this.context, time).toTicks();
	}

	//-------------------------------------
	// 	GET/SET
	//-------------------------------------

	/**
	 * Get a subset of the properties which are in the partial props
	 */
	protected _getPartialProperties(props: Options): Partial<Options> {
		const options = this.get();
		if (!props || typeof props !== "object") {
			return options;
		}
		// remove attributes from the prop that are not in the partial
		Object.keys(options).forEach((name) => {
			if (isUndef(props[name])) {
				delete options[name];
			}
		});
		return options;
	}

	/**
	 * Get the object's attributes.
	 * @example
	 * const osc = new Tone.Oscillator();
	 * console.log(osc.get());
	 */
	get(): Options {
		const defaults = getDefaultsFromInstance(this) as Options;
		Object.keys(defaults).forEach((attribute) => {
			if (Reflect.has(this, attribute)) {
				const member = this[attribute];
				if (
					isDefined(member) &&
					member !== null &&
					isDefined(member.value) &&
					isDefined(member.setValueAtTime)
				) {
					defaults[attribute] = member.value;
				} else if (member instanceof ToneWithContext) {
					defaults[attribute] = member._getPartialProperties(
						defaults[attribute]
					);
					// otherwise make sure it's a serializable type
				} else if (
					isArray(member) ||
					isNumber(member) ||
					isString(member) ||
					isBoolean(member)
				) {
					defaults[attribute] = member;
				} else {
					// remove all undefined and unserializable attributes
					delete defaults[attribute];
				}
			}
		});

		return defaults;
	}

	/**
	 * Set multiple properties at once with an object.
	 * @example
	 * const filter = new Tone.Filter().toDestination();
	 * // set values using an object
	 * filter.set({
	 * 	frequency: "C6",
	 * 	type: "highpass"
	 * });
	 * const player = new Tone.Player("https://tonejs.github.io/audio/berklee/Analogsynth_octaves_highmid.mp3").connect(filter);
	 * player.autostart = true;
	 */
	set(props: RecursivePartial<Options>): this {
		if (!props || typeof props !== "object") {
			return this;
		}
		Object.keys(props).forEach((attribute) => {
			const propValue = props[attribute];
			if (isUndef(propValue)) {
				return;
			}
			if (Reflect.has(this, attribute) && isDefined(this[attribute])) {
				const member = this[attribute];
				if (
					member &&
					isDefined(member.value) &&
					isDefined(member.setValueAtTime)
				) {
					// small optimization
					if (member.value !== propValue) {
						member.value = propValue;
					}
				} else if (member instanceof ToneWithContext) {
					if (propValue !== null && typeof propValue === "object") {
						member.set(propValue);
					}
				} else if (isWritableProperty(this, attribute)) {
					this[attribute] = propValue;
				}
			}
		});
		return this;
	}

	/**
	 * Internal set of cleanup functions removing pending onContextRunning callbacks.
	 */
	private _removeOnContextRunning?: Set<() => void>;

	/**
	 * Internal method which is called the first time the context is resumed.
	 * Useful for setting up AudioNodes which should be running as soon
	 * as the context is running, but should not be started until then.
	 */
	protected _onContextRunning(callback: () => void): void {
		if (this.disposed) {
			return;
		}
		let settled = false;
		const cleanup = () => {
			remove();
		};
		const remove = onContextRunning(this.context, () => {
			settled = true;
			this._removeOnContextRunning?.delete(cleanup);
			if (!this.disposed) {
				callback();
			}
		});
		if (
			!settled &&
			this.context.state !== "closed" &&
			!this.context.disposed
		) {
			if (!this._removeOnContextRunning) {
				this._removeOnContextRunning = new Set();
			}
			this._removeOnContextRunning.add(cleanup);
		}
	}

	/**
	 * Dispose and disconnect
	 */
	dispose(): this {
		super.dispose();
		if (this._removeOnContextRunning) {
			this._removeOnContextRunning.forEach((remove) => remove());
			this._removeOnContextRunning.clear();
			this._removeOnContextRunning = undefined;
		}
		return this;
	}
}
