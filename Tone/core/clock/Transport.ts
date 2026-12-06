import { ToneAudioNode } from "../../core/context/ToneAudioNode.js";
import { TimeClass } from "../../core/type/Time.js";
import { PlaybackState } from "../../core/util/StateTimeline.js";
import { TimelineValue } from "../../core/util/TimelineValue.js";
import { Pow } from "../../signal/Pow.js";
import { Signal } from "../../signal/Signal.js";
import {
	onContextClose,
	onContextInit,
} from "../context/ContextInitialization.js";
import { Gain } from "../context/Gain.js";
import {
	ToneWithContext,
	ToneWithContextOptions,
} from "../context/ToneWithContext.js";
import { TicksClass } from "../type/Ticks.js";
import { TransportTimeClass } from "../type/TransportTime.js";
import {
	BarsBeatsSixteenths,
	BPM,
	NormalRange,
	Seconds,
	Subdivision,
	Ticks,
	Time,
	TimeSignature,
	TransportTime,
} from "../type/Units.js";
import { enterScheduledCallback } from "../util/Debug.js";
import { assertUsedScheduleTime } from "../util/Debug.js";
import { optionsFromArguments } from "../util/Defaults.js";
import { Emitter } from "../util/Emitter.js";
import { readOnly, writable } from "../util/Interface.js";
import { IntervalTimeline } from "../util/IntervalTimeline.js";
import { GT, GTE, LT } from "../util/Math.js";
import { Timeline } from "../util/Timeline.js";
import { isArray, isDefined } from "../util/TypeCheck.js";
import { Clock } from "./Clock.js";
import { TickParam } from "./TickParam.js";
import { TransportEvent } from "./TransportEvent.js";
import { TransportRepeatEvent } from "./TransportRepeatEvent.js";

interface TransportOptions extends ToneWithContextOptions {
	bpm: BPM;
	swing: NormalRange;
	swingSubdivision: Subdivision;
	timeSignature: number;
	loopStart: Time;
	loopEnd: Time;
	ppq: number;
}

type TransportEventNames =
	| "start"
	| "stop"
	| "pause"
	| "loop"
	| "loopEnd"
	| "loopStart"
	| "ticks";

interface SyncedSignalEvent {
	signal: Signal;
	initial: number;
	nodes: ToneAudioNode<any>[];
}

interface PendingTransportEvent {
	event: TransportEvent;
	baseTime: Seconds;
	baseTick: Ticks;
	eventTick: Ticks;
	swingOffset: Seconds;
	invokeTime: Seconds;
	bpmVersion: number;
	loopEpoch: number;
	order: number;
}

interface PausedTransportEvent {
	event: TransportEvent;
	remainingTime: Seconds;
	swingOffset: Seconds;
	loopEpoch: number;
	order: number;
}

type TransportCallback = (time: Seconds) => void;

/**
 * Transport for timing musical events.
 *
 * Supports tempo curves and time changes.
 *
 * Unlike browser-based timing (setInterval, requestAnimationFrame),
 * Transport timing events pass in the exact time of the scheduled event
 * in the argument of the callback function.
 *
 * A single transport is created for you when the library is initialized.
 *
 * The transport emits "start", "stop", "pause", and "loop" events.
 *
 * @example
 * const osc = new Tone.Oscillator().toDestination();
 * // Repeated event every 8th note.
 * Tone.getTransport().scheduleRepeat((time) => {
 * 	// Use the callback time to schedule events.
 * 	osc.start(time).stop(time + 0.1);
 * }, "8n");
 * // Transport must be started before it starts invoking events.
 * Tone.getTransport().start();
 * @category Core
 */
