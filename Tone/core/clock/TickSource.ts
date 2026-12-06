import {
	ToneWithContext,
	ToneWithContextOptions,
} from "../context/ToneWithContext.js";
import { Seconds, Ticks, Time } from "../type/Units.js";
import { optionsFromArguments } from "../util/Defaults.js";
import { readOnly } from "../util/Interface.js";
import { GT } from "../util/Math.js";
import {
	PlaybackState,
	StateTimeline,
	StateTimelineEvent,
} from "../util/StateTimeline.js";
import { Timeline, TimelineEvent } from "../util/Timeline.js";
import { isDefined } from "../util/TypeCheck.js";
import { TickParam } from "./TickParam.js";
import { TickSignal } from "./TickSignal.js";

interface TickSourceOptions extends ToneWithContextOptions {
	frequency: number;
	units: "bpm" | "hertz";
}

interface TickSourceOffsetEvent extends TimelineEvent {
	ticks: number;
	time: number;
	seconds: number;
}

interface TickSourceTicksAtTimeEvent extends TimelineEvent {
	event: StateTimelineEvent;
	state: PlaybackState;
	time: number;
	ticks: number;
}

interface TickSourceSecondsAtTimeEvent extends TimelineEvent {
	event: StateTimelineEvent;
	state: PlaybackState;
	time: number;
	seconds: number;
}

/**
 * Uses [TickSignal](TickSignal) to track elapsed ticks with complex automation curves.
 */
export class TickSource<
	TypeName extends "bpm" | "hertz",
