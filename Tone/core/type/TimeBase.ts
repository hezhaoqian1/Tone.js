import { BaseContext } from "../context/BaseContext.js";
import { Tone } from "../Tone.js";
import { isDefined, isObject, isString, isUndef } from "../util/TypeCheck.js";
import {
	BPM,
	Hertz,
	MidiNote,
	Milliseconds,
	Samples,
	Seconds,
	Ticks,
	Time,
} from "./Units.js";

export type TimeValue = Time | TimeBaseClass<any, any>;

/**
 * The units that the TimeBase can accept. extended by other classes
 */
export type TimeBaseUnit =
	| "s"
	| "n"
	| "t"
	| "m"
	| "i"
	| "hz"
	| "tr"
	| "samples"
	| "number";

export interface TypeFunction {
	regexp: RegExp;
	method: (
		this: TimeBaseClass<any, any>,
		value: string,
		...args: string[]
	) => number;
}

export interface TimeExpression<Type extends number> {
	[key: string]: {
		regexp: RegExp;
		method: (
			this: TimeBaseClass<any, any>,
			value: string,
			...args: string[]
		) => Type;
	};
}

let cachedExpressions: TimeExpression<number> | undefined;

/**
 * TimeBase is a flexible encoding of time which can be evaluated to and from a string.
 */
export abstract class TimeBaseClass<
	Type extends number,
	Unit extends string,
