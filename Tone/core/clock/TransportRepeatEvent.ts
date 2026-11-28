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
	 * Scheduled child one-shot event entries grouped by integer tick.
	 */
	private _scheduled: Array<{ id: number; intTick: number }> = [];

	/**
	 * Integer step index from floatTime used to compute _nextTick without cumulative float drift.
	 */
	private _stepIndex = 0;

	/**
	 * The time of the next event
	 */
	private _nextTick = this.time;

	/**
	 * a reference to the bound start method
	 */
	private _boundRestart = this._restart.bind(this);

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
		this.transport.on("loopStart", this._boundRestart);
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
	private _invokeEntry(
		entry: { id: number; intTick: number },
		time: Seconds
	): void {
		if (!this.callback) {
			return;
		}
		const idx = this._scheduled.indexOf(entry);
		if (idx !== -1) {
			this._scheduled.splice(idx, 1);
		}
		this._fillScheduled();
		this.callback?.(time);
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
		if (this._interval <= 0) {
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
				this._stepIndex++;
				this._nextTick =
					this.floatTime + this._stepIndex * this._interval;
				const entry = { id: -1, intTick: groupTick };
				entry.id = this.transport.scheduleOnce(
					(time) => this._invokeEntry(entry, time),
					new TicksClass(this.context, scheduledTick)
				);
				this._scheduled.push(entry);
			}
		}
	}

	/**
	 * Clear all currently queued child one-shot events from the transport.
	 */
	private _clearScheduled(): void {
		for (const entry of this._scheduled) {
			this.transport.clear(entry.id);
		}
		this._scheduled = [];
	}

	/**
	 * Re-compute the events when the transport time has changed from a start/ticks/loopStart event
	 */
	private _restart(time?: Time): void {
		this._clearScheduled();
		const ticks = this.transport.getTicksAtTime(time);
		if (GT(ticks, this.floatTime) && this._interval > 0) {
			// the event is not being scheduled from the beginning and should be offset
			this._stepIndex = Math.ceil(
				(ticks - this.floatTime) / this._interval
			);
		} else {
			this._stepIndex = 0;
		}
		this._nextTick = this.floatTime + this._stepIndex * this._interval;
		this._fillScheduled();
	}

	/**
	 * Clean up
	 */
	dispose(): this {
		super.dispose();
		this._clearScheduled();
		this.transport.off("start", this._boundRestart);
		this.transport.off("loopStart", this._boundRestart);
		this.transport.off("ticks", this._boundRestart);
		return this;
	}
}
