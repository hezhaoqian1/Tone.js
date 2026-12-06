import {
	ToneWithContext,
	ToneWithContextOptions,
} from "../context/ToneWithContext.js";
import { Frequency, Hertz, Seconds, Ticks, Time } from "../type/Units.js";
import { assertContextRunning } from "../util/Debug.js";
import { optionsFromArguments } from "../util/Defaults.js";
import { Emitter } from "../util/Emitter.js";
import { noOp, readOnly } from "../util/Interface.js";
import {
	PlaybackState,
	StateTimeline,
	StateTimelineEvent,
} from "../util/StateTimeline.js";
import { TickSignal } from "./TickSignal.js";
import { TickSource } from "./TickSource.js";

type ClockCallback = (time: Seconds, ticks?: Ticks) => void;

interface ClockOptions extends ToneWithContextOptions {
	frequency: Hertz;
	callback: ClockCallback;
	units: "hertz" | "bpm";
}

type ClockEvent = "start" | "stop" | "pause";

/**
 * A sample-accurate clock that provides a callback at a given rate.
 *
 * While the callback is not sample-accurate (it is susceptible to
 * loose JavaScript timing), the time passed to the callback is precise.
 *
 * For most applications, it is better to use {@link Transport} instead of the
 * Clock by itself, since you can synchronize multiple callbacks.
 *
 * @example
 * // The callback will be invoked approximately once a second,
 * // and it will print the time exactly one second apart.
 * const clock = new Tone.Clock(time => {
 * 	console.log(time);
 * }, 1);
 * clock.start();
 * @category Core
 */
