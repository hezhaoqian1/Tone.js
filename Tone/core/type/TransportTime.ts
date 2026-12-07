import { getContext } from "../Global.js";
import { Seconds, Ticks } from "../type/Units.js";
import { isDefined, isObject, isString, isUndef } from "../util/TypeCheck.js";
import { TimeClass } from "./Time.js";
import {
	TimeBaseClass,
	TimeBaseUnit,
	TimeExpression,
	TimeValue,
} from "./TimeBase.js";

let cachedExpressions: TimeExpression<number> | undefined;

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
	 * Compute the target tick position and remaining ticks from `transportPos`
	 * to the next subdivision matching `capture`.
	 */
	protected _computeNextSubdivision(
		capture: string,
		transportPos: Ticks
	): { remainingTicks: Ticks; targetTicks: Ticks } {
		const subdivision = new TransportTimeClass(
			this.context,
			capture
		).toTicks();
		if (
			!isFinite(subdivision) ||
			subdivision <= 0 ||
			!isFinite(transportPos)
		) {
			const snappedPos = this._snapTicks(transportPos);
			return {
				remainingTicks: 0,
				targetTicks: snappedPos === 0 ? 0 : snappedPos,
			};
		}
		const tol = Math.min(
			subdivision * 0.25,
			Math.max(1e-11, Math.abs(transportPos) * 1e-12)
		);
		const nearestMultiple =
			Math.round(transportPos / subdivision) * subdivision;
		const rawRem = transportPos % subdivision;
		const normalizedRem = rawRem < 0 ? rawRem + subdivision : rawRem;
		const atBoundary = Math.abs(transportPos - nearestMultiple) < tol;
		const remainingTicks = atBoundary
			? nearestMultiple + subdivision - transportPos
			: subdivision - normalizedRem;
		const targetTicks = atBoundary
			? nearestMultiple + subdivision
			: transportPos + remainingTicks;
		const snappedTargetTicks = this._snapTicks(targetTicks);
		return {
			remainingTicks,
			targetTicks: snappedTargetTicks === 0 ? 0 : snappedTargetTicks,
		};
	}

	/**
	 * Compute the Transport's tick position at the next subdivision matching `capture`.
	 */
	protected _nextSubdivisionTicks(capture: string): Ticks {
		const transport = this.context.transport;
		if (transport.state !== "started") {
			return 0;
		}
		const transportPos = transport.getTicksAtTime(transport.now());
		return this._computeNextSubdivision(capture, transportPos).targetTicks;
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
		if (isObject(this._val)) {
			let total = 0;
			for (const [typeName, quantity] of Object.entries(
				this._val as Record<string, number | undefined>
			)) {
				if (isDefined(quantity) && quantity !== 0) {
					total +=
						new (this.constructor as typeof TransportTimeClass)(
							this.context,
							typeName
						).toTicks() * quantity;
				}
			}
			return this._snapTicks(total);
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
						new (this.constructor as typeof TransportTimeClass)(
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

	/**
	 * Convert this transport time to quarter-note beats using ticks so
	 * Transport-relative expressions preserve tempo history and PPQ resolution.
	 */
	protected _toQuarters(): number {
		return this.toTicks() / this._getPPQ();
	}

	protected _getExpressions(): TimeExpression<Type> {
		if (!cachedExpressions) {
			cachedExpressions = Object.assign({}, super._getExpressions(), {
				// Override the quantize ("@") handler so that it returns Transport time
				// instead of AudioContext time.
				quantize: {
					method(
						this: TimeBaseClass<number, string>,
						capture: string
					): number {
						const self = this as TransportTimeClass;
						const transport = self.context.transport;
						if (transport.state !== "started") {
							return 0;
						}
						const now = transport.now();
						const transportPos = transport.getTicksAtTime(now);
						const { remainingTicks } = self._computeNextSubdivision(
							capture,
							transportPos
						);
						return self._secondsToUnits(
							transport.getSecondsAtTime(now) +
								transport.bpm.getDurationOfTicks(
									remainingTicks,
									now
								)
						);
					},
					regexp: /^@(.+)/,
				},
			});
		}
		return cachedExpressions as TimeExpression<Type>;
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
