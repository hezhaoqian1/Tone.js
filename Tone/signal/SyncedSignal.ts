import "../core/clock/Transport.js";

import { AutomationEvent, Param } from "../core/context/Param.js";
import { InputNode, OutputNode } from "../core/context/ToneAudioNode.js";
import { TransportTimeClass } from "../core/type/TransportTime.js";
import {
	NormalRange,
	Seconds,
	Time,
	TransportTime,
	UnitMap,
	UnitName,
} from "../core/type/Units.js";
import { optionsFromArguments } from "../core/util/Defaults.js";
import { Signal, SignalOptions } from "./Signal.js";
import { ToneConstantSource } from "./ToneConstantSource.js";

/**
 * Internal Param subclass exposing exact sub-tick breakpoint and left-limit queries.
 */
class SyncedScheduleParam<
	TypeName extends UnitName = "number",
> extends Param<TypeName> {
	/**
	 * Collect distinct event times strictly inside (startTime, endTime) along with
	 * whether a discrete setValueAtTime occurs at each breakpoint.
	 */
	getWindowEvents(
		startTime: Seconds,
		endTime: Seconds
	): Array<{ time: Seconds; hasStep: boolean }> {
		const breakpoints: Array<{ time: Seconds; hasStep: boolean }> = [];
		this._events.forEachBetween(startTime, endTime + 1e-5, (event) => {
			if (event.time <= startTime || event.time >= endTime) {
				return;
			}
			const isStep = event.type === "setValueAtTime";
			const last = breakpoints[breakpoints.length - 1];
			if (last && last.time === event.time) {
				last.hasStep = last.hasStep || isStep;
			} else {
				breakpoints.push({ time: event.time, hasStep: isStep });
			}
		});
		return breakpoints;
	}

	/**
	 * Evaluate the exact left-hand limit of the automation curve at `time` (excluding
	 * any discrete step that occurs at `time`, while preserving ramp endpoints at `time`).
	 */
	getValueBefore(time: Seconds): UnitMap[TypeName] {
		const computedTime = Math.max(time, 0);
		let after: AutomationEvent | null = this._events.getAfter(computedTime);
		let before: AutomationEvent | null = this._events.get(computedTime);
		while (before && before.time >= computedTime) {
			after = before;
			before = this._events.previousEvent(before);
		}
		let value = this._initialValue;
		if (before === null) {
			value = this._initialValue;
		} else if (
			after !== null &&
			(after.type === "linearRampToValueAtTime" ||
				after.type === "exponentialRampToValueAtTime")
		) {
			let beforeValue = before.value;
			if (before.type === "setTargetAtTime") {
				const previous = this._events.previousEvent(before);
				beforeValue =
					previous === null ? this._initialValue : previous.value;
			}
			if (after.type === "linearRampToValueAtTime") {
				value = this._linearInterpolate(
					before.time,
					beforeValue,
					after.time,
					after.value,
					computedTime
				);
			} else {
				value = this._exponentialInterpolate(
					before.time,
					beforeValue,
					after.time,
					after.value,
					computedTime
				);
			}
		} else if (before.type === "setTargetAtTime") {
			const previous = this._events.previousEvent(before);
			const previousVal =
				previous === null ? this._initialValue : previous.value;
			value = this._exponentialApproach(
				before.time,
				previousVal,
				before.value,
				before.constant,
				computedTime
			);
		} else {
			value = before.value;
		}
		return this._toType(value);
	}
}

/**
 * Adds the ability to synchronize the signal to the {@link TransportInstance}
 * @category Signal
 */
export class SyncedSignal<
	TypeName extends UnitName = "number",
