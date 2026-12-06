import { BaseContext } from "../context/BaseContext.js";
import { TicksClass } from "../type/Ticks.js";
import { Seconds, Ticks, Time } from "../type/Units.js";
import { GT, LT } from "../util/Math.js";
import type { TransportInstance as Transport } from "./Transport.js";
import { TransportEvent, TransportEventOptions } from "./TransportEvent.js";

interface TransportRepeatEventOptions extends TransportEventOptions {
	interval: Ticks;
	duration: Ticks;
}

interface ScheduledRepeatEntry {
	id: number;
	intTick: number;
	stepIndex: number;
}

/**
 * TransportRepeatEvent is an internal class used by Tone.Transport
 * to schedule repeat events. This class should not be instantiated directly.
 */
export class TransportRepeatEvent extends TransportEvent {
	/**
	 * When the event should stop repeating
	 */
	private duration: Ticks;

	/**
	 * The interval of the repeated event
	 */
	private _interval: Ticks;

	/**
	 * Scheduled child one-shot event entries awaiting their musical tick on `_timeline`.
	 */
	private _scheduled: ScheduledRepeatEntry[] = [];

	/**
	 * Child one-shot event entries whose musical tick has been consumed and deferred
	 * into Transport's pending/paused queue, tracked until invoked or cancelled.
	 */
	private _deferred: Set<ScheduledRepeatEntry> = new Set();

	/**
	 * Integer step index from floatTime used to compute _nextTick without cumulative float drift.
	 */
	private _stepIndex = 0;

	/**
	 * The time of the next event
	 */
	private _nextTick = this.time;

	/**
	 * a reference to the bound start/ticks restart method
	 */
	private _boundRestart = (time?: Time): void => {
		this._restart(time, false);
	};

	/**
	 * a reference to the bound loopStart restart method
	 */
	private _boundLoopRestart = (time?: Time): void => {
		this._restart(time, true);
	};

	/**
	 * a reference to the bound stop method
	 */
	private _boundStop = this._pruneDeferred.bind(this);

	/**
	 * The audio context belonging to this event
	 */
	protected context: BaseContext;

	/**
	 * @param transport The transport object which the event belongs to
	 */
	constructor(
		transport: Transport,
		opts: Partial<TransportRepeatEventOptions>
	) {
		super(transport, opts);

		const options = Object.assign(TransportRepeatEvent.getDefaults(), opts);

		this.duration = options.duration;
		this._interval = options.interval;
		this._nextTick = options.time;
		this.transport.on("start", this._boundRestart);
		this.transport.on("stop", this._boundStop);
		this.transport.on("loopStart", this._boundLoopRestart);
		this.transport.on("ticks", this._boundRestart);
		this.context = this.transport.context;
		this._restart();
	}

	static getDefaults(): TransportRepeatEventOptions {
		return Object.assign({}, TransportEvent.getDefaults(), {
			duration: Infinity,
			interval: 1,
			once: false,
		});
	}

	/**
	 * Invoke the callback. Child one-shot events already applied sub-tick remainder timing.
	 * @param  time  The AudioContext time in seconds of the event
	 */
	invoke(time: Seconds): void {
		if (!this.callback) {
			return;
		}
		this._fillScheduled();
		this.callback(time);
	}

	/**
	 * Invoke a specific scheduled child occurrence, pruning it before queuing ahead.
	 */
	private _invokeEntry(entry: ScheduledRepeatEntry, time: Seconds): void {
		if (!this.callback) {
			return;
		}
		const idx = this._scheduled.indexOf(entry);
		if (idx !== -1) {
			this._scheduled.splice(idx, 1);
		} else if (!this._deferred.delete(entry)) {
			return;
		}
		this._fillScheduled();
		this.callback?.(time);
	}

	/**
	 * Detach a child entry from the 2-tick lookahead queue once `_processTick`
	 * consumes its musical tick and defers it into Transport's pending queue.
	 */
	private _deferEntry(entry: ScheduledRepeatEntry): void {
		if (!this.callback) {
			return;
		}
		const idx = this._scheduled.indexOf(entry);
		if (idx === -1) {
			return;
		}
		this._scheduled.splice(idx, 1);
		this._deferred.add(entry);
		this._fillScheduled();
	}

	/**
	 * Whether the repeat interval is finite and strictly greater than tick epsilon.
	 */
	private _hasValidInterval(): boolean {
		return isFinite(this._interval) && GT(this._interval, 0);
	}

	/**
	 * Count distinct integer ticks currently queued in `_scheduled`.
	 */
	private _distinctScheduledTickCount(): number {
		let count = 0;
		let prevTick = NaN;
		for (const entry of this._scheduled) {
			if (entry.intTick !== prevTick) {
				count++;
				prevTick = entry.intTick;
			}
		}
		return count;
	}

