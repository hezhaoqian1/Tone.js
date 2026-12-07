import { AutomationEvent, Param, ParamOptions } from "../context/Param.js";
import { Seconds, Ticks, Time, UnitMap, UnitName } from "../type/Units.js";
import { assert, assertRange } from "../util/Debug.js";
import { optionsFromArguments } from "../util/Defaults.js";
import { Timeline } from "../util/Timeline.js";
import { isDefined } from "../util/TypeCheck.js";

type TickAutomationEvent = AutomationEvent & {
	ticks: number;
};

interface TickParamOptions<TypeName extends UnitName>
	extends ParamOptions<TypeName> {
	multiplier: number;
}

/**
 * A Param class just for computing ticks. Similar to the {@link Param} class,
 * but offers conversion to BPM values as well as ability to compute tick
 * duration and elapsed ticks
 */
export class TickParam<
	TypeName extends "hertz" | "bpm",
> extends Param<TypeName> {
	readonly name: string = "TickParam";

	/**
	 * The timeline which tracks all of the automations.
	 */
	protected _events: Timeline<TickAutomationEvent> = new Timeline(Infinity);

	/**
	 * The internal holder for the multiplier value
	 */
	private _multiplier = 1;

	/**
	 * Monotonically incremented whenever the tick timeline changes.
	 */
	private _version = 0;

	/**
	 * True once any event has been stored with a timestamp strictly earlier
	 * than its immediate predecessor (e.g. reverse sub-EPSILON insertion).
	 */
	private _hasTimeInversion = false;

	/**
	 * Revision counter incremented on any schedule mutation.
	 */
	get version(): number {
		return this._version;
	}

	/**
	 * @param param The AudioParam to wrap
	 * @param units The unit name
	 * @param convert Whether or not to convert the value to the target units
	 */
	/**
	 * @param value The initial value of the signal
	 */
	constructor(value?: number);
	constructor(options: Partial<TickParamOptions<TypeName>>);
	constructor() {
		const options = optionsFromArguments(
			TickParam.getDefaults(),
			arguments,
			["value"]
		);
		super(options);

		// set the multiplier
		this._multiplier = options.multiplier;

		// clear the ticks from the beginning
		this._events.cancel(0);
		// set an initial event
		try {
			this.setValueAtTime(options.value, 0);
		} catch (error) {
			this.dispose();
			throw error;
		}
	}

	static getDefaults(): TickParamOptions<any> {
		return Object.assign(Param.getDefaults(), {
			multiplier: 1,
			units: "hertz",
			value: 1,
		});
	}

	setTargetAtTime(
		value: UnitMap[TypeName],
		time: Time,
		constant: number
	): this {
		// approximate it with multiple linear ramps
		const computedTime = this.toSeconds(time);
		let computedValue = this._fromType(value);
		assert(
			isFinite(constant) && constant > 0,
			"timeConstant must be a number greater than 0"
		);
		computedValue = this._assertRange(computedValue);
		assert(
			isFinite(computedValue) && isFinite(computedTime),
			`Invalid argument(s) to setTargetAtTime: ${JSON.stringify(value)}, ${JSON.stringify(time)}`
		);
		assertRange(computedTime, 0);
		// After 40 time constants (e^-40 ≈ 4.2e-18), the curve has converged
		// past float64 precision; capping prevents unbounded ramps for tiny constants.
		const segments = Math.min(Math.round(Math.max(1 / constant, 1)), 40);
		assert(
			isFinite(computedTime + constant * segments),
			`Invalid argument(s) to setTargetAtTime: ${JSON.stringify(value)}, ${JSON.stringify(time)}`
		);
		this.setRampPoint(computedTime);

		// start from previously scheduled value
		const prevEvent = this._events.get(computedTime) as TickAutomationEvent;
		if (computedTime + constant * segments === computedTime) {
			return this.setValueAtTime(value, computedTime);
		}
		for (let i = 0; i <= segments; i++) {
			const segTime = constant * i + computedTime;
			const rampVal = this._exponentialApproach(
				prevEvent.time,
				prevEvent.value,
				computedValue,
				constant,
				segTime
			);
			this._linearRampRawAtTime(rampVal, segTime);
		}
		return this;
	}

	setValueAtTime(value: UnitMap[TypeName], time: Time): this {
		const computedTime = this.toSeconds(time);
		super.setValueAtTime(value, computedTime);
		this._recomputeTicksFrom(computedTime);
		return this;
	}

	linearRampToValueAtTime(value: UnitMap[TypeName], time: Time): this {
		const computedTime = this.toSeconds(time);
		const computedVal = this._fromType(value);
		assert(
			isFinite(computedVal) && isFinite(computedTime),
			`Invalid argument(s) to linearRampToValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(time)}`
		);
		this._assertRange(computedVal);
		assertRange(computedTime, 0);
		let prevEvent = this._events.get(
			computedTime
		) as TickAutomationEvent | null;
		while (prevEvent && prevEvent.time > computedTime) {
			prevEvent = this._events.previousEvent(prevEvent);
		}
		if (!prevEvent) {
			return this.setValueAtTime(value, computedTime);
		}
		super.linearRampToValueAtTime(value, computedTime);
		this._recomputeTicksFrom(computedTime);
		return this;
	}

	cancelScheduledValues(time: Time): this {
		super.cancelScheduledValues(time);
		if (this._events.length === 0) {
			this._hasTimeInversion = false;
		}
		this._version++;
		return this;
	}

	cancelAndHoldAtTime(time: Time): this {
		const computedTime = this.toSeconds(time);
		super.cancelAndHoldAtTime(computedTime);
		this._recomputeTicksFrom(computedTime);
		return this;
	}

	exponentialRampToValueAtTime(value: UnitMap[TypeName], time: Time): this {
		// approximate it with multiple linear ramps
		const computedTime = this.toSeconds(time);
		let computedVal = this._fromType(value);
		assert(
			isFinite(computedVal) && isFinite(computedTime),
			`Invalid argument(s) to exponentialRampToValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(time)}`
		);
		computedVal = this._assertRange(computedVal);
		assertRange(computedTime, 0);

		// start from previously scheduled value
		let prevEvent = this._events.get(
			computedTime
		) as TickAutomationEvent | null;
		while (prevEvent && prevEvent.time > computedTime) {
			prevEvent = this._events.previousEvent(prevEvent);
		}
		if (!prevEvent || computedTime <= prevEvent.time) {
			return this.setValueAtTime(value, computedTime);
		}
		// approx 10 segments per second
		const segments = Math.round(
			Math.max((computedTime - prevEvent.time) * 10, 1)
		);
		const segmentDur = (computedTime - prevEvent.time) / segments;
		for (let i = 0; i <= segments; i++) {
			const segTime =
				i === segments ? computedTime : segmentDur * i + prevEvent.time;
			const rampVal = this._exponentialInterpolate(
				prevEvent.time,
				prevEvent.value,
				computedTime,
				computedVal,
				segTime
			);
			this._linearRampRawAtTime(rampVal, segTime);
		}
		return this;
	}

	/**
	 * Schedule a pre-validated raw (native AudioParam space) linear ramp segment
	 * without a lossy `_toType`/`_fromType` round-trip.
	 */
	private _linearRampRawAtTime(
		rawValue: number,
		computedTime: Seconds
	): void {
		const numericValue = this.overridden ? 0 : rawValue;
		assert(
			isFinite(numericValue) && isFinite(computedTime),
			`Invalid argument(s) to linearRampToValueAtTime: ${JSON.stringify(numericValue)}, ${JSON.stringify(computedTime)}`
		);
		this._events.add({
			ticks: 0,
			time: computedTime,
			type: "linearRampToValueAtTime",
			value: numericValue,
		});
		this.log(
			this.units,
			"linearRampToValueAtTime",
			this._toType(numericValue),
			computedTime
		);
		this._param.linearRampToValueAtTime(numericValue, computedTime);
		this._recomputeTicksFrom(computedTime);
	}

	/**
	 * Recompute cumulative tick counts for all events from the given time forward.
	 */
	private _recomputeTicksFrom(time: Seconds): void {
		this._version++;
		let prev: TickAutomationEvent | null = null;
		let initialized = false;
		this._events.forEachFrom(time, (event) => {
			if (!initialized) {
				prev = this._events.previousEvent(event);
				initialized = true;
			}
			if (prev === null) {
				event.ticks = Math.max(event.time, 0) * this._initialValue;
			} else {
				if (event.time < prev.time) {
					this._hasTimeInversion = true;
				}
				const dt = Math.max(event.time - prev.time, 0);
				if (event.type === "linearRampToValueAtTime") {
					event.ticks =
						prev.ticks + 0.5 * dt * (prev.value + event.value);
				} else {
					event.ticks = prev.ticks + dt * prev.value;
				}
			}
			prev = event;
		});
	}

	/**
	 * Returns the tick value at the time. Takes into account
	 * any automation curves scheduled on the signal.
	 * @param  time The time to get the tick count at
	 * @return The number of ticks which have elapsed at the time given any automations.
	 */
	getTicksAtTime(time: Time): Ticks {
		const computedTime = this.toSeconds(time);
		let next = this._events.getAfter(computedTime);
		let event = this._events.get(computedTime);
		while (event && event.time > computedTime) {
			next = event;
			event = this._events.previousEvent(event);
		}
		if (event === null) {
			return this._initialValue === 0
				? 0
				: Math.max(computedTime, 0) * this._initialValue;
		}
		const dt = Math.max(computedTime - event.time, 0);
		if (dt === 0) {
			return Math.max(event.ticks, 0);
		}
		if (
			next &&
			next.type === "linearRampToValueAtTime" &&
			next.time > event.time
		) {
			const val1 = this._linearInterpolate(
				event.time,
				event.value,
				next.time,
				next.value,
				computedTime
			);
			return Math.max(event.ticks + 0.5 * dt * (event.value + val1), 0);
		}
		if (event.value === 0) {
			return Math.max(event.ticks, 0);
		}
		return Math.max(event.ticks + dt * event.value, 0);
	}

	/**
	 * Return the elapsed time of the number of ticks from the given time
	 * @param ticks The number of ticks to calculate
	 * @param  time The time to get the next tick from
	 * @return The duration of the number of ticks from the given time in seconds
	 */
	getDurationOfTicks(ticks: Ticks, time: Time): Seconds {
		if (ticks === 0) {
			return 0;
		}
		const computedTime = this.toSeconds(time);
		const currentTick = this.getTicksAtTime(computedTime);
		return this.getTimeOfTick(currentTick + ticks) - computedTime;
	}

	/**
	 * Given a tick, returns the time that tick occurs at.
	 * @return The time that the tick occurs.
	 */
	getTimeOfTick(tick: Ticks): Seconds {
		let after = this._events.getAfter(tick, "ticks");
		let before = this._events.get(tick, "ticks");
		while (before && before.ticks > tick) {
			after = before;
			before = this._events.previousEvent(before);
		}
		if (before?.ticks === tick) {
			let earliestTime = before.time;
			let prev = this._events.previousEvent(before);
			while (prev && prev.ticks === tick) {
				if (prev.time < earliestTime) {
					earliestTime = prev.time;
				}
				prev = this._events.previousEvent(prev);
			}
			return earliestTime;
		} else if (
			before &&
			after &&
			after.type === "linearRampToValueAtTime" &&
			after.time > before.time &&
			before.value !== after.value
		) {
			const val0 = before.value;
			const val1 = after.value;
			const delta = (val1 - val0) / (after.time - before.time);
			const k = Math.sqrt(
				Math.max(val0 * val0 + 2 * delta * (tick - before.ticks), 0)
			);
			const denom = val0 + k;
			return (
				(denom === 0 ? 0 : (2 * (tick - before.ticks)) / denom) +
				before.time
			);
		} else if (before) {
			if (before.value === 0) {
				return Infinity;
			} else {
				return before.time + (tick - before.ticks) / before.value;
			}
		} else {
			return tick === 0 ? 0 : tick / this._initialValue;
		}
	}

	/**
	 * Returns the earliest time at or after `originTime` when frequency is
	 * positive or begins ramping strictly positive, or `Infinity` if it stays 0.
	 * @internal
	 */
	getResumeTimeAt(originTime: Seconds): Seconds {
		const computedTime = Math.max(originTime, 0);
		const isPositiveRamp = (ev: TickAutomationEvent | null): boolean =>
			ev !== null &&
			(ev.type === "linearRampToValueAtTime" ||
				ev.type === "exponentialRampToValueAtTime") &&
			ev.value > 0;

		let current: TickAutomationEvent | null = null;
		let next: TickAutomationEvent | null = null;
		let futureEvents: TickAutomationEvent[];

		if (this._hasTimeInversion) {
			const allEvents: TickAutomationEvent[] = [];
			let lastAtOrBefore = -1;
			this._events.forEach((ev) => {
				if (ev.time <= computedTime) {
					lastAtOrBefore = allEvents.length;
				}
				allEvents.push(ev);
			});
			current = lastAtOrBefore >= 0 ? allEvents[lastAtOrBefore] : null;
			next =
				lastAtOrBefore + 1 < allEvents.length
					? allEvents[lastAtOrBefore + 1]
					: null;
			futureEvents = allEvents.slice(lastAtOrBefore + 1);
		} else {
			next = this._events.getAfter(computedTime);
			current = this._events.get(computedTime);
			while (current && current.time > computedTime) {
				next = current;
				current = this._events.previousEvent(current);
			}
			futureEvents = [];
		}

		const currentValue = current ? current.value : this._initialValue;
		if (currentValue > 0 || (current !== null && isPositiveRamp(next))) {
			return computedTime;
		}
		if (next === null) {
			return Infinity;
		}

		if (!this._hasTimeInversion) {
			let seenNext = false;
			this._events.forEachFrom(next.time, (ev) => {
				if (ev === next) {
					seenNext = true;
				}
				if (seenNext) {
					futureEvents.push(ev);
				}
			});
		}
		for (let i = 0; i < futureEvents.length; ) {
			let j = i;
			while (
				j + 1 < futureEvents.length &&
				futureEvents[j + 1].time <= futureEvents[j].time
			) {
				j++;
			}
			const lastInGroup = futureEvents[j];
			const afterGroup =
				j + 1 < futureEvents.length ? futureEvents[j + 1] : null;
			if (lastInGroup.value > 0 || isPositiveRamp(afterGroup)) {
				return lastInGroup.time;
			}
			i = j + 1;
		}
		return Infinity;
	}

	/**
	 * Convert some number of ticks their the duration in seconds accounting
	 * for any automation curves starting at the given time.
	 * @param  ticks The number of ticks to convert to seconds.
	 * @param  when  When along the automation timeline to convert the ticks.
	 * @return The duration in seconds of the ticks.
	 */
	ticksToTime(ticks: Ticks, when: Time): Seconds {
		return this.getDurationOfTicks(ticks, when);
	}

	/**
	 * The inverse of {@link ticksToTime}. Convert a duration in
	 * seconds to the corresponding number of ticks accounting for any
	 * automation curves starting at the given time.
	 * @param  duration The time interval to convert to ticks.
	 * @param  when When along the automation timeline to convert the ticks.
	 * @return The duration in ticks.
	 */
	timeToTicks(duration: Time, when: Time): Ticks {
		const computedTime = this.toSeconds(when);
		const computedDuration = this.toSeconds(duration);
		const startTicks = this.getTicksAtTime(computedTime);
		const endTicks = this.getTicksAtTime(computedTime + computedDuration);
		return endTicks - startTicks;
	}

	/**
	 * Make sure the value is always in the defined range, tolerating floating-point
	 * rounding drift introduced by BPM `_fromType`/`_toType` round-trips and clamping
	 * boundary values within that tolerance back onto `[rawMin, rawMax]`.
	 */
	protected _assertRange(value: number): number {
		if (!this.overridden && this.units === "bpm" && this.multiplier) {
			const max = this.maxValue;
			const min = this.minValue;
			if (isDefined(max) && isDefined(min)) {
				const rawMin = this._fromType(min);
				const rawMax = this._fromType(max);
				if (rawMin <= value && value <= rawMax) {
					return value;
				}
				if (isFinite(value) && rawMin <= rawMax) {
					const tol = 4 * Number.EPSILON;
					if (
						value < rawMin &&
						isFinite(rawMin) &&
						value >= rawMin - tol * Math.abs(rawMin)
					) {
						return rawMin;
					}
					if (
						value > rawMax &&
						isFinite(rawMax) &&
						value <= rawMax + tol * Math.abs(rawMax)
					) {
						return rawMax;
					}
				}
				assertRange(value, rawMin, rawMax);
			}
			return value;
		}
		return super._assertRange(value);
	}

	/**
	 * Convert from the type when the unit value is BPM
	 */
	protected _fromType(val: UnitMap[TypeName]): number {
		if (this.overridden) {
			return 0;
		} else if (this.units === "bpm" && this.multiplier) {
			return 1 / (60 / val / this.multiplier);
		} else {
			return super._fromType(val);
		}
	}

	/**
	 * Special case of type conversion where the units === "bpm"
	 */
	protected _toType(val: number): UnitMap[TypeName] {
		if (this.units === "bpm" && this.multiplier) {
			return ((val / this.multiplier) * 60) as UnitMap[TypeName];
		} else {
			return super._toType(val);
		}
	}
	/**
	 * A multiplier on the bpm value. Useful for setting a PPQ relative to the base frequency value.
	 */
	get multiplier(): number {
		return this._multiplier;
	}
	set multiplier(m: number) {
		// get and reset the current value with the new multiplier
		// might be necessary to clear all the previous values
		const currentVal = this.value;
		this._multiplier = m;
		this.cancelScheduledValues(0);
		this.setValueAtTime(currentVal, 0);
	}
}