> extends ToneWithContext<TickSourceOptions> {
	readonly name: string = "TickSource";

	/**
	 * The frequency the callback function should be invoked.
	 */
	readonly frequency: TickSignal<TypeName>;

	/**
	 * The state timeline
	 */
	private _state: StateTimeline = new StateTimeline();

	/**
	 * The offset values of the ticks
	 */
	private _tickOffset: Timeline<TickSourceOffsetEvent> = new Timeline();

	/**
	 * Memoized values of getTicksAtTime at events with state other than "started"
	 */
	private _ticksAtTime: Timeline<TickSourceTicksAtTimeEvent> =
		new Timeline<TickSourceTicksAtTimeEvent>();

	/**
	 * Memoized values of getSecondsAtTime at events with state other than "started"
	 */
	private _secondsAtTime: Timeline<TickSourceSecondsAtTimeEvent> =
		new Timeline<TickSourceSecondsAtTimeEvent>();

	/**
	 * Last observed version of `this.frequency` used to invalidate cached memos.
	 */
	private _frequencyVersion = -1;

	/**
	 * Monotonically incremented whenever `this._state` is mutated.
	 */
	private _stateVersion = 0;

	/**
	 * @param frequency The initial frequency that the signal ticks at
	 */
	constructor(frequency?: number);
	constructor(options?: Partial<TickSourceOptions>);
	constructor() {
		const options = optionsFromArguments(
			TickSource.getDefaults(),
			arguments,
			["frequency"]
		);
		super(options);

		this.frequency = new TickSignal({
			context: this.context,
			units: options.units as TypeName,
			value: options.frequency,
		});
		readOnly(this, "frequency");

		// set the initial state
		this._state.setStateAtTime("stopped", 0);
		// add the first event
		this.setTicksAtTime(0, 0);
	}

	static getDefaults(): TickSourceOptions {
		return Object.assign(
			{
				frequency: 1,
				units: "hertz" as const,
			},
			ToneWithContext.getDefaults()
		);
	}

	/**
	 * Returns the playback state of the source, either "started", "stopped" or "paused".
	 */
	get state(): PlaybackState {
		return this.getStateAtTime(this.now());
	}

	/**
	 * Start the clock at the given time. Optionally pass in an offset
	 * of where to start the tick counter from.
	 * @param  time    The time the clock should start
	 * @param offset The number of ticks to start the source at
	 */
	start(time: Time, offset?: Ticks): this {
		const computedTime = this.toSeconds(time);
		if (this._state.getValueAtTime(computedTime) !== "started") {
			this._state.setStateAtTime("started", computedTime);
			if (isDefined(offset)) {
				this.setTicksAtTime(offset, computedTime);
			}
			this._ticksAtTime.cancel(computedTime);
			this._secondsAtTime.cancel(computedTime);
			this._stateVersion++;
		}
		return this;
	}

	/**
	 * Find the latest state event with exact timestamp <= computedTime.
	 */
	private _getExactStateEventAtOrBefore(
		computedTime: Seconds
	): StateTimelineEvent | null {
		let event = this._state.get(computedTime);
		while (event && event.time > computedTime) {
			event = this._state.previousEvent(event);
		}
		return event;
	}

	/**
	 * Stop the clock. Stopping the clock resets the tick counter to 0.
	 * @param time The time when the clock should stop.
	 * @param replacePreviousStop Whether an earlier scheduled stop at or before `time` should be replaced.
	 */
	stop(time: Time, replacePreviousStop = true): this {
		const computedTime = this.toSeconds(time);
		// cancel the previous stop
		if (replacePreviousStop) {
			const event = this._getExactStateEventAtOrBefore(computedTime);
			if (event && event.state === "stopped" && event.time > 0) {
				this._tickOffset.cancel(event.time);
				this._state.cancel(event.time);
				this._ticksAtTime.cancel(event.time);
				this._secondsAtTime.cancel(event.time);
			}
		}
		this._state.cancel(computedTime);
		this._state.setStateAtTime("stopped", computedTime);
		this.setTicksAtTime(0, computedTime);
		this._ticksAtTime.cancel(computedTime);
		this._secondsAtTime.cancel(computedTime);
		this._stateVersion++;
		return this;
	}

	/**
	 * Pause the clock. Pausing does not reset the tick counter.
	 * @param time The time when the clock should stop.
	 */
	pause(time: Time): this {
		const computedTime = this.toSeconds(time);
		if (this._state.getValueAtTime(computedTime) === "started") {
			this._state.setStateAtTime("paused", computedTime);
			this._ticksAtTime.cancel(computedTime);
			this._secondsAtTime.cancel(computedTime);
			this._stateVersion++;
		}
		return this;
	}

	/**
	 * Cancel start/stop/pause and setTickAtTime events scheduled after the given time.
	 * @param time When to clear the events after
	 */
	cancel(time: Time): this {
		time = this.toSeconds(time);
		this._state.cancel(time);
		this._tickOffset.cancel(time);
		this._ticksAtTime.cancel(time);
		this._secondsAtTime.cancel(time);
		this._stateVersion++;
		return this;
	}

	/**
	 * Clear cached tick/second memos whenever the underlying frequency schedule changes.
	 */
	private _invalidateMemosIfFrequencyChanged(): void {
		const version = this.frequency.version;
		if (version !== this._frequencyVersion) {
			this._frequencyVersion = version;
			this._ticksAtTime.cancel(0);
			this._secondsAtTime.cancel(0);
		}
	}

	/**
	 * Find the latest "stopped" state event with exact timestamp <= computedTime.
	 */
	private _getLastStopAtOrBefore(computedTime: Seconds): StateTimelineEvent {
		let ev: StateTimelineEvent | null | undefined =
			this._state.getLastState("stopped", computedTime);
		while (ev && ev.time > computedTime) {
			ev = this._state.previousEvent(ev);
			while (ev && ev.state !== "stopped") {
				ev = this._state.previousEvent(ev);
			}
		}
		return ev ?? { state: "stopped", time: 0 };
	}

	/**
	 * Find the latest tick offset event with exact timestamp <= computedTime.
	 */
	private _getOffsetAtOrBefore(
		computedTime: Seconds
	): TickSourceOffsetEvent | null {
		let ev = this._tickOffset.get(computedTime);
		while (ev && ev.time > computedTime) {
			ev = this._tickOffset.previousEvent(ev);
		}
		return ev;
	}

	/**
	 * Get the elapsed ticks at the given time
	 * @param  time  When to get the tick value
	 * @return The number of ticks
	 */
	getTicksAtTime(time?: Time): Ticks {
		const computedTime = this.toSeconds(time);
		this._invalidateMemosIfFrequencyChanged();
		const stopEvent = this._getLastStopAtOrBefore(computedTime);

		// get previously memoized ticks if available and not superseded by a later stop
		let rawMemo = this._ticksAtTime.get(computedTime);
		while (rawMemo && rawMemo.time > computedTime) {
			rawMemo = this._ticksAtTime.previousEvent(rawMemo);
		}
		const memoizedEvent =
			rawMemo && rawMemo.time >= stopEvent.time ? rawMemo : null;

		// keep track of the previous offset event
		let lastState: StateTimelineEvent = memoizedEvent
			? memoizedEvent
			: stopEvent;
		let elapsedTicks = memoizedEvent ? memoizedEvent.ticks : 0;
		let eventToMemoize: TickSourceTicksAtTimeEvent | null = null;

		// iterate through all the events since the last stop or memo without mutating _state
		let passedMemo = memoizedEvent === null;
		this._state.forEachBetween(lastState.time, computedTime + 1e-5, (e) => {
			if (e.time < lastState.time || e.time > computedTime) {
				return;
			}
			if (memoizedEvent && !passedMemo) {
				if (e === memoizedEvent.event) {
					passedMemo = true;
					return;
				}
				if (!GT(e.time, memoizedEvent.time)) {
					return;
				}
				passedMemo = true;
			}
			let periodStartTime = lastState.time;
			// if there is an offset event in this period use that
			const offsetEvent = this._getOffsetAtOrBefore(e.time);
			if (offsetEvent && offsetEvent.time >= lastState.time) {
				elapsedTicks = offsetEvent.ticks;
				periodStartTime = offsetEvent.time;
			}
			if (lastState.state === "started" && e.state !== "started") {
				elapsedTicks +=
					this.frequency.getTicksAtTime(e.time) -
					this.frequency.getTicksAtTime(periodStartTime);
				eventToMemoize = {
					event: e,
					state: e.state,
					time: e.time,
					ticks: elapsedTicks,
				};
			}
			lastState = e;
		});

		// handle the final interval [lastState.time, computedTime]
		let periodStartTime = lastState.time;
		const offsetEvent = this._getOffsetAtOrBefore(computedTime);
		if (offsetEvent && offsetEvent.time >= lastState.time) {
			elapsedTicks = offsetEvent.ticks;
			periodStartTime = offsetEvent.time;
		}
		if (lastState.state === "started") {
			elapsedTicks +=
				this.frequency.getTicksAtTime(computedTime) -
				this.frequency.getTicksAtTime(periodStartTime);
		}

		// memoize the ticks at the most recent event with state other than "started"
		if (eventToMemoize) {
			this._ticksAtTime.add(eventToMemoize);
		}

		// return the ticks
		return elapsedTicks;
	}

	/**
	 * The number of times the callback was invoked. Starts counting at 0
	 * and increments after the callback was invoked. Returns -1 when stopped.
	 */
	get ticks(): Ticks {
		return this.getTicksAtTime(this.now());
	}
	set ticks(t: Ticks) {
		this.setTicksAtTime(t, this.now());
	}

	/**
	 * The time since ticks=0 that the TickSource has been running. Accounts
	 * for tempo curves
	 */
	get seconds(): Seconds {
		return this.getSecondsAtTime(this.now());
	}
	set seconds(s: Seconds) {
		const now = this.now();
		const ticks = this.frequency.timeToTicks(s, now);
		this.setTicksAtTime(ticks, now);
	}

	/**
	 * Return the elapsed seconds at the given time.
	 * @param  time  When to get the elapsed seconds
	 * @return  The number of elapsed seconds
	 */
	getSecondsAtTime(time: Time): Seconds {
		const computedTime = this.toSeconds(time);
		this._invalidateMemosIfFrequencyChanged();
		const stopEvent = this._getLastStopAtOrBefore(computedTime);

		// get previously memoized seconds if available and not superseded by a later stop
		let rawMemo = this._secondsAtTime.get(computedTime);
		while (rawMemo && rawMemo.time > computedTime) {
			rawMemo = this._secondsAtTime.previousEvent(rawMemo);
		}
		const memoizedEvent =
			rawMemo && rawMemo.time >= stopEvent.time ? rawMemo : null;

		// keep track of the previous offset event
		let lastState: StateTimelineEvent = memoizedEvent
			? memoizedEvent
			: stopEvent;
		let elapsedSeconds = memoizedEvent ? memoizedEvent.seconds : 0;
		let eventToMemoize: TickSourceSecondsAtTimeEvent | null = null;

		// iterate through all the events since the last stop or memo without mutating _state
		let passedMemo = memoizedEvent === null;
		this._state.forEachBetween(lastState.time, computedTime + 1e-5, (e) => {
			if (e.time < lastState.time || e.time > computedTime) {
				return;
			}
			if (memoizedEvent && !passedMemo) {
				if (e === memoizedEvent.event) {
					passedMemo = true;
					return;
				}
				if (!GT(e.time, memoizedEvent.time)) {
					return;
				}
				passedMemo = true;
			}
			let periodStartTime = lastState.time;
			// if there is an offset event in this period use that
			const offsetEvent = this._getOffsetAtOrBefore(e.time);
			if (offsetEvent && offsetEvent.time >= lastState.time) {
				elapsedSeconds = offsetEvent.seconds;
				periodStartTime = offsetEvent.time;
			}
			if (lastState.state === "started" && e.state !== "started") {
				elapsedSeconds += e.time - periodStartTime;
				eventToMemoize = {
					event: e,
					state: e.state,
					time: e.time,
					seconds: elapsedSeconds,
				};
			}
			lastState = e;
		});

		// handle the final interval [lastState.time, computedTime]
		let periodStartTime = lastState.time;
		const offsetEvent = this._getOffsetAtOrBefore(computedTime);
		if (offsetEvent && offsetEvent.time >= lastState.time) {
			elapsedSeconds = offsetEvent.seconds;
			periodStartTime = offsetEvent.time;
		}
		if (lastState.state === "started") {
			elapsedSeconds += computedTime - periodStartTime;
		}

		// memoize the seconds at the most recent event with state other than "started"
		if (eventToMemoize) {
			this._secondsAtTime.add(eventToMemoize);
		}

		// return the seconds
		return elapsedSeconds;
	}

	/**
	 * Set the clock's ticks at the given time.
	 * @param  ticks The tick value to set
	 * @param  time  When to set the tick value
	 */
	setTicksAtTime(ticks: Ticks, time: Time): this {
		time = this.toSeconds(time);
		this._tickOffset.cancel(time);
		this._tickOffset.add({
			seconds: this.frequency.getDurationOfTicks(ticks, time),
			ticks,
			time,
		});
		this._ticksAtTime.cancel(time);
		this._secondsAtTime.cancel(time);
		return this;
	}

	/**
	 * Returns the scheduled state at the given time.
	 * @param  time  The time to query.
	 */
	getStateAtTime(time: Time): PlaybackState {
		time = this.toSeconds(time);
		return this._state.getValueAtTime(time);
	}

	/**
	 * Get the time of the given tick. The second argument
	 * is when to test before. Since ticks can be set (with setTicksAtTime)
	 * there may be multiple times for a given tick value.
	 * @param  tick The tick number.
	 * @param  before When to measure the tick value from.
	 * @return The time of the tick
	 */
	getTimeOfTick(tick: Ticks, before = this.now()): Seconds {
		const offset = this._tickOffset.get(before);
		const event = this._state.get(before);
		const startTime = Math.max(offset?.time ?? 0, event?.time ?? 0);
		const ticksAtStart = this.getTicksAtTime(startTime);
		const absoluteTicks =
			this.frequency.getTicksAtTime(startTime) + tick - ticksAtStart;
		return this.frequency.getTimeOfTick(absoluteTicks);
	}

	/**
	 * Partition [startTime, endTime) into exact half-open "started" segments
	 * [segStart, segEnd) using exact timestamps rather than Timeline EPSILON.
	 */
	private _getStartedSegments(
		startTime: Seconds,
		endTime: Seconds
	): Array<{
		originTime: Seconds;
		segStart: Seconds;
		segEnd: Seconds;
		stopTime?: Seconds;
	}> {
		// Find the active state at exact startTime (walking back past any events
		// with event.time > startTime that _state.get matched within EPSILON).
		let lastStateEvent = this._state.get(startTime);
		while (lastStateEvent && lastStateEvent.time > startTime) {
			lastStateEvent = this._state.previousEvent(lastStateEvent);
		}

		const segments: Array<{
			originTime: Seconds;
			segStart: Seconds;
			segEnd: Seconds;
			stopTime?: Seconds;
		}> = [];
		let nextStopTime: Seconds | undefined;
		// Pad endTime past Timeline's EPSILON so transitions in
		// (endTime - EPSILON, endTime) are not dropped and any stop/pause in
		// [endTime, endTime + 1e-5) is visible to guard 1-ULP rounding below stopTime.
		this._state.forEachBetween(startTime, endTime + 1e-5, (event) => {
			if (event.time <= startTime) {
				return;
			}
			if (event.time >= endTime) {
				if (nextStopTime === undefined) {
					nextStopTime = event.time;
				}
				return;
			}
			if (lastStateEvent?.state === "started") {
				segments.push({
					originTime: lastStateEvent.time,
					segStart: Math.max(lastStateEvent.time, startTime),
					segEnd: event.time,
					stopTime: event.time,
				});
			}
			lastStateEvent = event;
		});
		if (lastStateEvent?.state === "started") {
			segments.push({
				originTime: lastStateEvent.time,
				segStart: Math.max(lastStateEvent.time, startTime),
				segEnd: endTime,
				stopTime: nextStopTime,
			});
		}
		return segments;
	}

	/**
	 * Find the earliest time at or after `originTime` when `this.frequency` is
	 * positive or begins ramping strictly positive, or `Infinity` if it stays 0.
	 */
	private _getFrequencyResumeTimeAt(originTime: Seconds): Seconds {
		if (this.frequency.input instanceof TickParam) {
			return this.frequency.input.getResumeTimeAt(originTime);
		}
		return this.frequency.getValueAtTime(originTime) > 0
			? originTime
			: this.frequency.getTimeOfTick(
					this.frequency.getTicksAtTime(originTime)
				);
	}

	/**
	 * Invoke the callback at ticks within [startTime, endTime) until either
	 * the range finishes or the state or frequency timeline is mutated during
	 * a callback. Returns the timestamp of the tick that mutated state or
	 * frequency, or null if the range completed without mutation.
	 * @internal
	 */
	forEachTickUntilStateChange(
		startTime: Seconds,
		endTime: Seconds,
		callback: (when: Seconds, ticks: Ticks) => void,
		minExclusiveTime: Seconds | null = null
	): Seconds | null {
		if (!(startTime < endTime) || this.disposed) {
			return null;
		}

		const stateVersion = this._stateVersion;
		const frequencyVersion = this.frequency.version;
		const segments = this._getStartedSegments(startTime, endTime);
		let error: Error | null = null;
		let mutatedAt: Seconds | null = null;

		for (const { originTime, segStart, segEnd, stopTime } of segments) {
			const origin = this.frequency.getTicksAtTime(originTime);
			const firstTickTime = this._getFrequencyResumeTimeAt(originTime);
			if (!isFinite(firstTickTime) || firstTickTime >= segEnd) {
				continue;
			}
			const stopCutoff =
				stopTime !== undefined
					? stopTime - Math.max(1e-12, Math.abs(stopTime) * 1e-12)
					: undefined;
			let t = Math.max(
				0,
				Math.floor(this.frequency.getTicksAtTime(segStart) - origin) - 1
			);
			while (true) {
				const time =
					t === 0
						? firstTickTime
						: this.frequency.getTimeOfTick(origin + t);
				t++;
				if (
					!isFinite(time) ||
					time >= segEnd ||
					(stopCutoff !== undefined && time >= stopCutoff)
				) {
					break;
				}
				if (
					time < segStart ||
					(minExclusiveTime !== null && !GT(time, minExclusiveTime))
				) {
					continue;
				}
				try {
					callback(time, Math.round(this.getTicksAtTime(time)));
				} catch (e) {
					error = e as Error;
					break;
				}
				if (this.disposed) {
					break;
				}
				if (
					this._stateVersion !== stateVersion ||
					this.frequency.version !== frequencyVersion
				) {
					mutatedAt = time;
					break;
				}
			}
			if (error || this.disposed || mutatedAt !== null) {
				break;
			}
		}

		if (error) {
			throw error;
		}

		return mutatedAt;
	}

	/**
	 * Invoke the callback event at all scheduled ticks between the
	 * start time and the end time
	 * @param  startTime  The beginning of the search range
	 * @param  endTime    The end of the search range
	 * @param  callback   The callback to invoke with each tick
	 */
	forEachTickBetween(
		startTime: number,
		endTime: number,
		callback: (when: Seconds, ticks: Ticks) => void
	): this {
		if (endTime <= startTime) {
			return this;
		}

		let cursor = startTime;
		let minNextTime: Seconds | null = null;

		while (cursor < endTime && !this.disposed) {
			const mutatedAt = this.forEachTickUntilStateChange(
				cursor,
				endTime,
				callback,
				minNextTime
			);
			if (mutatedAt === null) {
				break;
			}
			cursor = mutatedAt;
			minNextTime = mutatedAt;
		}

		return this;
	}

	/**
	 * Clean up
	 */
	dispose(): this {
		super.dispose();
		this._state.dispose();
		this._tickOffset.dispose();
		this._ticksAtTime.dispose();
		this._secondsAtTime.dispose();
		this.frequency.dispose();
		return this;
	}
}
