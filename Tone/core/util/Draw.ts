import {
	onContextClose,
	onContextInit,
} from "../context/ContextInitialization.js";
import {
	ToneWithContext,
	ToneWithContextOptions,
} from "../context/ToneWithContext.js";
import { Seconds, Time } from "../type/Units.js";
import { Timeline, TimelineEvent } from "./Timeline.js";

interface DrawEvent extends TimelineEvent {
	callback: () => void;
}

type AggregateErrorClass = new (errors: unknown[], message?: string) => Error;

interface MultiCallbackError extends Error {
	errors: unknown[];
}

function createMultiCallbackError(errors: unknown[]): Error {
	const globalScope = (
		typeof globalThis === "object"
			? globalThis
			: typeof self === "object"
				? self
				: undefined
	) as { AggregateError?: AggregateErrorClass } | undefined;
	const AggregateErrorConstructor = globalScope?.AggregateError;
	if (typeof AggregateErrorConstructor === "function") {
		return new AggregateErrorConstructor(
			errors,
			"Multiple Draw callbacks threw errors"
		);
	}
	const fallback = new Error(
		"Multiple Draw callbacks threw errors"
	) as MultiCallbackError;
	fallback.errors = errors;
	return fallback;
}

/**
 * Draw is useful for synchronizing visuals and audio events.
 * Callbacks from Tone.Transport or any of the Tone.Event classes
 * always happen _before_ the scheduled time and are not synchronized
 * to the animation frame so they are not good for triggering tightly
 * synchronized visuals and sound. Draw makes it easy to schedule
 * callbacks using the AudioContext time and uses requestAnimationFrame.
 * @example
 * Tone.Transport.schedule((time) => {
 * 	// use the time argument to schedule a callback with Draw
 * 	Tone.Draw.schedule(() => {
 * 		// do drawing or DOM manipulation here
 * 		console.log(time);
 * 	}, time);
 * }, "+0.5");
 * Tone.Transport.start();
 * @category Core
 */
export class DrawInstance extends ToneWithContext<ToneWithContextOptions> {
	readonly name: string = "Draw";

	/**
	 * The duration after which events are not invoked.
	 */
	expiration: Seconds = 0.25;

	/**
	 * The amount of time before the scheduled time
	 * that the callback can be invoked. Default is
	 * half the time of an animation frame (0.008 seconds).
	 */
	anticipation: Seconds = 0.008;

	/**
	 * All of the events.
	 */
	private _events: Timeline<DrawEvent> = new Timeline();

	/**
	 * The draw loop
	 */
	private _boundDrawLoop = this._drawLoop.bind(this);

	/**
	 * The animation frame id
	 */
	private _animationFrame = -1;

	/**
	 * True while _drawLoop is actively processing callbacks for the current frame.
	 */
	private _inDrawLoop = false;

	/**
	 * Schedule a function at the given time to be invoked
	 * on the nearest animation frame.
	 * @param  callback  Callback is invoked at the given time.
	 * @param  time      The time relative to the AudioContext time to invoke the callback.
	 * @example
	 * Tone.Transport.scheduleRepeat(time => {
	 * 	Tone.Draw.schedule(() => console.log(time), time);
	 * }, 1);
	 * Tone.Transport.start();
	 */
	schedule(callback: () => void, time: Time): this {
		if (this.disposed) {
			return this;
		}
		this._events.add({
			callback,
			time: this.toSeconds(time),
		});
		// start the draw loop if not already scheduled or executing
		if (this._animationFrame === -1 && !this._inDrawLoop) {
			this._animationFrame = requestAnimationFrame(this._boundDrawLoop);
		}
		return this;
	}

	/**
	 * Cancel events scheduled after the given time
	 * @param  after  Time after which scheduled events will be removed from the scheduling timeline.
	 */
	cancel(after?: Time): this {
		if (this.disposed) {
			return this;
		}
		this._events.cancel(this.toSeconds(after));
		if (this._events.length === 0 && this._animationFrame !== -1) {
			cancelAnimationFrame(this._animationFrame);
			this._animationFrame = -1;
		}
		return this;
	}

	/**
	 * The draw loop
	 */
	private _drawLoop(): void {
		this._animationFrame = -1;
		if (this.disposed) {
			return;
		}
		let errors: unknown[] | undefined;
		this._inDrawLoop = true;
		try {
			const now = this.context.currentTime;
			this._events.forEachBefore(now + this.anticipation, (event) => {
				if (this.disposed) {
					return;
				}
				const prevLength = this._events.length;
				this._events.remove(event);
				if (this._events.length === prevLength) {
					return;
				}
				if (now - event.time <= this.expiration) {
					try {
						event.callback();
					} catch (err) {
						if (!errors) {
							errors = [err];
						} else {
							errors.push(err);
						}
					}
				}
			});
		} finally {
			this._inDrawLoop = false;
			if (
				!this.disposed &&
				this._events.length > 0 &&
				this._animationFrame === -1
			) {
				this._animationFrame = requestAnimationFrame(
					this._boundDrawLoop
				);
			}
		}
		if (errors) {
			if (errors.length === 1) {
				throw errors[0];
			}
			throw createMultiCallbackError(errors);
		}
	}

	dispose(): this {
		super.dispose();
		this._events.dispose();
		if (this._animationFrame !== -1) {
			cancelAnimationFrame(this._animationFrame);
			this._animationFrame = -1;
		}
		return this;
	}
}

//-------------------------------------
// 	INITIALIZATION
//-------------------------------------

onContextInit((context) => {
	context.draw = new DrawInstance({ context });
});

onContextClose((context) => {
	context.draw.dispose();
});