	/**
	 * Queue upcoming integer-tick groups until two distinct integer ticks are scheduled ahead.
	 */
	private _fillScheduled(): void {
		if (!this._hasValidInterval() || !isFinite(this.floatTime)) {
			return;
		}
		const endTick = this.floatTime + this.duration;
		while (
			this._distinctScheduledTickCount() < 2 &&
			LT(this._nextTick, endTick)
		) {
			const groupTick = Math.floor(this._nextTick);
			while (
				LT(this._nextTick, endTick) &&
				Math.floor(this._nextTick) === groupTick
			) {
				const scheduledTick = this._nextTick;
				const stepIndex = this._stepIndex;
				this._stepIndex++;
				const nextTick =
					this.floatTime + this._stepIndex * this._interval;
				const entry: ScheduledRepeatEntry = {
					id: -1,
					intTick: groupTick,
					stepIndex,
				};
				entry.id = this.transport.scheduleOnce(
					(time) => this._invokeEntry(entry, time),
					new TicksClass(this.context, scheduledTick)
				);
				this.transport.setEventDeferCallback(entry.id, () =>
					this._deferEntry(entry)
				);
				this._scheduled.push(entry);
				if (!(nextTick > scheduledTick)) {
					this._nextTick = Infinity;
					return;
				}
				this._nextTick = nextTick;
			}
		}
	}

	/**
	 * Add all currently queued and in-flight deferred child event IDs to `target`.
	 */
	collectScheduledIds(target: Set<number>): void {
		for (const entry of this._scheduled) {
			target.add(entry.id);
		}
		for (const entry of this._deferred) {
			target.add(entry.id);
		}
	}

	/**
	 * Dispose any tracked deferred child events that are no longer queued in
	 * Transport's pending queue.
	 */
	private _pruneDeferred(): void {
		for (const entry of Array.from(this._deferred)) {
			if (!this.transport.isPendingEvent(entry.id)) {
				this._deferred.delete(entry);
				this.transport.clear(entry.id);
			}
		}
	}

	/**
	 * Clear all currently queued child one-shot events from the transport.
	 * When `includePendingDeferred` is false, in-flight deferred child events
	 * still active in Transport's pending queue (e.g. preserved across pause/resume)
	 * are retained.
	 */
	private _clearScheduled(includePendingDeferred = true): void {
		for (const entry of this._scheduled) {
			this.transport.clear(entry.id);
		}
		this._scheduled = [];
		if (includePendingDeferred) {
			for (const entry of this._deferred) {
				this.transport.clear(entry.id);
			}
			this._deferred.clear();
		} else {
			this._pruneDeferred();
		}
	}

	/**
	 * Whether an active deferred child entry for `stepIndex` from the current
	 * loop epoch is already pending at or after `minInvokeTime`.
	 */
	private _hasDeferredStep(
		stepIndex: number,
		minInvokeTime?: Seconds
	): boolean {
		for (const entry of this._deferred) {
			if (
				entry.stepIndex === stepIndex &&
				this.transport.isPendingEvent(entry.id, minInvokeTime, true)
			) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Re-compute the events when the transport time has changed from a start/ticks/loopStart event
	 */
	private _restart(time?: Time, isLoop = false): void {
		const isActive = Boolean(this.callback) && this._hasValidInterval();
		this._clearScheduled(!isActive);
		if (!isActive) {
			this._stepIndex = 0;
			this._nextTick = this.floatTime;
			return;
		}
		const rawTicks = this.transport.getTicksAtTime(time);
		const rawSnapTol = Math.max(1e-9, Math.abs(rawTicks) * 1e-12);
		const roundedTicks = Math.round(rawTicks);
		const ticks =
			Math.abs(rawTicks - roundedTicks) < rawSnapTol
				? roundedTicks
				: rawTicks;
		const snapTol = Math.max(1e-9, Math.abs(ticks) * 1e-12);
		if (this.floatTime < ticks - snapTol) {
			// the event is not being scheduled from the beginning and should be offset
			const steps = (ticks - this.floatTime) / this._interval;
			const nearestStep = Math.round(steps);
			const candidateTick = this.floatTime + nearestStep * this._interval;
			const useNearest =
				nearestStep > 0 &&
				candidateTick >= ticks - snapTol &&
				candidateTick <= ticks + snapTol;
			this._stepIndex = useNearest
				? nearestStep
				: Math.max(1, Math.ceil(steps));
			this._nextTick = useNearest
				? Math.max(ticks, candidateTick)
				: this.floatTime + this._stepIndex * this._interval;
		} else {
			this._stepIndex = 0;
			this._nextTick = Math.max(ticks, this.floatTime);
		}
		if (!isLoop && this._deferred.size > 0) {
			const restartTime = typeof time === "number" ? time : undefined;
			while (this._hasDeferredStep(this._stepIndex, restartTime)) {
				this._stepIndex++;
				this._nextTick =
					this.floatTime + this._stepIndex * this._interval;
			}
		}
		this._fillScheduled();
	}

	/**
	 * Clean up
	 */
	dispose(): this {
		super.dispose();
		this._clearScheduled(true);
		this.transport.off("start", this._boundRestart);
		this.transport.off("stop", this._boundStop);
		this.transport.off("loopStart", this._boundLoopRestart);
		this.transport.off("ticks", this._boundRestart);
		return this;
	}
}
