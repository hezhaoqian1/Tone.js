import { getContext } from "../Global.js";
import { isDefined, isObject, isString, isUndef } from "../util/TypeCheck.js";
import { ftom } from "./Conversions.js";
import {
	TimeBaseClass,
	TimeBaseUnit,
	TimeExpression,
	TimeValue,
} from "./TimeBase.js";
import {
	BarsBeatsSixteenths,
	MidiNote,
	Seconds,
	Subdivision,
	Ticks,
	Time,
} from "./Units.js";

let cachedExpressions: TimeExpression<number> | undefined;

/**
 * TimeClass is a primitive type for encoding and decoding Time values.
 * TimeClass can be passed into the parameter of any method which takes time as an argument.
 * @param  val    The time value.
 * @param  units  The units of the value.
 * @example
 * const time = Tone.Time("4n"); // a quarter note
 * @category Unit
 */
export class TimeClass<
	Type extends Seconds | Ticks = Seconds,
	Unit extends string = TimeBaseUnit,
> extends TimeBaseClass<Type, Unit> {
	readonly name: string = "TimeClass";

	protected _getExpressions(): TimeExpression<Type> {
		if (!cachedExpressions) {
			cachedExpressions = Object.assign({}, super._getExpressions(), {
				now: {
					method(
						this: TimeBaseClass<number, string>,
						capture: string
					): number {
						const self = this as TimeClass;
						return (
							self._now() +
							new (self.constructor as typeof TimeClass)(
								self.context,
								capture
							).valueOf()
						);
					},
					regexp: /^\+(.+)/,
				},
				quantize: {
					method(
						this: TimeBaseClass<number, string>,
						capture: string
					): number {
						const self = this as TimeClass;
						return self._secondsToUnits(
							self.context.transport.nextSubdivision(capture)
						);
					},
					regexp: /^@(.+)/,
				},
			});
		}
		return cachedExpressions as TimeExpression<Type>;
	}

	/**
	 * Quantize the time by the given subdivision. Optionally add a
	 * percentage which will move the time value towards the ideal
	 * quantized value by that percentage.
	 * @param  subdiv    The subdivision to quantize to
	 * @param  percent  Move the time value towards the quantized value by a percentage.
	 * @example
	 * Tone.Time(21).quantize(2); // returns 22
	 * Tone.Time(0.6).quantize("4n", 0.5); // returns 0.55
	 */
	quantize(subdiv: Time, percent = 1): Type {
		const subdivision = new (this.constructor as typeof TimeClass)(
			this.context,
			subdiv
		).valueOf();
		const value = this.valueOf();
		const multiple = Math.round(value / subdivision);
		const ideal = multiple * subdivision;
		const diff = ideal - value;
		return (value + diff * percent) as Type;
	}

	//-------------------------------------
	// CONVERSIONS
	//-------------------------------------
	/**
	 * Convert a Time to Notation. The notation values are will be the
	 * closest representation between 1m to 128th note.
	 * @return {Notation}
	 * @example
	 * // if the Transport is at 120bpm:
	 * Tone.Time(2).toNotation(); // returns "1m"
	 */
	toNotation(): Subdivision {
		const time = this.toSeconds();
		const testNotations: Subdivision[] = ["1m"];
		for (let power = 1; power < 9; power++) {
			const subdiv = Math.pow(2, power);
			testNotations.push((subdiv + "n.") as Subdivision);
			testNotations.push((subdiv + "n") as Subdivision);
			testNotations.push((subdiv + "t") as Subdivision);
		}
		testNotations.push("0");
		// find the closets notation representation
		let closest = testNotations[0];
		let closestSeconds = new TimeClass(
			this.context,
			testNotations[0]
		).toSeconds();
		testNotations.forEach((notation) => {
			const notationSeconds = new TimeClass(
				this.context,
				notation
			).toSeconds();
			if (
				Math.abs(notationSeconds - time) <
				Math.abs(closestSeconds - time)
			) {
				closest = notation;
				closestSeconds = notationSeconds;
			}
		});
		return closest;
	}

	/**
	 * Convert this value to quarter-note beats.
	 */
	protected _toQuarters(): number {
		const quarterTime = this._beatsToUnits(1);
		if (isFinite(quarterTime) && quarterTime !== 0) {
			return this.valueOf() / quarterTime;
		}
		return this.toTicks() / this._getPPQ();
	}

	/**
	 * Return the time encoded as Bars:Beats:Sixteenths.
	 */
	toBarsBeatsSixteenths(): BarsBeatsSixteenths {
		const timeSignature = this._getTimeSignature();
		const rawQuarters = this._toQuarters();
		let measures = Math.floor(rawQuarters / timeSignature + 1e-9);
		const remainingQuarters = Math.max(
			0,
			parseFloat((rawQuarters - measures * timeSignature).toFixed(4))
		);
		let beats = Math.floor(remainingQuarters);
		let sixteenths = parseFloat(
			((remainingQuarters - beats) * 4).toFixed(3)
		);
		// sixteenths are rounded to 3 decimals above, so a value that rounds up
		// to 4 sixteenths carries into the next beat
		if (sixteenths >= 4) {
			beats += 1;
			sixteenths = 0;
		}
		// carrying into the next beat or rounding up to a fractional bar
		// boundary (e.g. 3:2 in 7/8 or 2:3 in 11/16) advances the measure
		if (beats + sixteenths / 4 >= timeSignature - 1e-9) {
			measures += 1;
			beats = 0;
			sixteenths = 0;
		}
		return [measures, beats, sixteenths].join(":") as BarsBeatsSixteenths;
	}

	/**
	 * Snap tick values within floating-point rounding tolerance of an integer.
	 */
	protected _snapTicks(ticks: Ticks): Ticks {
		if (!isFinite(ticks)) {
			return ticks;
		}
		const rounded = Math.round(ticks);
		return Math.abs(ticks - rounded) <
			Math.max(1e-12, Math.abs(ticks) * 1e-12)
			? rounded
			: ticks;
	}

	/**
	 * Evaluate this time value directly in ticks when BPM is 0 (so seconds-per-beat is infinite).
	 */
	protected _toTicksWithoutBpm(): Ticks {
		if (isUndef(this._val)) {
			const seconds = this.toSeconds();
			return isFinite(seconds) ? 0 : seconds;
		}
		if (this._val instanceof TimeBaseClass) {
			if (this._val.context === this.context) {
				return this._val.toTicks();
			}
			const seconds = this._val.toSeconds();
			return isFinite(seconds) ? 0 : seconds;
		}
		if (isObject(this._val)) {
			let total = 0;
			const Ctor =
				this.defaultUnits === "hz" || this.defaultUnits === "midi"
					? TimeClass
					: (this.constructor as typeof TimeClass);
			for (const [typeName, quantity] of Object.entries(
				this._val as Record<string, number | undefined>
			)) {
				if (isDefined(quantity) && quantity !== 0) {
					total +=
						new Ctor(this.context, typeName).toTicks() * quantity;
				}
			}
			return total;
		}
		let unit: string | undefined = this._units;
		if (isString(this._val) && isUndef(unit)) {
			const trimmed = this._val.trim();
			for (const expressionUnit in this._expressions) {
				if (this._expressions[expressionUnit].regexp.test(trimmed)) {
					unit = expressionUnit;
					break;
				}
			}
		}
		if (isUndef(unit)) {
			const seconds = this.toSeconds();
			return isFinite(seconds) ? 0 : seconds;
		}
		const expression = this._expressions[unit];
		const raw = String(this._val).trim();
		const matching = raw.match(expression.regexp);
		const args = matching ? matching.slice(1) : [String(this._val)];
		switch (unit) {
			case "i":
				return parseFloat(args[0]);
			case "m":
				return (
					parseInt(args[0], 10) *
					this._getTimeSignature() *
					this._getPPQ()
				);
			case "n": {
				const numericValue = parseInt(args[0], 10);
				const scalar = args[1] === "." ? 1.5 : 1;
				const beats =
					numericValue === 1
						? this._getTimeSignature() * scalar
						: (4 / numericValue) * scalar;
				return beats * this._getPPQ();
			}
			case "t": {
				const numericValue = parseInt(args[0], 10);
				return (8 / (Math.floor(numericValue) * 3)) * this._getPPQ();
			}
			case "tr": {
				const [m, q, s] = args;
				let beats = 0;
				if (m && m !== "0") {
					beats += this._getTimeSignature() * parseFloat(m);
				}
				if (q && q !== "0") {
					beats += parseFloat(q);
				}
				if (s && s !== "0") {
					beats += parseFloat(s) / 4;
				}
				return beats * this._getPPQ();
			}
			case "now": {
				const nowSeconds = this._now();
				const baseTicks = isFinite(nowSeconds) ? 0 : nowSeconds;
				return (
					baseTicks +
					new (this.constructor as typeof TimeClass)(
						this.context,
						args[0]
					).toTicks()
				);
			}
			default: {
				const seconds = this.toSeconds();
				return isFinite(seconds) ? 0 : seconds;
			}
		}
	}

	/**
	 * Return the time in ticks.
	 */
	toTicks(): Ticks {
		if (
			this._val instanceof TimeBaseClass &&
			this._val.context === this.context &&
			(this._val.defaultUnits === "i" || this._val.defaultUnits === "s")
		) {
			return this._val.toTicks();
		}
		const quarterTime = this._beatsToUnits(1);
		const ticks = isFinite(quarterTime)
			? (this.valueOf() / quarterTime) * this._getPPQ()
			: this._toTicksWithoutBpm();
		return this._snapTicks(ticks);
	}

	/**
	 * Return the time in seconds.
	 */
	toSeconds(): Seconds {
		return this.valueOf();
	}

	/**
	 * Return the value as a midi note.
	 */
	toMidi(): MidiNote {
		return ftom(this.toFrequency());
	}

	protected _now(): Type {
		return this.context.now() as Type;
	}
}

/**
 * Create a TimeClass from a time string or number. The time is computed against the
 * global Tone.Context. To use a specific context, use {@link TimeClass}
 * @param value A value which represents time
 * @param units The value's units if they can't be inferred by the value.
 * @category Unit
 * @example
 * const time = Tone.Time("4n").toSeconds();
 * console.log(time);
 * @example
 * const note = Tone.Time(1).toNotation();
 * console.log(note);
 * @example
 * const freq = Tone.Time(0.5).toFrequency();
 * console.log(freq);
 */
export function Time(
	value?: TimeValue,
	units?: TimeBaseUnit
): TimeClass<Seconds> {
	return new TimeClass(getContext(), value, units);
}