> extends Signal<TypeName> {
	readonly name: string = "SyncedSignal";

	/**
	 * Don't override when something is connected to the input
	 */
	readonly override = false;

	readonly input: InputNode;
	readonly output: OutputNode;

	/**
	 * Placeholder GainNode whose AudioParam backs the Transport-time schedule Param.
	 */
	private _scheduleGain: GainNode;

	/**
	 * Typed reference to the Transport-time schedule Param.
	 */
	private _scheduleParam: SyncedScheduleParam<TypeName>;

	/**
	 * Keep track of the last value as an optimization.
	 */
	private _lastVal: UnitMap[TypeName];

	/**
	 * Last audio time scheduled on the output ConstantSource offset, used to avoid
	 * out-of-order sub-ULP scheduling and to pin ramp start anchors after flat spans.
	 */
	private _lastScheduledEndTime = -1;

	/**
	 * The ID returned from scheduleRepeat
	 */
	private _synced: number;

	/**
	 * Remember the callback value
	 */
	private _syncedCallback: (time: Seconds) => void;

	/**
	 * @param value Initial value of the signal
	 * @param units The unit name, e.g. "frequency"
	 */
	constructor(value?: UnitMap[TypeName], units?: TypeName);
	constructor(options?: Partial<SignalOptions<TypeName>>);
	constructor() {
		const options = optionsFromArguments(Signal.getDefaults(), arguments, [
			"value",
			"units",
		]) as SignalOptions<TypeName>;
		super(options);

		this._lastVal = options.value;
		this._synced = this.context.transport.scheduleRepeat(
			this._onTick.bind(this),
			"1i"
		);

		this._syncedCallback = this._anchorValue.bind(this);
		this.context.transport.on("start", this._syncedCallback);
		this.context.transport.on("pause", this._syncedCallback);
		this.context.transport.on("stop", this._syncedCallback);
		this.context.transport.on("ticks", this._syncedCallback);

		// Dispose the un-synced ConstantSource created by Signal's constructor and
		// keep the Transport-time automation schedule on a placeholder Param.
		const initialSource = this._constantSource;
		this._scheduleGain = this.context.createGain();
		this.input =
			this._param =
			this._scheduleParam =
				new SyncedScheduleParam<TypeName>({
					context: this.context,
					convert: options.convert,
					maxValue: options.maxValue,
					minValue: options.minValue,
					param: this._scheduleGain.gain,
					units: options.units,
					value: options.value,
				});
		initialSource.dispose();

		// create the output source driven by Transport ticks
		this._constantSource = this.output = new ToneConstantSource<TypeName>({
			context: this.context,
			convert: options.convert,
			maxValue: options.maxValue,
			minValue: options.minValue,
			offset: options.value,
			units: options.units,
		}).start(0);
		this.setValueAtTime(options.value, 0);
	}

	/**
	 * Callback which is invoked every tick.
	 */
	private _onTick(time: Seconds): void {
		const transport = this.context.transport;
		const s0 = transport.getSecondsAtTime(time);
		const safeTime = Math.max(time, this._lastScheduledEndTime);
		const val0 = super.getValueAtTime(s0);

		if (this._lastVal !== val0) {
			this._lastVal = val0;
			this._constantSource.offset.setValueAtTime(val0, safeTime);
			this._lastScheduledEndTime = safeTime;
		}

		// Schedule sub-tick steps and piecewise-linear ramps across this single tick window.
		const tickDur = transport.bpm.getDurationOfTicks(1, time);
		if (!isFinite(tickDur) || tickDur <= 0) {
			return;
		}
		let s1 = s0 + tickDur;
		if (transport.loop) {
			const loopEnd = this.toSeconds(transport.loopEnd);
			if (s0 < loopEnd && s1 > loopEnd) {
				s1 = loopEnd;
			}
		}
		if (s1 <= s0) {
			return;
		}

		const breakpoints = this._scheduleParam.getWindowEvents(s0, s1);

		let curS = s0;
		let curT = safeTime;
		let curVal = val0;

		const emitRampIfChanged = (
			targetVal: UnitMap[TypeName],
			targetT: Seconds
		): void => {
			if (targetVal !== curVal && targetT > curT) {
				// Pin the ramp start point if the previous interval was flat (unscheduled)
				if (this._lastScheduledEndTime < curT) {
					this._constantSource.offset.setValueAtTime(curVal, curT);
				}
				this._constantSource.offset.linearRampToValueAtTime(
					targetVal,
					targetT
				);
				curVal = targetVal;
				this._lastVal = targetVal;
				this._lastScheduledEndTime = targetT;
			}
		};

		for (const bp of breakpoints) {
			const tEvent = safeTime + (bp.time - s0);
			if (bp.hasStep) {
				const valBefore = this._scheduleParam.getValueBefore(bp.time);
				emitRampIfChanged(valBefore, tEvent);
				const valAt = super.getValueAtTime(bp.time);
				if (valAt !== curVal || this._lastScheduledEndTime < tEvent) {
					this._constantSource.offset.setValueAtTime(valAt, tEvent);
					curVal = valAt;
					this._lastVal = valAt;
					this._lastScheduledEndTime = tEvent;
				}
			} else {
				const valAt = super.getValueAtTime(bp.time);
				emitRampIfChanged(valAt, tEvent);
			}
			curS = bp.time;
			curT = tEvent;
		}

		const tEnd = safeTime + (s1 - s0);
		if (s1 > curS) {
			const valEnd = this._scheduleParam.getValueBefore(s1);
			emitRampIfChanged(valEnd, tEnd);
		}
	}

	/**
	 * Anchor the value at the start and stop of the Transport
	 */
	private _anchorValue(time: Seconds): void {
		const val = super.getValueAtTime(
			this.context.transport.getSecondsAtTime(time)
		);
		this._lastVal = val;
		this._lastScheduledEndTime = time;
		this._constantSource.offset.cancelAndHoldAtTime(time);
		this._constantSource.offset.setValueAtTime(val, time);
	}

	get value(): UnitMap[TypeName] {
		return super.getValueAtTime(this.context.transport.seconds);
	}
	set value(value: UnitMap[TypeName]) {
		const transportTime = this.context.transport.seconds;
		super.cancelScheduledValues(transportTime);
		super.setValueAtTime(value, transportTime);
		if (this.context.transport.state !== "started") {
			this._anchorValue(this.now());
		}
	}

	getValueAtTime(time: TransportTime): UnitMap[TypeName] {
		const computedTime = new TransportTimeClass(
			this.context,
			time
		).toSeconds();
		return super.getValueAtTime(computedTime);
	}

	setValueAtTime(value: UnitMap[TypeName], time: TransportTime) {
		const computedTime = new TransportTimeClass(
			this.context,
			time
		).toSeconds();
		super.setValueAtTime(value, computedTime);
		return this;
	}

	linearRampToValueAtTime(value: UnitMap[TypeName], time: TransportTime) {
		const computedTime = new TransportTimeClass(
			this.context,
			time
		).toSeconds();
		super.linearRampToValueAtTime(value, computedTime);
		return this;
	}

	exponentialRampToValueAtTime(
		value: UnitMap[TypeName],
		time: TransportTime
	) {
		const computedTime = new TransportTimeClass(
			this.context,
			time
		).toSeconds();
		super.exponentialRampToValueAtTime(value, computedTime);
		return this;
	}

	setTargetAtTime(
		value,
		startTime: TransportTime,
		timeConstant: number
	): this {
		const computedTime = new TransportTimeClass(
			this.context,
			startTime
		).toSeconds();
		super.setTargetAtTime(value, computedTime, timeConstant);
		return this;
	}

	cancelScheduledValues(startTime: TransportTime): this {
		const computedTime = new TransportTimeClass(
			this.context,
			startTime
		).toSeconds();
		super.cancelScheduledValues(computedTime);
		return this;
	}

	setValueCurveAtTime(
		values: UnitMap[TypeName][],
		startTime: TransportTime,
		duration: Time,
		scaling: NormalRange
	): this {
		const computedTime = new TransportTimeClass(
			this.context,
			startTime
		).toSeconds();
		duration = this.toSeconds(duration);
		super.setValueCurveAtTime(values, computedTime, duration, scaling);
		return this;
	}

	cancelAndHoldAtTime(time: TransportTime): this {
		const computedTime = new TransportTimeClass(
			this.context,
			time
		).toSeconds();
		super.cancelAndHoldAtTime(computedTime);
		return this;
	}

	setRampPoint(time: TransportTime): this {
		const computedTime = new TransportTimeClass(
			this.context,
			time
		).toSeconds();
		super.setRampPoint(computedTime);
		return this;
	}

	exponentialRampTo(
		value: UnitMap[TypeName],
		rampTime: Time,
		startTime?: TransportTime
	): this {
		const computedTime = new TransportTimeClass(
			this.context,
			startTime
		).toSeconds();
		super.exponentialRampTo(value, rampTime, computedTime);
		return this;
	}

	linearRampTo(
		value: UnitMap[TypeName],
		rampTime: Time,
		startTime?: TransportTime
	): this {
		const computedTime = new TransportTimeClass(
			this.context,
			startTime
		).toSeconds();
		super.linearRampTo(value, rampTime, computedTime);
		return this;
	}

	targetRampTo(
		value: UnitMap[TypeName],
		rampTime: Time,
		startTime?: TransportTime
	): this {
		const computedTime = new TransportTimeClass(
			this.context,
			startTime
		).toSeconds();
		super.targetRampTo(value, rampTime, computedTime);
		return this;
	}

	exponentialApproachValueAtTime(
		value: UnitMap[TypeName],
		time: TransportTime,
		rampTime: Time
	): this {
		const computedTime = new TransportTimeClass(
			this.context,
			time
		).toSeconds();
		super.exponentialApproachValueAtTime(value, computedTime, rampTime);
		return this;
	}

	rampTo(
		value: UnitMap[TypeName],
		rampTime: Time = 0.1,
		startTime?: TransportTime
	): this {
		const computedTime = new TransportTimeClass(
			this.context,
			startTime
		).toSeconds();
		super.rampTo(value, rampTime, computedTime);
		return this;
	}

	dispose(): this {
		super.dispose();
		this.context.transport.clear(this._synced);
		this.context.transport.off("start", this._syncedCallback);
		this.context.transport.off("pause", this._syncedCallback);
		this.context.transport.off("stop", this._syncedCallback);
		this.context.transport.off("ticks", this._syncedCallback);
		this._scheduleGain.disconnect();
		return this;
	}
}