export class TransportInstance
	extends ToneWithContext<TransportOptions>
	implements Emitter<TransportEventNames>
{
	readonly name: string = "Transport";

	//-------------------------------------
	// 	LOOPING
	//-------------------------------------

	/**
	 * If the transport loops or not.
	 */
	private _loop: TimelineValue<boolean> = new TimelineValue(false);

	/**
	 * The loop start position in ticks
	 */
	private _loopStart: Ticks = 0;

	/**
	 * The loop end position in ticks
	 */
	private _loopEnd: Ticks = 0;

	/**
	 * The AudioContext timestamp of the tick currently being processed, or null outside `_processTick`.
	 */
	private _activeTickTime: Seconds | null = null;

	/**
	 * Earliest seek timestamp triggered by `set ticks` during `_processTick`, or null outside `_processTick`.
	 */
	private _activeSeekCutoff: Seconds | null = null;

	/**
	 * Deferred sub-tick and swung events awaiting chronological dispatch
	 * within active started segments.
	 */
	private _pendingEvents: PendingTransportEvent[] = [];

	/**
	 * Pending swung or sub-tolerance boundary events preserved across pause
	 * when their musical tick is already behind the paused position or from a prior loop.
	 */
	private _pausedEvents: PausedTransportEvent[] = [];

	/**
	 * Exact tick position recorded at the most recent pause event, or null when not paused.
	 */
	private _pausedAtTicks: Ticks | null = null;

	/**
	 * Monotonic insertion sequence for tie-breaking pending events with equal `invokeTime`.
	 */
	private _pendingOrder = 0;

	/**
	 * Monotonically incremented whenever playback wraps across a loop boundary.
	 */
	private _loopEpoch = 0;

	/**
	 * Monotonically incremented whenever a stop or pause event emits from `_clock`.
	 */
	private _stopOrPauseCount = 0;

	//-------------------------------------
	// 	CLOCK/TEMPO
	//-------------------------------------

	/**
	 * Pulses per quarter is the number of ticks per quarter note.
	 */
	private _ppq: number;

	/**
	 * watches the main oscillator for timing ticks
	 * initially starts at 120bpm
	 */
	private _clock: Clock<"bpm">;

	/**
	 * The Beats Per Minute of the Transport.
	 * @example
	 * const osc = new Tone.Oscillator().toDestination();
	 * Tone.getTransport().bpm.value = 80;
	 * // start/stop the oscillator every quarter note
	 * Tone.getTransport().scheduleRepeat(time => {
	 * 	osc.start(time).stop(time + 0.1);
	 * }, "4n");
	 * Tone.getTransport().start();
	 * // ramp the bpm to 120 over 10 seconds
	 * Tone.getTransport().bpm.rampTo(120, 10);
	 */
	bpm: TickParam<"bpm">;

	/**
	 * The time signature, or more accurately the numerator
	 * of the time signature over a denominator of 4.
	 */
	private _timeSignature: number;

	//-------------------------------------
	// 	TIMELINE EVENTS
	//-------------------------------------

	/**
	 * All the events in an object to keep track by ID
	 */
	private _scheduledEvents = {};

	/**
	 * The scheduled events.
	 */
	private _timeline: Timeline<TransportEvent> = new Timeline();

	/**
	 * Repeated events
	 */
	private _repeatedEvents: IntervalTimeline = new IntervalTimeline();

	/**
	 * All of the synced Signals
	 */
	private _syncedSignals: SyncedSignalEvent[] = [];

	//-------------------------------------
	// 	SWING
	//-------------------------------------

	/**
	 * The subdivision of the swing
	 */
	private _swingTicks: Ticks;

	/**
	 * The swing amount
	 */
	private _swingAmount: NormalRange = 0;

	constructor(options?: Partial<TransportOptions>);
	constructor() {
		const options = optionsFromArguments(
			TransportInstance.getDefaults(),
			arguments
		);
		super(options);

		// CLOCK/TEMPO
		this._ppq = options.ppq;
		this._clock = new Clock({
			callback: this._processTick.bind(this),
			context: this.context,
			frequency: 0,
			units: "bpm",
		});
		this._clock.onFlushPending = this._flushPending.bind(this);
		this._bindClockEvents();
		this.bpm = this._clock.frequency as unknown as TickParam<"bpm">;
		this._clock.frequency.multiplier = options.ppq;
		this.bpm.setValueAtTime(options.bpm, 0);
		readOnly(this, "bpm");
		this._timeSignature = options.timeSignature;

		// SWING
		this._swingTicks = options.ppq / 2; // 8n
	}

	static getDefaults(): TransportOptions {
		return Object.assign(ToneWithContext.getDefaults(), {
			bpm: 120,
			loopEnd: "4m" as Subdivision,
			loopStart: 0,
			ppq: 192,
			swing: 0,
			swingSubdivision: "8n" as Subdivision,
			timeSignature: 4,
		});
	}

	//-------------------------------------
	// 	TICKS
	//-------------------------------------

	/**
	 * Floating-point snapping tolerance for tick alignment.
	 */
	private _tickSnapTolerance(ticks: Ticks): number {
		return Math.max(1e-9, Math.abs(ticks) * 1e-12);
	}

	/**
	 * Snap tick values within floating-point rounding tolerance of an integer.
	 */
	private _snapIntegerTick(ticks: Ticks): Ticks {
		const rounded = Math.round(ticks);
		return Math.abs(ticks - rounded) < this._tickSnapTolerance(ticks)
			? rounded
			: ticks;
	}

	/**
	 * Compute the swing time offset for the given integer tick.
	 */
	private _getSwingOffset(ticks: Ticks): Seconds {
		if (
			this._swingAmount > 0 &&
			this._swingTicks > 0 &&
			ticks % this._ppq !== 0 && // not on a downbeat
			ticks % (this._swingTicks * 2) !== 0
		) {
			// add some swing
			const progress =
				(ticks % (this._swingTicks * 2)) / (this._swingTicks * 2);
			const amount = Math.sin(progress * Math.PI) * this._swingAmount;
			const swingSeconds = new TicksClass(
				this.context,
				(this._swingTicks * 2) / 3
			).toSeconds();
			return isFinite(swingSeconds) ? swingSeconds * amount : 0;
		}
		return 0;
	}

	/**
	 * Resolve the duration in seconds for `tickDelta` ticks starting at `fromTime`,
	 * returning `null` if the target tick is unreachable (e.g. at 0 BPM).
	 */
	private _resolveDeltaDuration(
		tickDelta: Ticks,
		fromTime: Seconds,
		snapTol: number
	): Seconds | null {
		if (tickDelta === 0) {
			return 0;
		}
		let deltaDuration = this.bpm.getDurationOfTicks(tickDelta, fromTime);
		if (!isFinite(deltaDuration)) {
			deltaDuration = this.bpm.getDurationOfTicks(
				Math.max(0, tickDelta - Math.min(0.25, snapTol)),
				fromTime
			);
			if (!isFinite(deltaDuration)) {
				return null;
			}
		}
		return Math.max(0, deltaDuration);
	}

	/**
	 * Compute the fractional-tick resume lower bound for `_processTick` at `ticks`.
	 */
	private _resumeLowerBound(ticks: Ticks): Ticks {
		const snapped = this._snapIntegerTick(ticks);
		return snapped === Math.floor(snapped)
			? snapped
			: snapped - this._tickSnapTolerance(snapped);
	}

	/**
	 * Insert a deferred event into `_pendingEvents` sorted by `(invokeTime, order)`.
	 */
	private _enqueuePending(entry: PendingTransportEvent): void {
		let idx = this._pendingEvents.length;
		while (idx > 0) {
			const prev = this._pendingEvents[idx - 1];
			if (
				prev.invokeTime < entry.invokeTime ||
				(prev.invokeTime === entry.invokeTime &&
					prev.order <= entry.order)
			) {
				break;
			}
			idx--;
		}
		this._pendingEvents.splice(idx, 0, entry);
	}

	/**
	 * Recompute deferred event invocation times whenever the BPM schedule changes.
	 */
	private _refreshPendingTimes(): void {
		const currentBpmVersion = this.bpm.version;
		let changed = false;
		for (const entry of this._pendingEvents) {
			if (
				entry.bpmVersion !== currentBpmVersion &&
				isFinite(entry.baseTick)
			) {
				entry.bpmVersion = currentBpmVersion;
				const tickDelta = Math.max(0, entry.eventTick - entry.baseTick);
				const snapTol = this._tickSnapTolerance(entry.baseTick);
				const deltaDuration = this._resolveDeltaDuration(
					tickDelta,
					entry.baseTime,
					snapTol
				);
				entry.invokeTime =
					deltaDuration === null
						? Infinity
						: entry.baseTime + deltaDuration + entry.swingOffset;
				changed = true;
			}
		}
		if (changed) {
			this._pendingEvents.sort((a, b) => {
				if (a.invokeTime !== b.invokeTime) {
					return a.invokeTime < b.invokeTime ? -1 : 1;
				}
				return a.order - b.order;
			});
		}
	}

	/**
	 * Whether a pending event is at or after the earliest stop/pause scheduled
	 * strictly after `entry.baseTime` (including floating-point rounding below
	 * the stop/pause boundary).
	 */
	private _isBlockedByStopOrPause(entry: PendingTransportEvent): boolean {
		const nextEvent = this._clock.getNextNonStartedEvent(entry.baseTime);
		if (!nextEvent) {
			return false;
		}
		const nextStop = nextEvent.time;
		const timeTol = Math.max(1e-12, Math.abs(nextStop) * 1e-12);
		if (entry.invokeTime >= nextStop - timeTol) {
			return true;
		}
		// Align same-tick non-swung cutoff with `_processTick` and
		// `TransportRepeatEvent._restart` snap tolerance so pausing just after
		// a sub-tick event never double-fires on resume (including integer-tick
		// pauses and resumed non-swung paused events across a second pause).
		if (
			nextEvent.state === "paused" &&
			entry.swingOffset === 0 &&
			entry.loopEpoch === this._loopEpoch &&
			nextStop - entry.invokeTime <= 1e-5
		) {
			const pauseTicks = this._clock.getTicksAtTime(nextStop);
			const snappedPauseTicks = this._snapIntegerTick(pauseTicks);
			if (
				entry.eventTick >=
				snappedPauseTicks - this._tickSnapTolerance(snappedPauseTicks)
			) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Flush deferred sub-tick and swung events due before (or at, when `inclusive`)
	 * `boundaryTime`. Returns the timestamp of any callback that mutated clock
	 * state or BPM schedule, or `null` if no mutation occurred.
	 */
	private _flushPending(
		boundaryTime: Seconds,
		inclusive: boolean
	): Seconds | null {
		if (this._pendingEvents.length === 0 || this.disposed) {
			return null;
		}
		this._refreshPendingTimes();

		const startStateVersion = this._clock.stateVersion;
		const startBpmVersion = this.bpm.version;
		let mutatedAt: Seconds | null = null;

		while (this._pendingEvents.length > 0 && !this.disposed) {
			const entry = this._pendingEvents[0];
			if (!entry.event.hasCallback) {
				this._pendingEvents.shift();
				continue;
			}
			if (!isFinite(entry.invokeTime)) {
				break;
			}
			const isDue = inclusive
				? entry.invokeTime <= boundaryTime
				: entry.invokeTime < boundaryTime;
			if (!isDue) {
				break;
			}
			if (this._isBlockedByStopOrPause(entry)) {
				break;
			}
			this._pendingEvents.shift();
			const invokeTime = entry.invokeTime;
			if (this._clock.getExactStateAtTime(invokeTime) !== "started") {
				continue;
			}
			this._clock.advanceActiveRangeCursor(invokeTime);
			const prevActiveTickTime = this._activeTickTime;
			this._activeTickTime = invokeTime;
			enterScheduledCallback(true);
			try {
				entry.event.invokeAtTime(invokeTime);
			} finally {
				enterScheduledCallback(false);
				this._activeTickTime = prevActiveTickTime;
			}
			if (this.disposed) {
				break;
			}
			if (
				this._clock.stateVersion !== startStateVersion ||
				this.bpm.version !== startBpmVersion
			) {
				mutatedAt = invokeTime;
				break;
			}
			this._refreshPendingTimes();
		}

		return mutatedAt;
	}

	/**
	 * called on every tick
	 * @param  tickTime clock relative tick time
	 */
	private _processTick(tickTime: Seconds, ticks: Ticks = 0): void {
		const prevActiveTickTime = this._activeTickTime;
		const prevActiveSeekCutoff = this._activeSeekCutoff;
		this._activeTickTime = tickTime;
		this._activeSeekCutoff = Infinity;
		try {
			let exactTicks = this._snapIntegerTick(
				this._clock.getTicksAtTime(tickTime)
			);
			// do the loop test
			if (this._loop.get(tickTime) && GTE(exactTicks, this._loopEnd)) {
				this.emit("loopEnd", tickTime);
				if (
					this.disposed ||
					this._clock.getExactStateAtTime(tickTime) !== "started"
				) {
					return;
				}
				exactTicks = this._snapIntegerTick(
					this._clock.getTicksAtTime(tickTime)
				);
				if (
					this._loop.get(tickTime) &&
					GTE(exactTicks, this._loopEnd)
				) {
					this._clock.setTicksAtTime(this._loopStart, tickTime);
					this._loopEpoch++;
					exactTicks = this._snapIntegerTick(this._loopStart);
					this.emit(
						"loopStart",
						tickTime,
						this._clock.getSecondsAtTime(tickTime)
					);
					if (
						this.disposed ||
						this._clock.getExactStateAtTime(tickTime) !== "started"
					) {
						return;
					}
					this.emit("loop", tickTime);
				}
			}
			if (
				this.disposed ||
				this._clock.getExactStateAtTime(tickTime) !== "started"
			) {
				return;
			}
			const startStopOrPauseCount = this._stopOrPauseCount;
			const floorTick = Math.floor(exactTicks);
			const frac = exactTicks - floorTick;
			const snapTol = this._tickSnapTolerance(exactTicks);
			const deferred: Array<{
				event: TransportEvent;
				swingOffset: Seconds;
			}> = [];
			if (frac === 0) {
				ticks = floorTick;
				const swingOffset = this._getSwingOffset(ticks);
				// invoke the timeline events scheduled on this tick
				enterScheduledCallback(true);
				try {
					this._timeline.forEachAtTime(ticks, (event) => {
						if (
							this.disposed ||
							this._stopOrPauseCount !== startStopOrPauseCount ||
							(this._activeSeekCutoff !== null &&
								this._activeSeekCutoff <= tickTime) ||
							this._clock.getExactStateAtTime(tickTime) !==
								"started" ||
							(this._loop.get(tickTime) &&
								GT(this._loopEnd, exactTicks) &&
								GTE(event.floatTime, this._loopEnd))
						) {
							return;
						}
						if (
							!event.hasCallback ||
							(event.isOnce && this.isPendingEvent(event.id))
						) {
							return;
						}
						const tickDelta = Math.max(
							0,
							event.floatTime - exactTicks
						);
						const deltaDuration = this._resolveDeltaDuration(
							tickDelta,
							tickTime,
							snapTol
						);
						if (deltaDuration === null) {
							return;
						}
						const invokeTime =
							tickTime + deltaDuration + swingOffset;
						if (invokeTime <= tickTime) {
							event.invokeAtTime(tickTime);
						} else {
							deferred.push({ event, swingOffset });
						}
					});
				} finally {
					enterScheduledCallback(false);
				}
			} else {
				const lowerBound = exactTicks - snapTol;
				const nextExactTicks = this._snapIntegerTick(exactTicks + 1);
				const upperBound =
					nextExactTicks === Math.floor(nextExactTicks)
						? nextExactTicks
						: Math.max(
								floorTick + 1,
								nextExactTicks -
									this._tickSnapTolerance(nextExactTicks)
							);
				const invokeInWindow = (
					bucketTick: Ticks,
					checkLower: boolean
				): void => {
					const swingOffset = this._getSwingOffset(bucketTick);
					this._timeline.forEachAtTime(bucketTick, (event) => {
						if (
							this.disposed ||
							this._stopOrPauseCount !== startStopOrPauseCount ||
							(this._activeSeekCutoff !== null &&
								this._activeSeekCutoff <= tickTime) ||
							this._clock.getExactStateAtTime(tickTime) !==
								"started" ||
							(checkLower && event.floatTime < lowerBound) ||
							event.floatTime >= upperBound ||
							(this._loop.get(tickTime) &&
								GT(this._loopEnd, exactTicks) &&
								GTE(event.floatTime, this._loopEnd))
						) {
							return;
						}
						if (
							!event.hasCallback ||
							(event.isOnce && this.isPendingEvent(event.id))
						) {
							return;
						}
						const tickDelta = Math.max(
							0,
							event.floatTime - exactTicks
						);
						const deltaDuration = this._resolveDeltaDuration(
							tickDelta,
							tickTime,
							snapTol
						);
						if (deltaDuration === null) {
							return;
						}
						const invokeTime =
							tickTime + deltaDuration + swingOffset;
						if (invokeTime <= tickTime) {
							event.invokeAtTime(tickTime);
						} else {
							deferred.push({ event, swingOffset });
						}
					});
				};
				enterScheduledCallback(true);
				try {
					invokeInWindow(floorTick, true);
					if (
						!this.disposed &&
						this._stopOrPauseCount === startStopOrPauseCount &&
						(this._activeSeekCutoff === null ||
							this._activeSeekCutoff > tickTime) &&
						floorTick + 1 < upperBound &&
						(!this._loop.get(tickTime) ||
							!GT(this._loopEnd, exactTicks) ||
							LT(floorTick + 1, this._loopEnd)) &&
						this._clock.getExactStateAtTime(tickTime) === "started"
					) {
						invokeInWindow(floorTick + 1, false);
					}
				} finally {
					enterScheduledCallback(false);
				}
			}
			if (
				deferred.length > 0 &&
				!this.disposed &&
				this._stopOrPauseCount === startStopOrPauseCount &&
				this._clock.getExactStateAtTime(tickTime) === "started"
			) {
				const bpmVersion = this.bpm.version;
				for (const { event, swingOffset } of deferred) {
					if (
						!event.hasCallback ||
						(event.isOnce && this.isPendingEvent(event.id))
					) {
						continue;
					}
					if (
						this._loop.get(tickTime) &&
						GT(this._loopEnd, exactTicks) &&
						GTE(event.floatTime, this._loopEnd)
					) {
						continue;
					}
					const tickDelta = Math.max(0, event.floatTime - exactTicks);
					const deltaDuration = this._resolveDeltaDuration(
						tickDelta,
						tickTime,
						snapTol
					);
					if (deltaDuration === null) {
						continue;
					}
					const invokeTime = tickTime + deltaDuration + swingOffset;
					if (
						this._activeSeekCutoff !== null &&
						invokeTime >= this._activeSeekCutoff
					) {
						continue;
					}
					this._enqueuePending({
						baseTick: exactTicks,
						baseTime: tickTime,
						bpmVersion,
						event,
						eventTick: event.floatTime,
						invokeTime,
						loopEpoch: this._loopEpoch,
						order: this._pendingOrder++,
						swingOffset,
					});
					event.onDefer?.();
				}
			}
		} finally {
			this._activeTickTime = prevActiveTickTime;
			this._activeSeekCutoff = prevActiveSeekCutoff;
		}
	}

	//-------------------------------------
	// 	SCHEDULABLE EVENTS
	//-------------------------------------

	/**
	 * Schedule an event to be invoked at a specific time.
	 * @param callback The callback to invoke at the given time.
	 * @param time The time to invoke the callback at.
	 * @return The ID of the event, which can be used to cancel the event.
	 * @example
	 * // Schedule an event on the 16th measure.
	 * Tone.getTransport().schedule((time) => {
	 * 	// Invoked on measure 16.
	 * 	console.log("measure 16!");
	 * }, "16:0:0");
	 */
	schedule(
		callback: TransportCallback,
		time: TransportTime | TransportTimeClass
	): number {
		const event = new TransportEvent(this, {
			callback,
			time: new TransportTimeClass(this.context, time).toTicks(),
		});
		return this._addEvent(event, this._timeline);
	}

	/**
	 * Schedule a repeated event.
	 *
	 * The event will fire at the `interval` starting at the `startTime` and for the specified `duration`.
	 *
	 * @param callback The callback to invoke.
	 * @param interval The duration between successive callbacks.
	 * @param startTime When the event should start.
	 * @param duration How long the event should repeat.
	 * @return The ID of the scheduled event. Use this to cancel the event.
	 * @example
	 * const osc = new Tone.Oscillator().toDestination().start();
	 * // A callback invoked every eighth note after the first measure.
	 * Tone.getTransport().scheduleRepeat((time) => {
	 * 	osc.start(time).stop(time + 0.1);
	 * }, "8n", "1m");
	 */
	scheduleRepeat(
		callback: TransportCallback,
		interval: Time | TimeClass,
		startTime?: TransportTime | TransportTimeClass,
		duration: Time = Infinity
	): number {
		const event = new TransportRepeatEvent(this, {
			callback,
			duration: new TimeClass(this.context, duration).toTicks(),
			interval: new TimeClass(this.context, interval).toTicks(),
			time: new TransportTimeClass(this.context, startTime).toTicks(),
		});
		// kick it off if the Transport is started
		// @ts-ignore
		return this._addEvent(event, this._repeatedEvents);
	}

	/**
	 * Schedule an event that will be removed after it is invoked.
	 * @param callback The callback to invoke once.
	 * @param time The time the callback should be invoked.
	 * @returns The ID of the scheduled event.
	 */
	scheduleOnce(
		callback: TransportCallback,
		time: TransportTime | TransportTimeClass
	): number {
		const ticks =
			time instanceof TicksClass && time.context === this.context
				? time.toTicks()
				: new TransportTimeClass(this.context, time).toTicks();
		const event = new TransportEvent(this, {
			callback,
			once: true,
			time: ticks,
		});
		return this._addEvent(event, this._timeline);
	}

	/**
	 * Clear the passed in event id from the timeline
	 * @param eventId The id of the event.
	 */
	clear(eventId: number): this {
		const key = String(eventId);
		if (Object.prototype.hasOwnProperty.call(this._scheduledEvents, key)) {
			const item = this._scheduledEvents[key];
			delete this._scheduledEvents[key];
			item.timeline.remove(item.event);
			item.event.dispose();
		}
		return this;
	}

	/**
	 * Register an internal callback invoked when a scheduled event is deferred
	 * from `_processTick` into `_pendingEvents`.
	 * @internal
	 */
	setEventDeferCallback(eventId: number, callback: () => void): void {
		const key = String(eventId);
		if (Object.prototype.hasOwnProperty.call(this._scheduledEvents, key)) {
			const item = (
				this._scheduledEvents as Record<
					string,
					{ event: TransportEvent }
				>
			)[key];
			item.event.onDefer = callback;
		}
	}

	/**
	 * Whether the scheduled event with `eventId` is currently queued in `_pendingEvents`
	 * (optionally constrained to entries scheduled at or after `minInvokeTime`, and/or
	 * entries originating from the current loop epoch).
	 * @internal
	 */
	isPendingEvent(
		eventId: number,
		minInvokeTime?: Seconds,
		currentLoopOnly = false
	): boolean {
		return this._pendingEvents.some(
			(entry) =>
				entry.event.id === eventId &&
				(minInvokeTime === undefined ||
					entry.invokeTime >= minInvokeTime) &&
				(!currentLoopOnly || entry.loopEpoch === this._loopEpoch)
		);
	}

	/**
	 * Add an event to the correct timeline. Keep track of the
	 * timeline it was added to.
	 * @returns the event id which was just added
	 */
	private _addEvent(
		event: TransportEvent,
		timeline: Timeline<TransportEvent>
	): number {
		this._scheduledEvents[event.id.toString()] = {
			event,
			timeline,
		};
		timeline.add(event);
		return event.id;
	}

	/**
	 * Remove scheduled events from the timeline after
	 * the given time. Repeated events will be removed
	 * if their startTime is after the given time
	 * @param after Clear all events after this time.
	 */
	cancel(after: TransportTime = 0): this {
		const computedAfter = this.toTicks(after);
		const searchStart = Math.floor(computedAfter - 1e-6);
		this._repeatedEvents.forEachFrom(searchStart, (event) => {
			const repeatEvent = event as unknown as TransportRepeatEvent;
			if (GTE(repeatEvent.floatTime, computedAfter)) {
				this.clear(repeatEvent.id);
			}
		});
		const protectedIds = new Set<number>();
		this._repeatedEvents.forEach((event) => {
			(event as unknown as TransportRepeatEvent).collectScheduledIds(
				protectedIds
			);
		});
		this._timeline.forEachFrom(searchStart, (event) => {
			if (
				!protectedIds.has(event.id) &&
				GTE(event.floatTime, computedAfter)
			) {
				this.clear(event.id);
			}
		});
		return this;
	}

	//-------------------------------------
	// 	START/STOP/PAUSE
	//-------------------------------------

	/**
	 * Bind start/stop/pause events from the clock and emit them.
	 */
	private _bindClockEvents(): void {
		this._clock.on("start", (time, offset) => {
			this._pendingEvents = [];
			const pausedEvents = this._pausedEvents;
			const pausedAtTicks = this._pausedAtTicks;
			this._pausedEvents = [];
			this._pausedAtTicks = null;
			if (
				pausedEvents.length > 0 &&
				pausedAtTicks !== null &&
				Math.abs(offset - pausedAtTicks) <=
					this._tickSnapTolerance(pausedAtTicks)
			) {
				const bpmVersion = this.bpm.version;
				for (const paused of pausedEvents) {
					if (!paused.event.hasCallback) {
						continue;
					}
					this._enqueuePending({
						baseTick: NaN,
						baseTime: time,
						bpmVersion,
						event: paused.event,
						eventTick: paused.event.floatTime,
						invokeTime: time + paused.remainingTime,
						loopEpoch: paused.loopEpoch,
						order: this._pendingOrder++,
						swingOffset: paused.swingOffset,
					});
				}
			}
			offset = new TicksClass(this.context, offset).toSeconds();
			this.emit("start", time, offset);
		});

		this._clock.on("stop", (time) => {
			this._pendingEvents = [];
			this._pausedEvents = [];
			this._pausedAtTicks = null;
			this._stopOrPauseCount++;
			this.emit("stop", time);
		});

		this._clock.on("pause", (time) => {
			this._refreshPendingTimes();
			const pausedTicks = this._clock.getTicksAtTime(time);
			const resumeLowerBound = this._resumeLowerBound(pausedTicks);
			const preserved: PausedTransportEvent[] = [];
			for (const entry of this._pendingEvents) {
				if (
					entry.event.hasCallback &&
					isFinite(entry.invokeTime) &&
					(entry.loopEpoch < this._loopEpoch ||
						entry.eventTick < resumeLowerBound)
				) {
					preserved.push({
						event: entry.event,
						loopEpoch: entry.loopEpoch,
						order: entry.order,
						remainingTime: Math.max(0, entry.invokeTime - time),
						swingOffset: entry.swingOffset,
					});
				}
			}
			this._pendingEvents = [];
			this._pausedEvents = preserved;
			this._pausedAtTicks = pausedTicks;
			this._stopOrPauseCount++;
			this.emit("pause", time);
		});
	}

	/**
	 * The playback state of the transport, either "started", "stopped", or "paused".
	 */
	get state(): PlaybackState {
		return this._clock.getStateAtTime(this.now());
	}

	/**
	 * Start the transport and all sources synced to the transport.
	 * @param time The time when the transport should start.
	 * @param offset The timeline offset to start the transport from.
	 * @example
	 * // Start the transport in one second, beginning at the start of the 5th measure.
	 * Tone.getTransport().start("+1", "4:0:0");
	 */
	start(time?: Time, offset?: TransportTime): this {
		// start the context
		this.context.resume();
		let offsetTicks;
		if (isDefined(offset)) {
			offsetTicks = this.toTicks(offset);
		}
		// start the clock
		this._clock.start(time, offsetTicks);
		return this;
	}

	/**
	 * Stop the transport and all sources synced to the transport.
	 * @param time The time when the transport should stop.
	 * @example
	 * Tone.getTransport().stop();
	 */
	stop(time?: Time): this {
		this._clock.stop(time);
		return this;
	}

	/**
	 * Pause the transport and all sources synced to the transport.
	 */
	pause(time?: Time): this {
		this._clock.pause(time);
		return this;
	}

	/**
	 * Toggle the current state of the transport.
	 *
	 * If it is started, it will stop it. If it is stopped, it will start it.
	 *
	 * @param time The time of the event.
	 */
	toggle(time?: Time): this {
		time = this.toSeconds(time);
		if (this._clock.getStateAtTime(time) !== "started") {
			this.start(time);
		} else {
			this.stop(time);
		}
		return this;
	}

	//-------------------------------------
	// 	SETTERS/GETTERS
	//-------------------------------------

	/**
	 * The time signature as just the numerator over 4.
	 * For example 4/4 would be just 4 and 6/8 would be 3.
	 * @example
	 * // common time
	 * Tone.getTransport().timeSignature = 4;
	 * // 7/8
	 * Tone.getTransport().timeSignature = [7, 8];
	 * // this will be reduced to a single number
	 * Tone.getTransport().timeSignature; // returns 3.5
	 */
	get timeSignature(): TimeSignature {
		return this._timeSignature;
	}
	set timeSignature(timeSig: TimeSignature) {
		if (isArray(timeSig)) {
			timeSig = (timeSig[0] / timeSig[1]) * 4;
		}
		this._timeSignature = timeSig;
	}

	/**
	 * When the Transport.loop = true, this is the starting position of the loop.
	 */
	get loopStart(): Time {
		return new TimeClass(this.context, this._loopStart, "i").toSeconds();
	}
	set loopStart(startPosition: Time) {
		this._loopStart = this.toTicks(startPosition);
	}

	/**
	 * When the Transport.loop = true, this is the ending position of the loop.
	 */
	get loopEnd(): Time {
		return new TimeClass(this.context, this._loopEnd, "i").toSeconds();
	}
	set loopEnd(endPosition: Time) {
		this._loopEnd = this.toTicks(endPosition);
	}

	/**
	 * If the transport loops or not.
	 */
	get loop(): boolean {
		return this._loop.get(this._activeTickTime ?? this.now());
	}
	set loop(loop) {
		const time = this._activeTickTime ?? this.now();
		this._loop.cancel(time);
		this._loop.set(loop, time);
	}

	/**
	 * Set the loop start and stop at the same time.
	 * @example
	 * // loop over the first measure
	 * Tone.getTransport().setLoopPoints(0, "1m");
	 * Tone.getTransport().loop = true;
	 */
	setLoopPoints(
		startPosition: TransportTime,
		endPosition: TransportTime
	): this {
		this.loopStart = startPosition;
		this.loopEnd = endPosition;
		return this;
	}

	/**
	 * The swing value. Between 0-1 where 1 equal to the note + half the subdivision.
	 */
	get swing(): NormalRange {
		return this._swingAmount;
	}
	set swing(amount: NormalRange) {
		// scale the values to a normal range
		this._swingAmount = amount;
	}

	/**
	 * Set the subdivision which the swing will be applied to.
	 * The default value is an 8th note. Value must be less
	 * than a quarter note.
	 */
	get swingSubdivision(): Subdivision {
		return new TicksClass(this.context, this._swingTicks).toNotation();
	}
	set swingSubdivision(subdivision: Subdivision) {
		this._swingTicks = this.toTicks(subdivision);
	}

	/**
	 * The Transport's position in Bars:Beats:Sixteenths.
	 * Setting the value will jump to that position right away.
	 */
	get position(): BarsBeatsSixteenths | Time {
		const now = this.now();
		const ticks = this._clock.getTicksAtTime(now);
		return new TicksClass(this.context, ticks).toBarsBeatsSixteenths();
	}
	set position(progress: Time) {
		const ticks = this.toTicks(progress);
		this.ticks = ticks;
	}

	/**
	 * The Transport's position in seconds.
	 * Setting the value will jump to that position right away.
	 */
	get seconds(): Seconds {
		return this._clock.seconds;
	}
	set seconds(s: Seconds) {
		const now = this.now();
		const ticks = this._clock.frequency.timeToTicks(s, now);
		this.ticks = ticks;
	}

	/**
	 * The Transport's loop position as a normalized value. Always
	 * returns 0 if the Transport.loop = false.
	 */
	get progress(): NormalRange {
		if (this.loop) {
			const loopDuration = this._loopEnd - this._loopStart;
			if (loopDuration === 0) {
				return 0;
			}
			const now = this.now();
			const ticks = this._clock.getTicksAtTime(now);
			return (ticks - this._loopStart) / loopDuration;
		} else {
			return 0;
		}
	}

	/**
	 * The Transport's current tick position.
	 */
	get ticks(): Ticks {
		return this._clock.ticks;
	}
	set ticks(t: Ticks) {
		assertUsedScheduleTime();

		// "floor" ensures that any events scheduled on this tick will be called.
		t = Math.floor(t);

		if (this._clock.ticks === t) {
			return;
		}
		const now = this.now();
		// stop everything synced to the transport
		if (this.state === "started") {
			const ticks = this._clock.getTicksAtTime(now);
			// schedule to start on the next tick, #573
			const remainingTick = this._clock.frequency.getDurationOfTicks(
				Math.ceil(ticks) - ticks,
				now
			);
			const time = isFinite(remainingTick) ? now + remainingTick : now;
			this._refreshPendingTimes();
			this._pendingEvents = this._pendingEvents.filter(
				(entry) => entry.invokeTime < time
			);
			if (
				this._activeSeekCutoff !== null &&
				time < this._activeSeekCutoff
			) {
				this._activeSeekCutoff = time;
			}
			this.emit("stop", time);
			this._clock.setTicksAtTime(t, time);
			// restart it with the new time
			this.emit("start", time, this._clock.getSecondsAtTime(time));
		} else {
			this._pendingEvents = [];
			this._pausedEvents = [];
			this._pausedAtTicks = null;
			if (this._activeSeekCutoff !== null) {
				this._activeSeekCutoff = -Infinity;
			}
			this._clock.setTicksAtTime(t, now);
			this.emit("ticks", now);
		}
	}

	/**
	 * Get the clock's ticks at the given time.
	 * @param  time  When to get the tick value
	 * @return The tick value at the given time.
	 */
	getTicksAtTime(time?: Time): Ticks {
		return this._clock.getTicksAtTime(time);
	}

	/**
	 * Set the Transport's {@link ticks} value at the given time
	 * @param  ticks  The tick value to set
	 * @param  time   The Context time at which to set the seconds value
	 */
	setTicksAtTime(ticks: Ticks, time: Time): this {
		this._clock.setTicksAtTime(ticks, time);
		return this;
	}

	/**
	 * Return the elapsed seconds at the given time.
	 * @param  time  When to get the elapsed seconds
	 * @return  The number of elapsed seconds
	 */
	getSecondsAtTime(time: Time): Seconds {
		return this._clock.getSecondsAtTime(time);
	}

	/**
	 * Set the Transport's {@link seconds} value at the given time.
	 * @param seconds The seconds value to set
	 * @param time The Context time at which to set the seconds value
	 */
	setSecondsAtTime(seconds: Seconds, time: Time): this {
		this.setTicksAtTime(this.toTicks(seconds), time);
		return this;
	}

	/**
	 * Pulses Per Quarter note. This is the smallest resolution
	 * the Transport timing supports. This should be set once
	 * on initialization and not set again. Changing this value
	 * after other objects have been created can cause problems.
	 */
	get PPQ(): number {
		return this._clock.frequency.multiplier;
	}
	set PPQ(ppq: number) {
		if (this._ppq > 0) {
			this._swingTicks = (this._swingTicks / this._ppq) * ppq;
		}
		this._ppq = ppq;
		this._clock.frequency.multiplier = ppq;
	}

	//-------------------------------------
	// 	SYNCING
	//-------------------------------------

	/**
	 * Returns the time aligned to the next subdivision
	 * of the Transport. If the Transport is not started,
	 * it will return 0.
	 * Note: this will not work precisely during tempo ramps.
	 * @param  subdivision  The subdivision to quantize to
	 * @return  The context time of the next subdivision.
	 * @example
	 * // the transport must be started, otherwise returns 0
	 * Tone.getTransport().start();
	 * Tone.getTransport().nextSubdivision("4n");
	 */
	nextSubdivision(subdivision?: Time): Seconds {
		if (this.state !== "started") {
			// if the transport's not started, return 0
			return 0;
		}
		const now = this.now();
		if (!isDefined(subdivision)) {
			return now;
		}
		const subdivisionTicks = this.toTicks(subdivision);
		if (!isFinite(subdivisionTicks) || subdivisionTicks <= 0) {
			return now;
		}
		// the remainder of the current ticks and the subdivision
		const transportPos = this.getTicksAtTime(now);
		const tol = Math.min(
			subdivisionTicks * 0.25,
			Math.max(1e-11, Math.abs(transportPos) * 1e-12)
		);
		const nearestMultiple =
			Math.round(transportPos / subdivisionTicks) * subdivisionTicks;
		const rawRem = transportPos % subdivisionTicks;
		const normalizedRem = rawRem < 0 ? rawRem + subdivisionTicks : rawRem;
		const remainingTicks =
			Math.abs(transportPos - nearestMultiple) < tol
				? nearestMultiple + subdivisionTicks - transportPos
				: subdivisionTicks - normalizedRem;
		return this._clock.nextTickTime(remainingTicks, now);
	}

	/**
	 * Attaches the signal to the tempo control signal so that
	 * any changes in the tempo will change the signal in the same
	 * ratio.
	 *
	 * @param signal
	 * @param ratio Optionally pass in the ratio between the two signals.
	 * 			Otherwise it will be computed based on their current values.
	 */
	syncSignal(signal: Signal<any>, ratio?: number): this {
		const now = this.now();
		const immediate = this.immediate();
		let source: TickParam<"bpm"> | ToneAudioNode<any> = this.bpm;
		let sourceValue = 1 / (60 / source.getValueAtTime(now) / this.PPQ);
		let nodes: ToneAudioNode<any>[] = [];
		// If the signal is in the time domain, sync it to the reciprocal of
		// the tempo instead of the tempo.
		if (signal.units === "time") {
			// The input to Pow should be in the range [1 / 4096, 1], where
			// where 4096 is half of the buffer size of Pow's waveshaper.
			// Pick a scaling factor based on the initial tempo that ensures
			// that the initial input is in this range, while leaving room for
			// tempo changes.
			const scaleFactor = 1 / 64 / sourceValue;
			const scaleBefore = new Gain({
				context: this.context,
				gain: scaleFactor,
			});
			const reciprocal = new Pow({
				context: this.context,
				value: -1,
			});
			const scaleAfter = new Gain({
				context: this.context,
				gain: scaleFactor,
			});
			// @ts-ignore
			source.chain(scaleBefore, reciprocal, scaleAfter);
			source = scaleAfter;
			sourceValue = 1 / sourceValue;
			nodes = [scaleBefore, reciprocal, scaleAfter];
		}
		const initial = signal.getValueAtTime(now);
		if (!ratio) {
			// get the sync ratio
			if (initial !== 0) {
				ratio = initial / sourceValue;
			} else {
				ratio = 0;
			}
		}
		const ratioSignal = new Gain({
			context: this.context,
			gain: ratio,
		});
		// @ts-ignore
		source.connect(ratioSignal);
		// @ts-ignore
		ratioSignal.connect(signal._param);
		nodes.push(ratioSignal);
		this._syncedSignals.push({
			initial,
			nodes: nodes,
			signal,
		});
		// Zero at currentTime to match the immediate audio-graph connection
		// instead of deferring by lookAhead (which doubles the summed signal).
		signal.cancelScheduledValues(immediate);
		signal.setValueAtTime(0, immediate);
		return this;
	}

	/**
	 * Disconnect the tempo signal from the entry node of a synced signal chain.
	 */
	private _disconnectSyncedSignal(syncedSignal: SyncedSignalEvent): void {
		if (syncedSignal.nodes.length > 0 && !this._clock.frequency.disposed) {
			const firstNode = syncedSignal.nodes[0];
			if (!firstNode.disposed) {
				try {
					this._clock.frequency.disconnect(firstNode);
				} catch {
					// ignore if already disconnected
				}
			}
		}
	}

	/**
	 * Unsyncs a previously synced signal from the transport's control.
	 * @see {@link syncSignal}.
	 */
	unsyncSignal(signal: Signal<any>): this {
		const immediate = this.immediate();
		for (let i = this._syncedSignals.length - 1; i >= 0; i--) {
			const syncedSignal = this._syncedSignals[i];
			if (syncedSignal.signal === signal) {
				this._disconnectSyncedSignal(syncedSignal);
				syncedSignal.nodes.forEach((node) => {
					if (!node.disposed) {
						node.dispose();
					}
				});
				if (!syncedSignal.signal.disposed) {
					// Restore at currentTime to match immediate node disconnection
					// instead of leaving a lookAhead-long 0 dropout.
					syncedSignal.signal.cancelScheduledValues(immediate);
					syncedSignal.signal.setValueAtTime(
						syncedSignal.initial,
						immediate
					);
				}
				this._syncedSignals.splice(i, 1);
			}
		}
		return this;
	}

	/**
	 * Clean up.
	 */
	dispose(): this {
		if (this.disposed) {
			return this;
		}
		super.dispose();
		this._pendingEvents = [];
		this._pausedEvents = [];
		this._pausedAtTicks = null;
		const scheduledEvents = Object.values(this._scheduledEvents) as Array<{
			event: TransportEvent;
		}>;
		this._scheduledEvents = {};
		for (const item of scheduledEvents) {
			item.event.dispose();
		}
		const syncedSignals = this._syncedSignals;
		this._syncedSignals = [];
		for (const syncedSignal of syncedSignals) {
			this._disconnectSyncedSignal(syncedSignal);
			for (const node of syncedSignal.nodes) {
				if (!node.disposed) {
					node.dispose();
				}
			}
		}
		this._clock.dispose();
		writable(this, "bpm");
		this._timeline.dispose();
		this._repeatedEvents.dispose();
		this._loop.dispose();
		Emitter.prototype.dispose.call(this);
		return this;
	}

	//-------------------------------------
	// EMITTER MIXIN TO SATISFY COMPILER
	//-------------------------------------

	on!: (
		event: TransportEventNames,
		callback: (...args: any[]) => void
	) => this;
	once!: (
		event: TransportEventNames,
		callback: (...args: any[]) => void
	) => this;
	off!: (
		event: TransportEventNames,
		callback?: ((...args: any[]) => void) | undefined
	) => this;
	emit!: (event: any, ...args: any[]) => this;
}

Emitter.mixin(TransportInstance);

//-------------------------------------
// 	INITIALIZATION
//-------------------------------------

onContextInit((context) => {
	context.transport = new TransportInstance({ context });
});

onContextClose((context) => {
	context.transport.dispose();
});
