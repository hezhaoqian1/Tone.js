import { getContext } from "../Global.js";
import { Seconds, Ticks } from "../type/Units.js";
import { isString, isUndef } from "../util/TypeCheck.js";
import { TimeClass } from "./Time.js";
import { TimeBaseUnit, TimeExpression, TimeValue } from "./TimeBase.js";

/**
 * TransportTime is a time along the Transport's
 * timeline. It is similar to Tone.Time, but instead of evaluating
 * against the AudioContext's clock, it is evaluated against
 * the Transport's position. See [TransportTime wiki](https://github.com/Tonejs/Tone.js/wiki/TransportTime).
 * @category Unit
 */
export class TransportTimeClass<
	Type extends Seconds | Ticks = Seconds,
> extends TimeClass<Type> {
	readonly name: string = "TransportTime";

	/**
	 * Return the current time in whichever context is relevant
	 */
	protected _now(): Type {
		return this.context.transport.seconds as Type;
	}

	/**
	 * Compute the Transport's tick position at the next subdivision matching `capture`.
	 */
	protected _nextSubdivisionTicks(capture: string): Ticks {
		const transport = this.context.transport;
		if (transport.state !== "started") {
			return 0;
		}
		const quantTo = new TimeClass(this.context, capture).valueOf();
		const nextSubdivisionAudioTime = transport.nextSubdivision(quantTo);
		const ticks = transport.getTicksAtTime(nextSubdivisionAudioTime);
		const rounded = Math.round(ticks);
		return Math.abs(ticks - rounded) <
			Math.max(1e-11, Math.abs(ticks) * 1e-12)
			? rounded
			: ticks;
	}

	/**
	 * Read the Transport's current tick position, snapping values within
	 * floating-point ULP noise of an integer tick before rounding up.
	 */
	protected _currentCeilingTicks(): Ticks {
		const transport = this.context.transport;
		const rawTicks = transport.getTicksAtTime(transport.now());
		const rounded = Math.round(rawTicks);
		if (
			Math.abs(rawTicks - rounded) <
			Math.max(1e-11, Math.abs(rawTicks) * 1e-12)
		) {
			return rounded;
		}
		return Math.ceil(rawTicks);
	}

	/**
	 * Return the time in ticks.
	 */
	toTicks(): Ticks {
		if (
			this._val instanceof TransportTimeClass &&
			this._val.context === this.context
		) {
			return this._val.toTicks();
		}
		if (isUndef(this._val)) {
			// read the transport's actual current tick instead of re-deriving it
			// from elapsed seconds at the current bpm, which ignores tempo changes.
			// round up to the next tick since the current one may already be
			// in the middle of being processed by the clock.
			return this._currentCeilingTicks();
		}
		if (isString(this._val)) {
			const trimmed = this._val.trim();
			const unit: string | undefined = this._units;
			if (isUndef(unit) || unit === "now") {
				const nowMatch = trimmed.match(this._expressions.now.regexp);
				if (nowMatch) {
					const currentTicks = this._currentCeilingTicks();
					return (
						currentTicks +
						new TransportTimeClass(
							this.context,
							nowMatch[1]
						).toTicks()
					);
				}
			}
			if (isUndef(unit) || unit === "quantize") {
				const quantizeMatch = trimmed.match(
					this._expressions.quantize.regexp
				);
				if (quantizeMatch) {
					return this._nextSubdivisionTicks(quantizeMatch[1]);
				}
			}
		}
		return super.toTicks();
	}

	protected _getExpressions(): TimeExpression<Type> {
		const expressions = super._getExpressions();
		// Override the quantize ("@") handler so that it returns Transport time
		// instead of AudioContext time.
		expressions.quantize = {
			method: (capture: string): Type => {
				const transport = this.context.transport;
				if (transport.state !== "started") {
					return 0 as Type;
				}
				const quantTo = new TimeClass(this.context, capture).valueOf();
				const nextSubdivisionAudioTime =
					transport.nextSubdivision(quantTo);
				return this._secondsToUnits(
					transport.getSecondsAtTime(nextSubdivisionAudioTime)
				);
			},
			regexp: /^@(.+)/,
		};
		return expressions;
	}
}

/**
 * TransportTime is a time along the Transport's
 * timeline. It is similar to Tone.Time, but instead of evaluating
 * against the AudioContext's clock, it is evaluated against
 * the Transport's position. See [TransportTime wiki](https://github.com/Tonejs/Tone.js/wiki/TransportTime).
 * @category Unit
 */
export function TransportTime(
	value?: TimeValue,
	units?: TimeBaseUnit
): TransportTimeClass {
	return new TransportTimeClass(getContext(), value, units);
}
