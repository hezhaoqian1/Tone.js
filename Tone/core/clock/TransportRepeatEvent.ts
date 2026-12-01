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
		if (idx === -1) {
			return;
		}
		this._scheduled.splice(idx, 1);
		this._fillScheduled();
		this.callback?.(time);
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
				this._stepIndex++;
				const nextTick =
					this.floatTime + this._stepIndex * this._interval;
				const entry = { id: -1, intTick: groupTick };
				entry.id = this.transport.scheduleOnce(
					(time) => this._invokeEntry(entry, time),
					new TicksClass(this.context, scheduledTick)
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
	 * Add all currently queued child event IDs to `target`.
	 */
	collectScheduledIds(target: Set<number>): void {
		for (const entry of this._scheduled) {
			target.add(entry.id);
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
		if (!this.callback || !this._hasValidInterval()) {
			this._stepIndex = 0;
			this._nextTick = this.floatTime;
			return;
		}
		const rawTicks = this.transport.getTicksAtTime(time);
		const snapTol = Math.max(1e-9, Math.abs(rawTicks) * 1e-12);
		const roundedTicks = Math.round(rawTicks);
		const ticks =
			Math.abs(rawTicks - roundedTicks) < snapTol
				? roundedTicks
				: rawTicks;
		if (GT(ticks, this.floatTime)) {
			// the event is not being scheduled from the beginning and should be offset
			const steps = (ticks - this.floatTime) / this._interval;
			const nearestStep = Math.round(steps);
			const candidateTick = this.floatTime + nearestStep * this._interval;
			const useNearest =
				nearestStep > 0 &&
				Math.abs(steps - nearestStep) <=
					Math.max(1e-11, Math.abs(steps) * 1e-12) &&
				candidateTick >= ticks - snapTol;
			this._stepIndex = useNearest ? nearestStep : Math.ceil(steps);
			this._nextTick = useNearest
				? Math.max(ticks, candidateTick)
				: this.floatTime + this._stepIndex * this._interval;
		} else {
			this._stepIndex = 0;
			this._nextTick = this.floatTime;
		}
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
