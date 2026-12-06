import { Seconds, Ticks } from "../type/Units.js";
import { noOp } from "../util/Interface.js";
import type { TransportInstance as Transport } from "./Transport.js";

export interface TransportEventOptions {
	callback: (time: number) => void;
	once: boolean;
	time: Ticks;
}

/**
 * TransportEvent is an internal class used by {@link TransportInstance}
 * to schedule events. Do no invoke this class directly, it is
 * handled from within Tone.Transport.
 */
export class TransportEvent {
	/**
	 * Reference to the Transport that created it
	 */
	protected transport: Transport;

	/**
	 * The unique id of the event
	 */
	id: number = TransportEvent._eventId++;

	/**
	 * The time the event starts
	 */
	time: Ticks;

	/**
	 * The callback to invoke
	 */
	protected callback?: (time: Seconds) => void;

	/**
	 * Optional internal hook invoked when `_processTick` consumes this
	 * event's musical tick and defers it into Transport's pending queue.
	 * @internal
	 */
	onDefer?: () => void;

	/**
	 * If the event should be removed after being invoked.
	 */
	private _once: boolean;

	/**
	 * The remaining value between the passed in time, and Math.floor(time).
	 * This value is later added back when scheduling to get sub-tick precision.
	 */
	protected _remainderTime = 0;

	/**
	 * @param transport The transport object which the event belongs to
	 */
	constructor(transport: Transport, opts: Partial<TransportEventOptions>) {
		const options: TransportEventOptions = Object.assign(
			TransportEvent.getDefaults(),
			opts
		);

		this.transport = transport;
		this.callback = options.callback;
		this._once = options.once;
		this.time = Math.floor(options.time);
		this._remainderTime = isFinite(options.time)
			? options.time - this.time
			: 0;
	}

	static getDefaults(): TransportEventOptions {
		return {
			callback: noOp,
			once: false,
			time: 0,
		};
	}

	/**
	 * Current ID counter
	 */
	private static _eventId = 0;

	/**
	 * Get the time and remainder time.
	 */
	get floatTime(): number {
		return this.time + this._remainderTime;
	}

	/**
	 * Whether this event still has an active callback (not disposed or cleared).
	 * @internal
	 */
	get hasCallback(): boolean {
		return this.callback !== undefined;
	}

	/**
	 * Whether this event should be removed after being invoked once.
	 * @internal
	 */
	get isOnce(): boolean {
		return this._once;
	}

	/**
	 * Resolve the AudioContext time at which this event should be invoked,
	 * or `null` if the event has been cleared or its sub-tick remainder is
	 * unreachable (e.g. at 0 BPM).
	 * @internal
	 */
	resolveInvokeTime(time: Seconds): Seconds | null {
		if (!this.callback) {
			return null;
		}
		if (this._remainderTime === 0) {
			return time;
		}
		let remainderDuration = this.transport.bpm.getDurationOfTicks(
			this._remainderTime,
			time
		);
		if (!isFinite(remainderDuration)) {
			const snapTol = Math.min(
				0.25,
				Math.max(1e-9, Math.abs(this.time) * 1e-12)
			);
			remainderDuration = this.transport.bpm.getDurationOfTicks(
				Math.max(0, this._remainderTime - snapTol),
				time
			);
			if (!isFinite(remainderDuration)) {
				return null;
			}
		}
		return time + Math.max(0, remainderDuration);
	}

	/**
	 * Invoke the event callback.
	 * @param  time  The AudioContext time in seconds of the event
	 */
	invoke(time: Seconds): void {
		const invokeTime = this.resolveInvokeTime(time);
		if (invokeTime !== null) {
			this.invokeAtTime(invokeTime);
		}
	}

	/**
	 * Invoke the event callback at an exact AudioContext time.
	 * @param  time  The AudioContext time in seconds of the event
	 */
	invokeAtTime(time: Seconds): void {
		const callback = this.callback;
		if (!callback) {
			return;
		}
		if (this._once) {
			this.transport.clear(this.id);
			this.dispose();
		}
		callback(time);
	}

	/**
	 * Clean up
	 */
	dispose(): this {
		this.callback = undefined;
		this.onDefer = undefined;
		return this;
	}
}
