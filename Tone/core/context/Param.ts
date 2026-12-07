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

interface RampAutomationEvent {
	type: "linearRampToValueAtTime" | "exponentialRampToValueAtTime";
	time: number;
	value: number;
	rampStartTime?: number;
}

interface NormalAutomationEvent {
	type: "setValueAtTime" | "cancelScheduledValues";
	time: number;
	value: number;
}
/**
 * The events on the automation
 */
export type AutomationEvent =
	| NormalAutomationEvent
	| RampAutomationEvent
	| TargetAutomationEvent;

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
	 * Cached native AudioParam range bounds, refreshed in {@link setParam}.
	 */
	private _nativeMinValue: number;
	private _nativeMaxValue: number;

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
		this._nativeMinValue = this._param.minValue;
		this._nativeMaxValue = this._param.maxValue;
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
			return this._nativeMinValue;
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
			return this._nativeMaxValue;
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
		const max = this.maxValue;
		const min = this.minValue;
		if (isDefined(max) && isDefined(min)) {
			assertRange(value, this._fromType(min), this._fromType(max));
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
		let numericValue = this._fromType(value);
		if (!(isFinite(numericValue) && isFinite(computedTime))) {
			throw new Error(
				`Invalid argument(s) to setValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(time)}`
			);
		}
		numericValue = this._assertRange(numericValue);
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
		const beforeIndex = this._events.searchIndex(computedTime);
		const before = this._events.getAt(beforeIndex);
		const after = this._events.getAt(beforeIndex + 1);
		return this._evalValueAtEvents(
			before,
			after,
			computedTime,
			beforeIndex
		);
	}

	/**
	 * Compute the raw (native AudioParam space) value immediately before
	 * the given timeline event takes effect, iteratively resolving any
	 * chain of preceding `setTargetAtTime` events.
	 */
	private _getValueBeforeEvent(event: AutomationEvent): number {
		let current: AutomationEvent | null = this._events.previousEvent(event);
		if (current === null) {
			return this._initialValue;
		}
		if (current.type !== "setTargetAtTime") {
			return current.value;
		}
		const targetChain: TargetAutomationEvent[] = [];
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
	 * Indexed variant of {@link _getValueBeforeEvent} that walks backwards via
	 * `Timeline.getAt()` without repeated binary searches.
	 */
	private _getValueBeforeEventAt(
		event: AutomationEvent,
		eventIndex: number
	): number {
		let index = eventIndex - 1;
		let current: AutomationEvent | null = this._events.getAt(index);
		if (current === null) {
			return this._initialValue;
		}
		if (current.type !== "setTargetAtTime") {
			return current.value;
		}
		const targetChain: TargetAutomationEvent[] = [];
		while (current !== null && current.type === "setTargetAtTime") {
			targetChain.push(current);
			index--;
			current = this._events.getAt(index);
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
		return this._evalValueAtEvents(before, after, computedTime, -1);
	}

	/**
	 * Internal helper shared by indexed and non-indexed curve evaluations.
	 * Pass `beforeIndex >= 0` when the logical timeline index of `before` is known.
	 */
	private _evalValueAtEvents(
		before: AutomationEvent | null,
		after: AutomationEvent | null,
		computedTime: number,
		beforeIndex: number
	): number {
		if (before === null) {
			if (
				after !== null &&
				(after.type === "linearRampToValueAtTime" ||
					after.type === "exponentialRampToValueAtTime")
			) {
				const startTime = after.rampStartTime ?? 0;
				return after.type === "linearRampToValueAtTime"
					? this._linearInterpolate(
							startTime,
							this._initialValue,
							after.time,
							after.value,
							computedTime
						)
					: this._exponentialInterpolate(
							startTime,
							this._initialValue,
							after.time,
							after.value,
							computedTime
						);
			}
			return this._initialValue;
		} else if (
			after !== null &&
			(after.type === "linearRampToValueAtTime" ||
				after.type === "exponentialRampToValueAtTime")
		) {
			const beforeValue =
				before.type === "setTargetAtTime"
					? beforeIndex >= 0
						? this._getValueBeforeEventAt(before, beforeIndex)
						: this._getValueBeforeEvent(before)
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
			const previousVal =
				beforeIndex >= 0
					? this._getValueBeforeEventAt(before, beforeIndex)
					: this._getValueBeforeEvent(before);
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

	/**
	 * Resolve the implicit start time used when a ramp is scheduled with no
	 * preceding timeline event. Subclasses indexed in another clock domain
	 * override this to stay in their own timeline units.
	 */
	protected _getUnanchoredRampStartTime(): number {
		return Math.max(this.context.currentTime, 0);
	}

	/**
	 * Whether `_prepareRampStart` should emit an implicit offline
	 * `setValueAtTime` anchor on `this._param` when scheduling an unanchored
	 * ramp after `t = 0`.
	 */
	protected _shouldAnchorOfflineRamp(): boolean {
		return true;
	}

	/**
	 * Resolve `rampStartTime` for a ramp event when no prior event exists at or
	 * before `computedTime` (per W3C Web Audio spec), reusing an earlier implicit
	 * anchor if a later ramp already established one. In `OfflineContext`, where
	 * `rawContext.currentTime` stays at 0 until rendering starts, also emit the
	 * implicit native anchor when scheduling after `t = 0`.
	 */
	private _prepareRampStart(
		computedTime: number,
		preservedRampStart?: number
	): number | undefined {
		if (preservedRampStart !== undefined) {
			return preservedRampStart;
		}
		if (this._events.length > 0) {
			let prevIndex = this._events.searchIndex(computedTime);
			while (prevIndex >= 0) {
				const prev = this._events.getAt(prevIndex);
				if (prev && prev.time <= computedTime) {
					return undefined;
				}
				prevIndex--;
			}
			const first = this._events.getAt(0);
			if (
				first &&
				(first.type === "linearRampToValueAtTime" ||
					first.type === "exponentialRampToValueAtTime") &&
				first.rampStartTime !== undefined &&
				first.rampStartTime <= computedTime
			) {
				return first.rampStartTime;
			}
		}
		const startTime = this._getUnanchoredRampStartTime();
		if (
			this._shouldAnchorOfflineRamp() &&
			!this.overridden &&
			this.context.isOffline &&
			startTime > 0 &&
			startTime <= computedTime &&
			this.context.rawContext.currentTime < startTime
		) {
			this._param.setValueAtTime(this._initialValue, startTime);
		}
		return startTime;
	}

	linearRampToValueAtTime(value: UnitMap[TypeName], endTime: Time): this {
		return this._scheduleLinearRamp(value, endTime);
	}

	private _scheduleLinearRamp(
		value: UnitMap[TypeName],
		endTime: Time,
		preservedRampStart?: number
	): this {
		let numericValue = this._fromType(value);
		const computedTime = this.toSeconds(endTime);
		if (!(isFinite(numericValue) && isFinite(computedTime))) {
			throw new Error(
				`Invalid argument(s) to linearRampToValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(endTime)}`
			);
		}
		numericValue = this._assertRange(numericValue);
		const rampStartTime = this._prepareRampStart(
			computedTime,
			preservedRampStart
		);
		this._events.add(
			rampStartTime !== undefined
				? {
						rampStartTime,
						time: computedTime,
						type: "linearRampToValueAtTime",
						value: numericValue,
					}
				: {
						time: computedTime,
						type: "linearRampToValueAtTime",
						value: numericValue,
					}
		);
		this.log(this.units, "linearRampToValueAtTime", value, computedTime);
		this._param.linearRampToValueAtTime(numericValue, computedTime);
		return this;
	}

	exponentialRampToValueAtTime(
		value: UnitMap[TypeName],
		endTime: Time
	): this {
		return this._scheduleExponentialRamp(value, endTime);
	}

	private _scheduleExponentialRamp(
		value: UnitMap[TypeName],
		endTime: Time,
		preservedRampStart?: number
	): this {
		const computedTime = this.toSeconds(endTime);
		if (this.overridden) {
			if (!isFinite(computedTime)) {
				throw new Error(
					`Invalid argument(s) to exponentialRampToValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(endTime)}`
				);
			}
			const rampStartTime = this._prepareRampStart(
				computedTime,
				preservedRampStart
			);
			this._events.add(
				rampStartTime !== undefined
					? {
							rampStartTime,
							time: computedTime,
							type: "linearRampToValueAtTime",
							value: 0,
						}
					: {
							time: computedTime,
							type: "linearRampToValueAtTime",
							value: 0,
						}
			);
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
				let prevIndex = this._events.searchIndex(computedTime);
				let prev = this._events.getAt(prevIndex);
				while (prev && prev.time > computedTime) {
					prevIndex--;
					prev = this._events.getAt(prevIndex);
				}
				if (prev !== null) {
					startVal =
						prev.type === "setTargetAtTime"
							? this._getValueBeforeEventAt(prev, prevIndex)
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
		numericValue = this._assertRange(numericValue);
		if (!(isFinite(numericValue) && isFinite(computedTime))) {
			throw new Error(
				`Invalid argument(s) to exponentialRampToValueAtTime: ${JSON.stringify(value)}, ${JSON.stringify(endTime)}`
			);
		}
		const rampStartTime = this._prepareRampStart(
			computedTime,
			preservedRampStart
		);
		// store the event
		this._events.add(
			rampStartTime !== undefined
				? {
						rampStartTime,
						time: computedTime,
						type: "exponentialRampToValueAtTime",
						value: numericValue,
					}
				: {
						time: computedTime,
						type: "exponentialRampToValueAtTime",
						value: numericValue,
					}
		);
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
		let numericValue = this._fromType(value);
		// The value will never be able to approach without timeConstant > 0.
		assert(
			isFinite(timeConstant) && timeConstant > 0,
			"timeConstant must be a number greater than 0"
		);
		const computedTime = this.toSeconds(startTime);
		numericValue = this._assertRange(numericValue);
		if (!(isFinite(numericValue) && isFinite(computedTime))) {
			throw new Error(
				`Invalid argument(s) to setTargetAtTime: ${JSON.stringify(value)}, ${JSON.stringify(startTime)}`
			);
		}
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
		if (
			!(
				isFinite(computedStartTime) &&
				computedStartTime >= 0 &&
				isFinite(computedDuration) &&
				computedDuration >= 0 &&
				isFinite(endTime) &&
				isFinite(scaling)
			)
		) {
			throw new Error(
				`Invalid argument(s) to setValueCurveAtTime: ${JSON.stringify(startTime)}, ${JSON.stringify(duration)}, ${JSON.stringify(scaling)}`
			);
		}
		const typedValues: UnitMap[TypeName][] = new Array(values.length);
		for (let i = 0; i < values.length; i++) {
			const numericValue = this._fromType(values[i]) * scaling;
			if (!isFinite(numericValue)) {
				throw new Error(
					`Invalid value in setValueCurveAtTime at index ${i}: ${JSON.stringify(values[i])}`
				);
			}
			const clampedValue = this._assertRange(numericValue);
			const typedValue = this._toType(clampedValue);
			const roundTripped = this._fromType(typedValue);
			if (!isFinite(roundTripped)) {
				throw new Error(
					`Invalid value in setValueCurveAtTime at index ${i}: ${JSON.stringify(values[i])}`
				);
			}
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
		if (!isFinite(computedTime)) {
			throw new Error(
				`Invalid argument to cancelScheduledValues: ${JSON.stringify(time)}`
			);
		}
		this._events.cancel(computedTime);
		this._param.cancelScheduledValues(computedTime);
		this.log(this.units, "cancelScheduledValues", computedTime);
		return this;
	}

	cancelAndHoldAtTime(time: Time): this {
		const computedTime = this.toSeconds(time);
		// remove the schedule events
		if (!isFinite(computedTime)) {
			throw new Error(
				`Invalid argument to cancelAndHoldAtTime: ${JSON.stringify(time)}`
			);
		}

		let beforeIndex = this._events.searchIndex(computedTime);
		let before = this._events.getAt(beforeIndex);
		let after = this._events.getAt(beforeIndex + 1);
		// Rewind past any strictly-future events matched only via EPSILON tolerance
		// (e.g. IEEE-754 0.1 * 0.9 > 0.09) so they are cancelled rather than resurrected.
		while (before && before.time > computedTime) {
			after = before;
			beforeIndex--;
			before = this._events.getAt(beforeIndex);
		}

		const valueAtTime = this.overridden
			? 0
			: this._evalValueAtEvents(
					before,
					after,
					Math.max(computedTime, 0),
					beforeIndex
				);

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
			const unanchoredRamp =
				before === null &&
				(after.type === "linearRampToValueAtTime" ||
					after.type === "exponentialRampToValueAtTime")
					? after
					: null;
			const explicitRampStart = unanchoredRamp?.rampStartTime;
			const preservedRampStart = unanchoredRamp
				? (explicitRampStart ?? 0)
				: undefined;
			const cancelBeforeRampStart =
				preservedRampStart !== undefined &&
				computedTime <= preservedRampStart;
			const useLinearHoldForExpRamp =
				after.type === "exponentialRampToValueAtTime" &&
				(valueAtTime === 0 ||
					this._isConstantExponentialRamp(
						before === null
							? this._initialValue
							: before.type === "setTargetAtTime"
								? this._getValueBeforeEventAt(
										before,
										beforeIndex
									)
								: before.value,
						after.value
					));
			this._param.cancelScheduledValues(
				cancelBeforeRampStart && explicitRampStart !== undefined
					? Math.min(explicitRampStart, after.time)
					: after.time
			);
			// cancel the next event(s)
			this._events.cancel(after.time);
			if (!cancelBeforeRampStart) {
				if (
					after.type === "linearRampToValueAtTime" ||
					useLinearHoldForExpRamp
				) {
					if (preservedRampStart !== undefined) {
						this._scheduleLinearRamp(
							this._toType(valueAtTime),
							computedTime,
							preservedRampStart
						);
					} else {
						this.linearRampToValueAtTime(
							this._toType(valueAtTime),
							computedTime
						);
					}
				} else if (after.type === "exponentialRampToValueAtTime") {
					if (preservedRampStart !== undefined) {
						this._scheduleExponentialRamp(
							this._toType(valueAtTime),
							computedTime,
							preservedRampStart
						);
					} else {
						this.exponentialRampToValueAtTime(
							this._toType(valueAtTime),
							computedTime
						);
					}
				}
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
		const nowIndex = this._events.searchIndex(now);
		const previousEvent = this._events.getAt(nowIndex);
		const nextEvent = this._events.getAt(nowIndex + 1);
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
		this._nativeMinValue = param.minValue;
		this._nativeMaxValue = param.maxValue;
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
