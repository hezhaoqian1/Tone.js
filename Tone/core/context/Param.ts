import { AbstractParam } from "../context/AbstractParam.js";
import { dbToGain, gainToDb } from "../type/Conversions.js";
import {
	Decibels,
	Frequency,
	Positive,
	Time,
	Unit,
	UnitMap,
	UnitName,
} from "../type/Units.js";
import { isAudioParam } from "../util/AdvancedTypeCheck.js";
import { assert, assertRange } from "../util/Debug.js";
import { optionsFromArguments } from "../util/Defaults.js";
import { EQ } from "../util/Math.js";
import { Timeline } from "../util/Timeline.js";
import { isDefined } from "../util/TypeCheck.js";
import { ToneWithContext, ToneWithContextOptions } from "./ToneWithContext.js";

export interface ParamOptions<TypeName extends UnitName>
	extends ToneWithContextOptions {
	units: TypeName;
	value?: UnitMap[TypeName];
	param: AudioParam | Param<TypeName>;
	convert: boolean;
	minValue?: number;
	maxValue?: number;
	swappable?: boolean;
}

/**
 * the possible automation types
 */
type AutomationType =
	| "linearRampToValueAtTime"
	| "exponentialRampToValueAtTime"
	| "setValueAtTime"
	| "setTargetAtTime"
	| "cancelScheduledValues";

interface TargetAutomationEvent {
	type: "setTargetAtTime";
	time: number;
	value: number;
	constant: number;
}

interface NormalAutomationEvent {
	type: Exclude<AutomationType, "setTargetAtTime">;
	time: number;
	value: number;
}
/**
 * The events on the automation
 */
export type AutomationEvent = NormalAutomationEvent | TargetAutomationEvent;

/**
 * Structural view of a Param instance independent of its unit type parameter.
 * @internal
 */
export interface OverridableParam {
	readonly disposed: boolean;
	overridden: boolean;
	readonly value: Unit;
	readonly units: UnitName;
	readonly convert: boolean;
	readonly minValue: number;
	readonly maxValue: number;
	cancelScheduledValues(time: Time): unknown;
	setValueAtTime(value: Unit, time: Time): unknown;
	_getNativeParam(): AudioParam;
	_getRawValue(): number;
	_hasScheduledValue(): boolean;
}

type ParamSwapHandler = (
	param: OverridableParam,
	oldParam: AudioParam,
	newParam: AudioParam
) => boolean | void;

type ParamDisposeHandler = (
	param: OverridableParam,
	nativeParam: AudioParam,
	swappable: boolean
) => void;

type ParamAttachHandler = (
	param: OverridableParam,
	nativeParam: AudioParam
) => void;

let paramSwapHandler: ParamSwapHandler | undefined;
let paramDisposeHandler: ParamDisposeHandler | undefined;
let paramAttachHandler: ParamAttachHandler | undefined;

const attachedParams = new WeakMap<AudioParam, Set<OverridableParam>>();

function attachParam(audioParam: AudioParam, param: OverridableParam): void {
	let params = attachedParams.get(audioParam);
	if (!params) {
		params = new Set();
		attachedParams.set(audioParam, params);
	}
	params.add(param);
}

function detachParam(audioParam: AudioParam, param: OverridableParam): void {
	const params = attachedParams.get(audioParam);
	if (params) {
		params.delete(param);
		if (params.size === 0) {
			attachedParams.delete(audioParam);
		}
	}
}

/**
 * Return all active Param instances currently bound to the given AudioParam.
 * @internal
 */
export function getAttachedParams(
	audioParam: AudioParam
): ReadonlySet<OverridableParam> | undefined {
	return attachedParams.get(audioParam);
}

/**
 * Register internal lifecycle handlers invoked when a Param attaches to an
 * AudioParam, replaces its underlying AudioParam via `setParam()`, or is disposed.
 * @internal
 */
export function setParamSwapHandler(
	handler: ParamSwapHandler,
	disposeHandler?: ParamDisposeHandler,
	attachHandler?: ParamAttachHandler
): void {
	paramSwapHandler = handler;
	paramDisposeHandler = disposeHandler;
	paramAttachHandler = attachHandler;
}