> extends Tone {
	readonly context: BaseContext;

	/**
	 * The value of the units
	 */
	protected _val?: TimeValue;

	/**
	 * The units of time
	 */
	protected _units?: Unit;

	/**
	 * All of the conversion expressions
	 */
	protected _expressions: TimeExpression<Type>;

	/**
	 * The default units
	 */
	readonly defaultUnits: Unit = "s" as Unit;

	/**
	 * @param context The context associated with the time value. Used to compute
	 * Transport and context-relative timing.
	 * @param  value  The time value as a number, string or object
	 * @param  units  Unit values
	 */
	constructor(context: BaseContext, value?: TimeValue, units?: Unit) {
		super();

		this._val = value;
		this._units = units;
		this.context = context;
		this._expressions = this._getExpressions();
	}

	/**
	 * All of the time encoding expressions
	 */
	protected _getExpressions(): TimeExpression<Type> {
		if (!cachedExpressions) {
			cachedExpressions = {
				hz: {
					method(
						this: TimeBaseClass<number, string>,
						value: string
					): number {
						return this._frequencyToUnits(parseFloat(value));
					},
					regexp: /^(\d+(?:\.\d+)?)hz$/i,
				},
				i: {
					method(
						this: TimeBaseClass<number, string>,
						value: string
					): number {
						return this._ticksToUnits(parseFloat(value));
					},
					regexp: /^(\d+(?:\.\d+)?)i$/i,
				},
				m: {
					method(
						this: TimeBaseClass<number, string>,
						value: string
					): number {
						return this._beatsToUnits(
							parseInt(value, 10) * this._getTimeSignature()
						);
					},
					regexp: /^(\d+)m$/i,
				},
				n: {
					method(
						this: TimeBaseClass<number, string>,
						value: string,
						dot: string
					): number {
						const numericValue = parseInt(value, 10);
						const scalar = dot === "." ? 1.5 : 1;
						if (numericValue === 1) {
							return this._beatsToUnits(
								this._getTimeSignature() * scalar
							);
						} else {
							return this._beatsToUnits(
								(4 / numericValue) * scalar
							);
						}
					},
					regexp: /^(\d+)n(\.?)$/i,
				},
				number: {
					method(
						this: TimeBaseClass<number, string>,
						value: string
					): number {
						return this._expressions[this.defaultUnits].method.call(
							this,
							value
						);
					},
					regexp: /^(\d+(?:\.\d+)?)$/,
				},
				s: {
					method(
						this: TimeBaseClass<number, string>,
						value: string
					): number {
						return this._secondsToUnits(parseFloat(value));
					},
					regexp: /^(\d+(?:\.\d+)?)s$/,
				},
				samples: {
					method(
						this: TimeBaseClass<number, string>,
						value: string
					): number {
						return this._secondsToUnits(
							parseInt(value, 10) / this.context.sampleRate
						);
					},
					regexp: /^(\d+)samples$/,
				},
				t: {
					method(
						this: TimeBaseClass<number, string>,
						value: string
					): number {
						const numericValue = parseInt(value, 10);
						return this._beatsToUnits(
							8 / (Math.floor(numericValue) * 3)
						);
					},
					regexp: /^(\d+)t$/i,
				},
				tr: {
					method(
						this: TimeBaseClass<number, string>,
						m: string,
						q: string,
						s: string
					): number {
						let total = 0;
						if (m && m !== "0") {
							total += this._beatsToUnits(
								this._getTimeSignature() * parseFloat(m)
							);
						}
						if (q && q !== "0") {
							total += this._beatsToUnits(parseFloat(q));
						}
						if (s && s !== "0") {
							total += this._beatsToUnits(parseFloat(s) / 4);
						}
						return total;
					},
					regexp: /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?):?(\d+(?:\.\d+)?)?$/,
				},
			};
		}
		return cachedExpressions as TimeExpression<Type>;
	}

	//-------------------------------------
	// 	VALUE OF
	//-------------------------------------

	/**
	 * Evaluate the time value. Returns the time in seconds.
	 */
	valueOf(): Type {
		if (this._val instanceof TimeBaseClass) {
			return this._coerceFromType(this._val);
		}
		if (isUndef(this._val)) {
			return this._noArg();
		} else if (typeof this._val === "number" && isUndef(this._units)) {
			return this._val as Type;
		} else if (isString(this._val) && isUndef(this._units)) {
			const trimmed = this._val.trim();
			for (const units in this._expressions) {
				const expr = this._expressions[units];
				const match = expr.regexp.exec(trimmed);
				if (match) {
					this._units = units as Unit;
					if (match.length <= 4) {
						return expr.method.call(
							this,
							match[1],
							match[2],
							match[3]
						);
					}
					return expr.method.apply(
						this,
						match.slice(1) as [string, ...string[]]
					);
				}
			}
			return parseFloat(this._val) as Type;
		} else if (isObject(this._val)) {
			return this._evaluateObject(
				this._val as Record<string, number | undefined>
			);
		}
		if (isDefined(this._units)) {
			const expr = this._expressions[this._units];
			const trimmed = isString(this._val)
				? this._val.trim()
				: this._val.toString().trim();
			const match = expr.regexp.exec(trimmed);
			if (match) {
				if (match.length <= 4) {
					return expr.method.call(this, match[1], match[2], match[3]);
				}
				return expr.method.apply(
					this,
					match.slice(1) as [string, ...string[]]
				);
			} else {
				return expr.method.call(this, String(this._val));
			}
		} else if (isString(this._val)) {
			return parseFloat(this._val) as Type;
		} else {
			return this._val as Type;
		}
	}

	/**
	 * Evaluate a TimeObject (e.g. `{ "4n": 2, "8n": 1 }`) into this class's units.
	 */
	protected _evaluateObject(obj: Record<string, number | undefined>): Type {
		let total = 0;
		for (const [typeName, quantity] of Object.entries(obj)) {
			if (isDefined(quantity) && quantity !== 0) {
				const Ctor = this.constructor as new (
					context: BaseContext,
					value?: TimeValue
				) => TimeBaseClass<Type, Unit>;
				total += new Ctor(this.context, typeName).valueOf() * quantity;
			}
		}
		return total as Type;
	}

	//-------------------------------------
	// 	UNIT CONVERSIONS
	//-------------------------------------

	/**
	 * Returns the value of a frequency in the current units
	 */
	protected _frequencyToUnits(freq: Hertz): Type {
		return this._secondsToUnits(1 / freq);
	}

	/**
	 * Return the value of the beats in the current units
	 */
	protected _beatsToUnits(beats: number): Type {
		if (beats === 0) {
			return 0 as Type;
		}
		return ((60 / this._getBpm()) * beats) as Type;
	}

	/**
	 * Returns the value of a second in the current units
	 */
	protected _secondsToUnits(seconds: Seconds): Type {
		return seconds as Type;
	}

	/**
	 * Returns the value of a tick in the current time units
	 */
	protected _ticksToUnits(ticks: Ticks): Type {
		if (ticks === 0) {
			return 0 as Type;
		}
		return ((ticks * this._beatsToUnits(1)) / this._getPPQ()) as Type;
	}

	/**
	 * With no arguments, return 'now'
	 */
	protected _noArg(): Type {
		return this._now();
	}

	//-------------------------------------
	// 	TEMPO CONVERSIONS
	//-------------------------------------

	/**
	 * Return the bpm
	 */
	protected _getBpm(): BPM {
		return this.context.transport.bpm.value;
	}

	/**
	 * Return the timeSignature
	 */
	protected _getTimeSignature(): number {
		return this.context.transport.timeSignature as number;
	}

	/**
	 * Return the PPQ or 192 if Transport is not available
	 */
	protected _getPPQ(): number {
		return this.context.transport.PPQ;
	}

	/**
	 * Return the current time in whichever context is relevant
	 */
	protected abstract _now(): Type;

	//-------------------------------------
	// 	CONVERSION INTERFACE
	//-------------------------------------

	/**
	 * Coerce a time type into this instance's default units without mutating `this`.
	 * @param type Any time type units
	 */
	protected _coerceFromType(type: TimeBaseClass<number, string>): Type {
		switch (this.defaultUnits) {
			case "s":
				return type.toSeconds() as Type;
			case "i":
				return type.context === this.context
					? (type.toTicks() as Type)
					: this._secondsToUnits(type.toSeconds());
			case "hz":
				return type.toFrequency() as Type;
			case "midi":
				return type.toMidi() as Type;
			default:
				return type.valueOf() as Type;
		}
	}

	/**
	 * Coerce a time type into this units type.
	 * @param type Any time type units
	 */
	fromType(type: TimeBaseClass<any, any>): this {
		this._units = undefined;
		this._val = this._coerceFromType(type);
		return this;
	}

	/**
	 * Return the value in seconds
	 */
	abstract toSeconds(): Seconds;

	/**
	 * Return the value as a Midi note
	 */
	abstract toMidi(): MidiNote;

	/**
	 * Convert the value into ticks
	 */
	abstract toTicks(): Ticks;

	/**
	 * Return the value in hertz
	 */
	toFrequency(): Hertz {
		return 1 / this.toSeconds();
	}

	/**
	 * Return the time in samples
	 */
	toSamples(): Samples {
		return this.toSeconds() * this.context.sampleRate;
	}

	/**
	 * Return the time in milliseconds.
	 */
	toMilliseconds(): Milliseconds {
		return this.toSeconds() * 1000;
	}
}