export class Clock<TypeName extends "bpm" | "hertz" = "hertz">
	extends ToneWithContext<ClockOptions>
	implements Emitter<ClockEvent>
{
	readonly name: string = "Clock";

	/**
	 * The callback function to invoke at the scheduled tick.
	 */
	callback: ClockCallback = noOp;

	/**
	 * Optional internal hook invoked by `_processRange` to flush deferred
	 * sub-tick/swung events before ticks and segment boundaries.
	 * Returns the timestamp of any callback that mutated clock state or
	 * frequency, or `null`.
	 * @internal
	 */
	onFlushPending?: (
		boundaryTime: Seconds,
		inclusive: boolean
	) => Seconds | null;

	/**
	 * The tick counter
	 */
	private _tickSource: TickSource<TypeName>;

	/**
	 * The last time the loop callback was invoked
	 */
	private _lastUpdate = 0;

	/**
	 * Keep track of the playback state
	 */
	private _state: StateTimeline = new StateTimeline("stopped");

	/**
	 * Monotonically incremented whenever `this._state` is mutated.
	 */
	private _stateVersion = 0;

	/**
	 * Active range metadata while `_processRange` is executing, used to
	 * synchronize re-entrant state mutations with live event delivery.
	 */
	private _activeRangeEnd: Seconds | null = null;
	private _activeRangeCursor: Seconds = 0;
	private _activeRangeEmitted: Set<StateTimelineEvent> | null = null;

	/**
	 * Pending stop boundary during `stop()`'s pre-flush `_processRange` call
	 * before `{ state: "stopped", time }` is committed to `_state`.
	 */
	private _pendingStopBoundary: Seconds | null = null;

	/**
	 * Context bound reference to the _loop method
	 * This is necessary to remove the event in the end.
	 */
	private _boundLoop: () => void = this._loop.bind(this);

	/**
	 * The rate the callback function should be invoked.
	 */
	frequency: TickSignal<TypeName>;

	/**
	 * @param callback The callback to be invoked with the time of the audio event
	 * @param frequency The rate of the callback
	 */
	constructor(callback?: ClockCallback, frequency?: Frequency);
	constructor(options: Partial<ClockOptions>);
	constructor() {
		const options = optionsFromArguments(Clock.getDefaults(), arguments, [
			"callback",
			"frequency",
		]);
		super(options);

		this.callback = options.callback;
		this._tickSource = new TickSource({
			context: this.context,
			frequency: options.frequency,
			units: options.units,
		});
		this._lastUpdate = 0;
		this.frequency = this._tickSource.frequency;
		readOnly(this, "frequency");

		// add an initial state
		this._state.setStateAtTime("stopped", 0);

		// bind a callback to the worker thread
		this.context.on("tick", this._boundLoop);
	}

	static getDefaults(): ClockOptions {
		return Object.assign(ToneWithContext.getDefaults(), {
			callback: noOp as ClockCallback,
			frequency: 1,
			units: "hertz",
		}) as ClockOptions;
	}

	/**
	 * The playback state of the clock, either "started", "stopped", or "paused".
	 */
	get state(): PlaybackState {
		return this._state.getValueAtTime(this.now());
	}

	/**
	 * Start the clock at the given time.
	 * @param time The time the clock should start.
	 * @param offset The number of ticks to start the clock from.
	 */
	start(time?: Time, offset?: Ticks): this {
		// make sure the context is running
		assertContextRunning(this.context);
		// start the loop
		const computedTime = this.toSeconds(time);
		this.log("start", computedTime);
		if (this._state.getValueAtTime(computedTime) !== "started") {
			if (
				this._activeRangeEnd === null &&
				this._lastUpdate < computedTime &&
				computedTime <= this.now()
			) {
				// _lastUpdate has not yet caught up to this restart (e.g.
				// rapid stop/start cycles outrunning the tick loop's
				// cadence). Flush the state-transition events (e.g. a
				// pending "stop") and tick callbacks still waiting in
				// [_lastUpdate, computedTime) using the pre-restart
				// TickSource state before it's reset below, so they aren't
				// silently dropped, and so the next _loop() pass doesn't
				// replay them using the post-restart state.
				this._processRange(this._lastUpdate, computedTime);
				if (
					this.disposed ||
					this._state.getValueAtTime(computedTime) === "started"
				) {
					return this;
				}
			}
			this._state.setStateAtTime("started", computedTime);
			const stateEvent =
				this._activeRangeEnd !== null
					? this._state.get(computedTime)
					: null;
			this._stateVersion++;
			this._tickSource.start(computedTime, offset);
			if (this._shouldEmitImmediately(computedTime)) {
				this._markActiveRangeEventEmitted(stateEvent);
				this.emit(
					"start",
					computedTime,
					offset ?? this._tickSource.getTicksAtTime(computedTime)
				);
			}
		}
		return this;
	}

	/**
	 * Stop the clock. Stopping the clock resets the tick counter to 0.
	 * @param time The time when the clock should stop.
	 * @example
	 * const clock = new Tone.Clock(time => {
	 * 	console.log(time);
	 * }, 1);
	 * clock.start();
	 * // Stop the clock after 10 seconds.
	 * clock.stop("+10");
	 */
	stop(time?: Time): this {
		const computedTime = this.toSeconds(time);
		this.log("stop", computedTime);
		if (
			this._activeRangeEnd === null &&
			this._lastUpdate < computedTime &&
			computedTime <= this.now()
		) {
			// Deliver the ticks still pending before the stop against the
			// events scheduled so far, so they aren't replayed against events
			// scheduled for the next run between stop() and start().
			const prevPendingStopBoundary = this._pendingStopBoundary;
			this._pendingStopBoundary = computedTime;
			try {
				this._processRange(this._lastUpdate, computedTime);
			} finally {
				this._pendingStopBoundary = prevPendingStopBoundary;
			}
			if (this.disposed) {
				return this;
			}
		}
		let prevEvent = this._state.get(computedTime);
		while (prevEvent && prevEvent.time > computedTime) {
			prevEvent = this._state.previousEvent(prevEvent);
		}
		const replacePreviousStop = Boolean(
			prevEvent &&
				prevEvent.state === "stopped" &&
				prevEvent.time > 0 &&
				!this._shouldEmitImmediately(prevEvent.time)
		);
		if (replacePreviousStop && prevEvent) {
			this._state.cancel(prevEvent.time);
		}
		this._state.cancel(computedTime);
		this._state.setStateAtTime("stopped", computedTime);
		const stateEvent =
			this._activeRangeEnd !== null
				? this._state.get(computedTime)
				: null;
		this._stateVersion++;
		this._tickSource.stop(computedTime, replacePreviousStop);
		if (this._shouldEmitImmediately(computedTime)) {
			this._markActiveRangeEventEmitted(stateEvent);
			this.emit("stop", computedTime);
		}
		return this;
	}

	/**
	 * Pause the clock. Pausing does not reset the tick counter.
	 * @param time The time when the clock should pause.
	 */
	pause(time?: Time): this {
		const computedTime = this.toSeconds(time);
		if (this._state.getValueAtTime(computedTime) === "started") {
			this._state.setStateAtTime("paused", computedTime);
			const stateEvent =
				this._activeRangeEnd !== null
					? this._state.get(computedTime)
					: null;
			this._stateVersion++;
			this._tickSource.pause(computedTime);
			if (this._shouldEmitImmediately(computedTime)) {
				this._markActiveRangeEventEmitted(stateEvent);
				this.emit("pause", computedTime);
			}
		}
		return this;
	}

	/**
	 * The number of times the callback has been invoked.
	 *
	 * Starts counting at 0 and increments after the callback is invoked.
	 */
	get ticks(): Ticks {
		return Math.ceil(this.getTicksAtTime(this.now()));
	}
	set ticks(t: Ticks) {
		this._tickSource.ticks = t;
	}

	/**
	 * The time since ticks=0 that the clock has been running.
	 *
	 * Accounts for tempo curves.
	 */
	get seconds(): Seconds {
		return this._tickSource.seconds;
	}
	set seconds(s: Seconds) {
		this._tickSource.seconds = s;
	}

	/**
	 * Return the elapsed seconds at the given time.
	 * @param time When to get the elapsed seconds.
	 * @return The number of elapsed seconds.
	 */
	getSecondsAtTime(time: Time): Seconds {
		return this._tickSource.getSecondsAtTime(time);
	}

	/**
	 * Set the clock's ticks at the given time.
	 * @param ticks The tick value to set.
	 * @param time When to set the tick value.
	 */
	setTicksAtTime(ticks: Ticks, time: Time): this {
		this._tickSource.setTicksAtTime(ticks, time);
		return this;
	}

	/**
	 * Get the time of the given tick.
	 *
	 * The second argument is when to test before. Since ticks can be set
	 * (with {@link setTicksAtTime}), there may be multiple times for a given
	 * tick value.
	 *
	 * @param tick The tick number.
	 * @param before When to measure the tick value from.
	 * @return The time of the tick
	 */
	getTimeOfTick(tick: Ticks, before = this.now()): Seconds {
		return this._tickSource.getTimeOfTick(tick, before);
	}

	/**
	 * Get the clock's ticks at the given time.
	 * @param time When to get the tick value.
	 * @return The tick value at the given time.
	 */
	getTicksAtTime(time?: Time): Ticks {
		return this._tickSource.getTicksAtTime(time);
	}

	/**
	 * Get the time of the next tick.
	 * @param offset The tick number.
	 */
	nextTickTime(offset: Ticks, when: Time): Seconds {
		const computedTime = this.toSeconds(when);
		const currentTick = this.getTicksAtTime(computedTime);
		return this._tickSource.getTimeOfTick(
			currentTick + offset,
			computedTime
		);
	}

	/**
	 * The scheduling loop.
	 */
	private _loop(): void {
		const startTime = this._lastUpdate;
		const endTime = this.now();
		this.log("loop", startTime, endTime);
		this._processRange(startTime, endTime);
	}

	/**
	 * Returns true if a state transition at `computedTime` should emit its
	 * event synchronously during `start`/`stop`/`pause`.
	 */
	private _shouldEmitImmediately(computedTime: Seconds): boolean {
		if (this._activeRangeEnd !== null) {
			return computedTime <= this._activeRangeCursor;
		}
		return computedTime < this._lastUpdate;
	}

	/**
	 * Record a state event that was already emitted synchronously during the
	 * active `_processRange` pass so it is not emitted a second time.
	 */
	private _markActiveRangeEventEmitted(
		event: StateTimelineEvent | null
	): void {
		if (event && this._activeRangeEnd !== null) {
			if (this._activeRangeEmitted === null) {
				this._activeRangeEmitted = new Set();
			}
			this._activeRangeEmitted.add(event);
		}
	}

	/**
	 * Record an emitted event into `_activeRangeEmitted` if tracking is active.
	 */
	private _recordActiveRangeEventIfTracking(event: StateTimelineEvent): void {
		if (this._activeRangeEmitted !== null) {
			this._activeRangeEmitted.add(event);
		}
	}

	/**
	 * Return the exact state at `time` without Timeline's EPSILON lookahead.
	 * @internal
	 */
	getExactStateAtTime(time: Seconds): PlaybackState {
		let event = this._state.get(time);
		while (event && event.time > time) {
			event = this._state.previousEvent(event);
		}
		return event?.state ?? "stopped";
	}

	/**
	 * Revision counter incremented whenever `_state` is mutated.
	 * @internal
	 */
	get stateVersion(): number {
		return this._stateVersion;
	}

	/**
	 * Return the earliest "stopped" or "paused" state event strictly after
	 * `time`, or `null` if none is scheduled (preferring "stopped" on ties).
	 * @internal
	 */
	getNextNonStartedEvent(time: Seconds): StateTimelineEvent | null {
		let nextStop = this._state.getNextState("stopped", time);
		if (
			this._pendingStopBoundary !== null &&
			this._pendingStopBoundary > time &&
			(!nextStop || this._pendingStopBoundary <= nextStop.time)
		) {
			nextStop = {
				state: "stopped",
				time: this._pendingStopBoundary,
			};
		}
		const nextPause = this._state.getNextState("paused", time);
		if (!nextStop) {
			return nextPause ?? null;
		}
		if (!nextPause) {
			return nextStop;
		}
		return nextStop.time <= nextPause.time ? nextStop : nextPause;
	}

	/**
	 * Advance the active `_processRange` cursor when dispatching a deferred
	 * sub-tick event so re-entrant `start`/`stop`/`pause` calls at that time
	 * emit synchronously just like integer-tick callbacks.
	 * @internal
	 */
	advanceActiveRangeCursor(time: Seconds): void {
		if (this._activeRangeEnd !== null) {
			this._activeRangeCursor = Math.max(
				this._activeRangeCursor,
				Math.min(time, this._activeRangeEnd)
			);
		}
	}

	/**
	 * Invoke the state-transition events (start/stop/pause) and tick
	 * callbacks scheduled between startTime and endTime in time order,
	 * and advance _lastUpdate to endTime.
	 * @param startTime The beginning of the range to process.
	 * @param endTime The end of the range to process.
	 */
	private _processRange(startTime: number, endTime: number): void {
		this._lastUpdate = endTime;
		if (endTime <= startTime) {
			return;
		}
		this._activeRangeEnd = endTime;
		this._activeRangeCursor = startTime;
		this._activeRangeEmitted = null;

		try {
			// the state change events, interleaved with the tick callbacks
			// so that e.g. a tick just before a pause is delivered before
			// the pause event, not after it
			let stateVersion = this._stateVersion;
			let stateEvents: StateTimelineEvent[] = [];
			let nextStateEvent = 0;

			const collectStateEvents = () => {
				const emitted = this._activeRangeEmitted;
				stateEvents = [];
				// Pad endTime past Timeline's EPSILON and filter to exact [startTime, endTime)
				// so state events stay synchronized with TickSource.forEachTickBetween.
				this._state.forEachBetween(startTime, endTime + 1e-5, (e) => {
					if (
						e.time >= startTime &&
						e.time < endTime &&
						(!emitted || !emitted.has(e))
					) {
						stateEvents.push(e);
					}
				});
				nextStateEvent = 0;
				stateVersion = this._stateVersion;
			};

			const syncStateEvents = () => {
				if (stateVersion !== this._stateVersion) {
					if (nextStateEvent > 0) {
						if (this._activeRangeEmitted === null) {
							this._activeRangeEmitted = new Set();
						}
						for (let i = 0; i < nextStateEvent; i++) {
							this._activeRangeEmitted.add(stateEvents[i]);
						}
					}
					collectStateEvents();
				}
			};

			const emitStateEventsUpTo = (time: Seconds) => {
				// a callback may have disposed the clock or mutated _state
				while (!this.disposed) {
					syncStateEvents();
					if (
						nextStateEvent >= stateEvents.length ||
						stateEvents[nextStateEvent].time > time
					) {
						break;
					}
					const event = stateEvents[nextStateEvent];
					nextStateEvent++;
					this._recordActiveRangeEventIfTracking(event);
					this._activeRangeCursor = Math.max(
						this._activeRangeCursor,
						event.time
					);
					this._emitStateEvent(event);
				}
			};

			collectStateEvents();

			let tickStart = startTime;
			let minExclusiveTime: Seconds | null = null;
			while (!this.disposed && tickStart < endTime) {
				emitStateEventsUpTo(tickStart);
				if (this.disposed) {
					break;
				}
				syncStateEvents();

				const nextBoundary =
					nextStateEvent < stateEvents.length
						? Math.min(stateEvents[nextStateEvent].time, endTime)
						: endTime;

				if (nextBoundary > tickStart) {
					let pendingMutatedAt: Seconds | null = null;
					let lastDispatchedTickTime: Seconds | null =
						minExclusiveTime;
					const mutatedAt =
						this._tickSource.forEachTickUntilStateChange(
							tickStart,
							nextBoundary,
							(time, ticks) => {
								if (pendingMutatedAt !== null) {
									return;
								}
								if (this.onFlushPending) {
									const flushedAt = this.onFlushPending(
										time,
										true
									);
									if (flushedAt !== null) {
										pendingMutatedAt = Math.max(
											tickStart,
											flushedAt
										);
										return;
									}
								}
								if (
									this._pendingStopBoundary !== null &&
									time >=
										this._pendingStopBoundary -
											Math.max(
												1e-12,
												Math.abs(
													this._pendingStopBoundary
												) * 1e-12
											)
								) {
									return;
								}
								this._activeRangeCursor = Math.max(
									this._activeRangeCursor,
									time
								);
								if (
									this.disposed ||
									this.getExactStateAtTime(time) !== "started"
								) {
									return;
								}
								lastDispatchedTickTime = time;
								this.callback(time, ticks);
							},
							minExclusiveTime
						);
					if (pendingMutatedAt !== null) {
						tickStart = pendingMutatedAt;
						minExclusiveTime =
							lastDispatchedTickTime !== null &&
							lastDispatchedTickTime >= tickStart
								? lastDispatchedTickTime
								: null;
						continue;
					}
					if (mutatedAt !== null) {
						tickStart = mutatedAt;
						minExclusiveTime =
							lastDispatchedTickTime !== null &&
							lastDispatchedTickTime >= tickStart
								? lastDispatchedTickTime
								: null;
						continue;
					}
					if (
						!this.disposed &&
						this.onFlushPending &&
						this.getExactStateAtTime(tickStart) === "started"
					) {
						const flushedAt = this.onFlushPending(
							nextBoundary,
							false
						);
						if (flushedAt !== null) {
							tickStart = Math.max(tickStart, flushedAt);
							minExclusiveTime =
								lastDispatchedTickTime !== null &&
								lastDispatchedTickTime >= tickStart
									? lastDispatchedTickTime
									: null;
							continue;
						}
					}
				}

				tickStart = nextBoundary;
				minExclusiveTime = null;
			}
		} finally {
			this._activeRangeEnd = null;
			this._activeRangeCursor = 0;
			this._activeRangeEmitted = null;
		}
	}

	/**
	 * Emit the event corresponding to a state change
	 */
	private _emitStateEvent(event: StateTimelineEvent): void {
		switch (event.state) {
			case "started":
				const offset = this._tickSource.getTicksAtTime(event.time);
				this.emit("start", event.time, offset);
				break;
			case "stopped":
				if (event.time !== 0) {
					this.emit("stop", event.time);
				}
				break;
			case "paused":
				this.emit("pause", event.time);
				break;
		}
	}

	/**
	 * Returns the scheduled state at the given time.
	 * @param  time  The time to query.
	 * @return  The name of the state input in setStateAtTime.
	 * @example
	 * const clock = new Tone.Clock();
	 * clock.start("+0.1");
	 * clock.getStateAtTime("+0.1"); // returns "started"
	 */
	getStateAtTime(time: Time): PlaybackState {
		const computedTime = this.toSeconds(time);
		return this._state.getValueAtTime(computedTime);
	}

	/**
	 * Clean up
	 */
	dispose(): this {
		super.dispose();
		Emitter.prototype.dispose.call(this);
		this.context.off("tick", this._boundLoop);
		this.callback = noOp;
		this.onFlushPending = undefined;
		this._pendingStopBoundary = null;
		this._tickSource.dispose();
		this._state.dispose();
		return this;
	}

	//-------------------------------------
	// EMITTER MIXIN TO SATISFY COMPILER
	//-------------------------------------

	on!: (event: ClockEvent, callback: (...args: any[]) => void) => this;
	once!: (event: ClockEvent, callback: (...args: any[]) => void) => this;
	off!: (
		event: ClockEvent,
		callback?: ((...args: any[]) => void) | undefined
	) => this;
	emit!: (event: any, ...args: any[]) => this;
}

Emitter.mixin(Clock);