/**
 * Param wraps the native Web Audio's AudioParam to provide
 * additional unit conversion functionality. It also
 * serves as a base-class for classes which have a single,
 * automatable parameter.
 * @category Core
 */
export class Param<TypeName extends UnitName = "number">
	extends ToneWithContext<ParamOptions<TypeName>>
	implements AbstractParam<TypeName>
{
	readonly name: string = "Param";

	readonly input: GainNode | AudioParam;

	readonly units: UnitName;
	convert: boolean;
	overridden = false;

	/**
	 * The timeline which tracks all of the automations.
	 */
	protected _events: Timeline<AutomationEvent>;

	/**
	 * The native parameter to control
	 */
	protected _param: AudioParam;

	/**
	 * The default value before anything is assigned
	 */
	protected _initialValue: number;

	/**
	 * The minimum output value
	 */
	private _minOutput = 1e-7;

	/**
	 * Private reference to the min and max values if passed into the constructor
	 */
	private readonly _minValue?: number;
	private readonly _maxValue?: number;

	/**
	 * If the underlying AudioParam can be swapped out
	 * using the setParam method.
	 */
	protected readonly _swappable: boolean;

	/**
	 * @param param The AudioParam to wrap
	 * @param units The unit name
	 * @param convert Whether or not to convert the value to the target units
	 */
	constructor(param: AudioParam, units?: TypeName, convert?: boolean);
	constructor(options: Partial<ParamOptions<TypeName>>);
	constructor() {
		const options = optionsFromArguments(Param.getDefaults(), arguments, [
			"param",
			"units",
			"convert",
		]);
		super(options);

		assert(
			isDefined(options.param) &&
				(isAudioParam(options.param) || options.param instanceof Param),
			"param must be an AudioParam"
		);

		while (!isAudioParam(options.param)) {
			options.param = options.param._param;
		}

		this._swappable = isDefined(options.swappable)
			? options.swappable
			: false;
		if (this._swappable) {
			this.input = this.context.createGain();
			// initialize
			this._param = options.param;
			this.input.connect(this._param);
		} else {
			this._param = this.input = options.param;
		}
		this._events = new Timeline<AutomationEvent>(1000);
		this._initialValue = this._param.defaultValue;
		this.units = options.units;
		this.convert = options.convert;
		this._minValue = options.minValue;
		this._maxValue = options.maxValue;

		// if the value is defined, set it immediately
		if (
			isDefined(options.value) &&
			options.value !== this._toType(this._initialValue)
		) {
			this.setValueAtTime(options.value, 0);
		}

		attachParam(this._param, this);
		paramAttachHandler?.(this, this._param);
	}

	static getDefaults(): ParamOptions<any> {
		return Object.assign(ToneWithContext.getDefaults(), {
			convert: true,
			units: "number" as UnitName,
		} as ParamOptions<any>);
	}

	get value(): UnitMap[TypeName] {
		const now = this.now();
		return this.getValueAtTime(now);
	}
	set value(value) {
		this.cancelScheduledValues(this.now());
		this.setValueAtTime(value, this.now());
	}

	get minValue(): number {
		// if it's not the default minValue, return it
		if (isDefined(this._minValue)) {
			return this._minValue;
		} else if (
			this.units === "time" ||
			this.units === "frequency" ||
			this.units === "normalRange" ||
			this.units === "positive" ||
			this.units === "transportTime" ||
			this.units === "ticks" ||
			this.units === "bpm" ||
			this.units === "hertz" ||
			this.units === "samples"
		) {
			return 0;
		} else if (this.units === "audioRange") {
			return -1;
		} else if (this.units === "decibels") {
			return -Infinity;
		} else {
			return this._param.minValue;
		}
	}

	get maxValue(): number {
		if (isDefined(this._maxValue)) {
			return this._maxValue;
		} else if (
			this.units === "normalRange" ||
			this.units === "audioRange"
		) {
			return 1;
		} else {
			return this._param.maxValue;
		}
	}

	/**
	 * Type guard based on the unit name
	 */
	private _is<T>(arg: any, type: UnitName): arg is T {
		return this.units === type;
	}

	/**
	 * Make sure the value is always in the defined range
	 */
	protected _assertRange(value: number): number {
		if (isDefined(this.maxValue) && isDefined(this.minValue)) {
			assertRange(
				value,
				this._fromType(this.minValue),
				this._fromType(this.maxValue)
			);
		}
		return value;
	}

	/**
	 * Convert the given value from the type specified by Param.units
	 * into the destination value (such as Gain or Frequency).
	 */
	protected _fromType(val: UnitMap[TypeName]): number {
		if (this.convert && !this.overridden) {
			if (this._is<Time>(val, "time")) {
				return this.toSeconds(val);
			} else if (this._is<Decibels>(val, "decibels")) {
				return dbToGain(val);
			} else if (this._is<Frequency>(val, "frequency")) {
				return this.toFrequency(val);
			} else {
				return val as number;
			}
		} else if (this.overridden) {
			// if it's overridden, should only schedule 0s
			return 0;
		} else {
			return val as number;
		}
	}

	/**
	 * Convert the parameters value into the units specified by Param.units.
	 */
	protected _toType(val: number): UnitMap[TypeName] {
		if (this.convert && this.units === "decibels") {
			return gainToDb(val) as UnitMap[TypeName];
		} else {
			return val as UnitMap[TypeName];
		}
	}

	//-------------------------------------
	// ABSTRACT PARAM INTERFACE
	// all docs are generated from ParamInterface.ts
	//-------------------------------------

	setValueAtTime(value: UnitMap[TypeName], time: Time): this {
		const computedTime = this.toSeconds(time);
		const numericValue = this._fromType(value);
		assert(
			isFinite(numericValue) && isFinite(computedTime),
			`Invalid argument(s) to setValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(time)}`
		);
		this._assertRange(numericValue);
		this.log(this.units, "setValueAtTime", value, computedTime);
		this._events.add({
			time: computedTime,
			type: "setValueAtTime",
			value: numericValue,
		});
		this._param.setValueAtTime(numericValue, computedTime);
		return this;
	}

	getValueAtTime(time: Time): UnitMap[TypeName] {
		return this._toType(this._getRawValueAtTime(time));
	}

	/**
	 * Compute the raw (native AudioParam space) value at the given time.
	 */
	private _getRawValueAtTime(time: Time): number {
		const computedTime = Math.max(this.toSeconds(time), 0);
		const after = this._events.getAfter(computedTime);
		const before = this._events.get(computedTime);
		return this._getValueAtEvents(before, after, computedTime);
	}

	/**
	 * Compute the raw (native AudioParam space) value immediately before
	 * the given timeline event takes effect, iteratively resolving any
	 * chain of preceding `setTargetAtTime` events.
	 */
	private _getValueBeforeEvent(event: AutomationEvent): number {
		const targetChain: TargetAutomationEvent[] = [];
		let current: AutomationEvent | null = this._events.previousEvent(event);
		while (current !== null && current.type === "setTargetAtTime") {
			targetChain.push(current);
			current = this._events.previousEvent(current);
		}
		let value = current === null ? this._initialValue : current.value;
		for (let i = targetChain.length - 1; i >= 0; i--) {
			const targetEvent = targetChain[i];
			const nextTime = i > 0 ? targetChain[i - 1].time : event.time;
			if (nextTime > targetEvent.time) {
				value = this._exponentialApproach(
					targetEvent.time,
					value,
					targetEvent.value,
					targetEvent.constant,
					nextTime
				);
			}
		}
		return value;
	}

	/**
	 * Compute the raw (native AudioParam space) value given the surrounding
	 * timeline events at `computedTime`.
	 */
	protected _getValueAtEvents(
		before: AutomationEvent | null,
		after: AutomationEvent | null,
		computedTime: number
	): number {
		if (before === null) {
			return this._initialValue;
		} else if (
			after !== null &&
			(after.type === "linearRampToValueAtTime" ||
				after.type === "exponentialRampToValueAtTime")
		) {
			const beforeValue =
				before.type === "setTargetAtTime"
					? this._getValueBeforeEvent(before)
					: before.value;
			if (computedTime <= before.time) {
				return beforeValue;
			} else if (after.type === "linearRampToValueAtTime") {
				return this._linearInterpolate(
					before.time,
					beforeValue,
					after.time,
					after.value,
					computedTime
				);
			} else {
				return this._exponentialInterpolate(
					before.time,
					beforeValue,
					after.time,
					after.value,
					computedTime
				);
			}
		} else if (before.type === "setTargetAtTime") {
			const previousVal = this._getValueBeforeEvent(before);
			return computedTime <= before.time
				? previousVal
				: this._exponentialApproach(
						before.time,
						previousVal,
						before.value,
						before.constant,
						computedTime
					);
		} else {
			return before.value;
		}
	}

	setRampPoint(time: Time): this {
		time = this.toSeconds(time);
		this.cancelAndHoldAtTime(time);
		return this;
	}

	linearRampToValueAtTime(value: UnitMap[TypeName], endTime: Time): this {
		const numericValue = this._fromType(value);
		const computedTime = this.toSeconds(endTime);
		assert(
			isFinite(numericValue) && isFinite(computedTime),
			`Invalid argument(s) to linearRampToValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(endTime)}`
		);
		this._assertRange(numericValue);
		this._events.add({
			time: computedTime,
			type: "linearRampToValueAtTime",
			value: numericValue,
		});
		this.log(this.units, "linearRampToValueAtTime", value, computedTime);
		this._param.linearRampToValueAtTime(numericValue, computedTime);
		return this;
	}

	exponentialRampToValueAtTime(
		value: UnitMap[TypeName],
		endTime: Time
	): this {
		const computedTime = this.toSeconds(endTime);
		if (this.overridden) {
			assert(
				isFinite(computedTime),
				`Invalid argument(s) to exponentialRampToValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(endTime)}`
			);
			this._events.add({
				time: computedTime,
				type: "linearRampToValueAtTime",
				value: 0,
			});
			this.log(
				this.units,
				"exponentialRampToValueAtTime",
				value,
				computedTime
			);
			this._param.linearRampToValueAtTime(0, computedTime);
			return this;
		}
		let numericValue = this._fromType(value);
		// the value can't be 0
		if (EQ(numericValue, 0)) {
			const rawMin = this._fromType(this.minValue);
			const rawMax = this._fromType(this.maxValue);
			let startVal = this._initialValue;
			if (isFinite(computedTime)) {
				let prev = this._events.get(computedTime);
				while (prev && prev.time > computedTime) {
					prev = this._events.previousEvent(prev);
				}
				if (prev !== null) {
					startVal =
						prev.type === "setTargetAtTime"
							? this._getValueBeforeEvent(prev)
							: prev.value;
				}
			}
			const useNegative =
				rawMin <= -this._minOutput &&
				(rawMax < this._minOutput ||
					startVal < 0 ||
					(startVal === 0 && numericValue < 0));
			numericValue = useNegative ? -this._minOutput : this._minOutput;
		}
		this._assertRange(numericValue);
		assert(
			isFinite(numericValue) && isFinite(computedTime),
			`Invalid argument(s) to exponentialRampToValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(endTime)}`
		);
		// store the event
		this._events.add({
			time: computedTime,
			type: "exponentialRampToValueAtTime",
			value: numericValue,
		});
		this.log(
			this.units,
			"exponentialRampToValueAtTime",
			value,
			computedTime
		);
		this._param.exponentialRampToValueAtTime(numericValue, computedTime);
		return this;
	}

	exponentialRampTo(
		value: UnitMap[TypeName],
		rampTime: Time,
		startTime?: Time
	): this {
		startTime = this.toSeconds(startTime);
		this.setRampPoint(startTime);
		if (!this.overridden && this._getRawValueAtTime(startTime) === 0) {
			const targetVal = this._fromType(value);
			const minStart =
				targetVal < 0 || this._fromType(this.maxValue) < this._minOutput
					? -this._minOutput
					: this._minOutput;
			if (
				isFinite(targetVal) &&
				minStart >= this._fromType(this.minValue) &&
				minStart <= this._fromType(this.maxValue)
			) {
				this.setValueAtTime(this._toType(minStart), startTime);
			}
		}
		this.exponentialRampToValueAtTime(
			value,
			startTime + this.toSeconds(rampTime)
		);
		return this;
	}

	linearRampTo(
		value: UnitMap[TypeName],
		rampTime: Time,
		startTime?: Time
	): this {
		startTime = this.toSeconds(startTime);
		this.setRampPoint(startTime);
		this.linearRampToValueAtTime(
			value,
			startTime + this.toSeconds(rampTime)
		);
		return this;
	}

	targetRampTo(
		value: UnitMap[TypeName],
		rampTime: Time,
		startTime?: Time
	): this {
		startTime = this.toSeconds(startTime);
		this.setRampPoint(startTime);
		this.exponentialApproachValueAtTime(value, startTime, rampTime);
		return this;
	}

	exponentialApproachValueAtTime(
		value: UnitMap[TypeName],
		time: Time,
		rampTime: Time
	): this {
		time = this.toSeconds(time);
		rampTime = this.toSeconds(rampTime);
		const timeConstant = Math.log(rampTime + 1) / Math.log(200);
		this.setTargetAtTime(value, time, timeConstant);
		// at 90% start a linear ramp to the final value
		this.cancelAndHoldAtTime(time + rampTime * 0.9);
		this.linearRampToValueAtTime(value, time + rampTime);
		return this;
	}

	setTargetAtTime(
		value: UnitMap[TypeName],
		startTime: Time,
		timeConstant: Positive
	): this {
		const numericValue = this._fromType(value);
		// The value will never be able to approach without timeConstant > 0.
		assert(
			isFinite(timeConstant) && timeConstant > 0,
			"timeConstant must be a number greater than 0"
		);
		const computedTime = this.toSeconds(startTime);
		this._assertRange(numericValue);
		assert(
			isFinite(numericValue) && isFinite(computedTime),
			`Invalid argument(s) to setTargetAtTime: ${JSON.stringify(value)}, ${JSON.stringify(startTime)}`
		);
		this._events.add({
			constant: timeConstant,
			time: computedTime,
			type: "setTargetAtTime",
			value: numericValue,
		});
		this.log(
			this.units,
			"setTargetAtTime",
			value,
			computedTime,
			timeConstant
		);
		this._param.setTargetAtTime(numericValue, computedTime, timeConstant);
		return this;
	}

	setValueCurveAtTime(
		values: UnitMap[TypeName][],
		startTime: Time,
		duration: Time,
		scaling = 1
	): this {
		assert(
			values.length > 0,
			"setValueCurveAtTime requires at least one value"
		);
		const computedDuration = this.toSeconds(duration);
		const computedStartTime = this.toSeconds(startTime);
		const endTime = computedStartTime + computedDuration;
		assert(
			isFinite(computedStartTime) &&
				computedStartTime >= 0 &&
				isFinite(computedDuration) &&
				computedDuration >= 0 &&
				isFinite(endTime) &&
				isFinite(scaling),
			`Invalid argument(s) to setValueCurveAtTime: ${JSON.stringify(startTime)}, ${JSON.stringify(duration)}, ${JSON.stringify(scaling)}`
		);
		const typedValues: UnitMap[TypeName][] = new Array(values.length);
		for (let i = 0; i < values.length; i++) {
			const numericValue = this._fromType(values[i]) * scaling;
			assert(
				isFinite(numericValue),
				`Invalid value in setValueCurveAtTime at index ${i}: ${JSON.stringify(values[i])}`
			);
			this._assertRange(numericValue);
			const typedValue = this._toType(numericValue);
			const roundTripped = this._fromType(typedValue);
			assert(
				isFinite(roundTripped),
				`Invalid value in setValueCurveAtTime at index ${i}: ${JSON.stringify(values[i])}`
			);
			this._assertRange(roundTripped);
			typedValues[i] = typedValue;
		}
		this.setValueAtTime(typedValues[0], computedStartTime);
		if (typedValues.length > 1) {
			const segTime = computedDuration / (typedValues.length - 1);
			for (let i = 1; i < typedValues.length; i++) {
				const time =
					i === typedValues.length - 1
						? endTime
						: computedStartTime + i * segTime;
				this.linearRampToValueAtTime(typedValues[i], time);
			}
		}
		return this;
	}

	cancelScheduledValues(time: Time): this {
		const computedTime = this.toSeconds(time);
		assert(
			isFinite(computedTime),
			`Invalid argument to cancelScheduledValues: ${JSON.stringify(time)}`
		);
		this._events.cancel(computedTime);
		this._param.cancelScheduledValues(computedTime);
		this.log(this.units, "cancelScheduledValues", computedTime);
		return this;
	}

	cancelAndHoldAtTime(time: Time): this {
		const computedTime = this.toSeconds(time);
		// remove the schedule events
		assert(
			isFinite(computedTime),
			`Invalid argument to cancelAndHoldAtTime: ${JSON.stringify(time)}`
		);

		let before = this._events.get(computedTime);
		let after = this._events.getAfter(computedTime);
		// Rewind past any strictly-future events matched only via EPSILON tolerance
		// (e.g. IEEE-754 0.1 * 0.9 > 0.09) so they are cancelled rather than resurrected.
		while (before && before.time > computedTime) {
			after = before;
			before = this._events.previousEvent(before);
		}

		const valueAtTime = this.overridden
			? 0
			: this._getValueAtEvents(before, after, Math.max(computedTime, 0));

		this.log(
			this.units,
			"cancelAndHoldAtTime",
			computedTime,
			"value=" + valueAtTime
		);

		if (before && EQ(before.time, computedTime)) {
			// remove everything strictly after computedTime
			if (after) {
				this._param.cancelScheduledValues(after.time);
				if (EQ(before.time, after.time)) {
					this._events.forEachFrom(after.time, (event) => {
						if (event.time > computedTime) {
							this._events.remove(event);
						}
					});
				} else {
					this._events.cancel(after.time);
				}
			} else {
				this._param.cancelAndHoldAtTime(computedTime);
				this._events.cancel(computedTime + this.sampleTime);
			}
		} else if (after) {
			const useLinearHoldForExpRamp =
				after.type === "exponentialRampToValueAtTime" &&
				(valueAtTime === 0 ||
					this._isConstantExponentialRamp(
						before === null
							? this._initialValue
							: before.type === "setTargetAtTime"
								? this._getValueBeforeEvent(before)
								: before.value,
						after.value
					));
			this._param.cancelScheduledValues(after.time);
			// cancel the next event(s)
			this._events.cancel(after.time);
			if (
				after.type === "linearRampToValueAtTime" ||
				useLinearHoldForExpRamp
			) {
				this.linearRampToValueAtTime(
					this._toType(valueAtTime),
					computedTime
				);
			} else if (after.type === "exponentialRampToValueAtTime") {
				this.exponentialRampToValueAtTime(
					this._toType(valueAtTime),
					computedTime
				);
			}
		}

		// set the value at the given time
		this._events.add({
			time: computedTime,
			type: "setValueAtTime",
			value: valueAtTime,
		});
		this._param.setValueAtTime(valueAtTime, computedTime);
		return this;
	}

	rampTo(
		value: UnitMap[TypeName],
		rampTime: Time = 0.1,
		startTime?: Time
	): this {
		if (
			this.units === "frequency" ||
			this.units === "bpm" ||
			(this.units === "decibels" && this.convert)
		) {
			this.exponentialRampTo(value, rampTime, startTime);
		} else {
			this.linearRampTo(value, rampTime, startTime);
		}
		return this;
	}

	/**
	 * Apply all of the previously scheduled events to the passed in Param or AudioParam.
	 * The applied values will start at the context's current time and schedule
	 * all of the events which are scheduled on this Param onto the passed in param.
	 */
	apply<TargetType extends UnitName = "number">(
		param: Param<TargetType> | AudioParam
	): this {
		const now = this.context.currentTime;
		const schedule = (
			type: Exclude<
				AutomationType,
				"setTargetAtTime" | "cancelScheduledValues"
			>,
			rawValue: number,
			time: number
		): void => {
			if (param instanceof Param) {
				param[type](param._toType(rawValue), time);
			} else {
				param[type](rawValue, time);
			}
		};
		// set the param's value at the current time and schedule everything else
		schedule("setValueAtTime", this._getRawValueAtTime(now), now);
		// if the previous event was a setTargetAtTime curve (not overridden by a ramp),
		// preserve it exactly by re-anchoring setTargetAtTime from `now`
		const previousEvent = this._events.get(now);
		const nextEvent = this._events.getAfter(now);
		if (
			previousEvent?.type === "setTargetAtTime" &&
			nextEvent?.type !== "linearRampToValueAtTime" &&
			nextEvent?.type !== "exponentialRampToValueAtTime"
		) {
			if (param instanceof Param) {
				param.setTargetAtTime(
					param._toType(previousEvent.value),
					now,
					previousEvent.constant
				);
			} else {
				param.setTargetAtTime(
					previousEvent.value,
					now,
					previousEvent.constant
				);
			}
		}
		this._events.forEachAfter(now, (event) => {
			if (event.type === "cancelScheduledValues") {
				param.cancelScheduledValues(event.time);
			} else if (event.type === "setTargetAtTime") {
				if (param instanceof Param) {
					param.setTargetAtTime(
						param._toType(event.value),
						event.time,
						event.constant
					);
				} else {
					param.setTargetAtTime(
						event.value,
						event.time,
						event.constant
					);
				}
			} else {
				schedule(event.type, event.value, event.time);
			}
		});
		return this;
	}

	/**
	 * Return the underlying native AudioParam.
	 * @internal
	 */
	_getNativeParam(): AudioParam {
		return this._param;
	}

	/**
	 * Return the current value in native AudioParam space.
	 * @internal
	 */
	_getRawValue(): number {
		return this._getRawValueAtTime(this.now());
	}

	/**
	 * Return true if this Param has a scheduled event at or before the current time.
	 * @internal
	 */
	_hasScheduledValue(): boolean {
		return this._events.get(this.now()) !== null;
	}

	/**
	 * Replace the Param's internal AudioParam. Will apply scheduled curves
	 * onto the parameter and replace the connections.
	 */
	setParam(param: AudioParam): this {
		assert(
			this._swappable,
			"The Param must be assigned as 'swappable' in the constructor"
		);
		const oldParam = this._param;
		const input = this.input as GainNode;
		input.disconnect(oldParam);
		this._param = param;
		if (oldParam !== param) {
			detachParam(oldParam, this);
			if (!this.disposed) {
				attachParam(param, this);
			}
		}
		const keepZero = paramSwapHandler?.(this, oldParam, param) === true;
		if (!keepZero) {
			this.apply(param);
		}
		input.connect(this._param);
		return this;
	}

	dispose(): this {
		detachParam(this._param, this);
		paramDisposeHandler?.(this, this._param, this._swappable);
		super.dispose();
		if (this._swappable) {
			(this.input as GainNode).disconnect();
		}
		this._events.dispose();
		return this;
	}

	get defaultValue(): UnitMap[TypeName] {
		return this._toType(this._param.defaultValue);
	}

	//-------------------------------------
	// 	AUTOMATION CURVE CALCULATIONS
	// 	MIT License, copyright (c) 2014 Jordan Santell
	//-------------------------------------

	// Calculates the the value along the curve produced by setTargetAtTime
	protected _exponentialApproach(
		t0: number,
		v0: number,
		v1: number,
		timeConstant: number,
		t: number
	): number {
		return v1 + (v0 - v1) * Math.exp(-(t - t0) / timeConstant);
	}

	/**
	 * Per W3C Web Audio API spec, an exponential ramp holds `v0` constant on
	 * `[t0, t1)` when `v0 === 0` or `v0` and `v1` have strictly opposite signs.
	 */
	private _isConstantExponentialRamp(v0: number, v1: number): boolean {
		return v0 === 0 || (v1 !== 0 && v0 < 0 !== v1 < 0);
	}

	// Calculates the value along the curve produced by linearRampToValueAtTime
	protected _linearInterpolate(
		t0: number,
		v0: number,
		t1: number,
		v1: number,
		t: number
	): number {
		if (t >= t1) {
			return v1;
		}
		if (t <= t0) {
			return v0;
		}
		return v0 + (v1 - v0) * ((t - t0) / (t1 - t0));
	}

	// Calculates the value along the curve produced by exponentialRampToValueAtTime
	protected _exponentialInterpolate(
		t0: number,
		v0: number,
		t1: number,
		v1: number,
		t: number
	): number {
		if (t >= t1) {
			return v1;
		}
		if (t <= t0 || this._isConstantExponentialRamp(v0, v1)) {
			return v0;
		}
		return v0 * Math.pow(v1 / v0, (t - t0) / (t1 - t0));
	}
}
