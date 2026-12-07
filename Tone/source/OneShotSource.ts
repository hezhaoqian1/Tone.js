import { Gain } from "../core/context/Gain.js";
import {
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../core/context/ToneAudioNode.js";
import { GainFactor, Seconds, Time } from "../core/type/Units.js";
import { assert } from "../core/util/Debug.js";
import { noOp } from "../core/util/Interface.js";
import { EQ, GT } from "../core/util/Math.js";
import { BasicPlaybackState } from "../core/util/StateTimeline.js";

export type OneShotSourceCurve = "linear" | "exponential";

type onEndedCallback = (source: OneShotSource<any>) => void;

export interface OneShotSourceOptions extends ToneAudioNodeOptions {
	onended: onEndedCallback;
	fadeIn: Time;
	fadeOut: Time;
	curve: OneShotSourceCurve;
}

/**
 * Base class for fire-and-forget nodes
 */
export abstract class OneShotSource<
	Options extends ToneAudioNodeOptions,
> extends ToneAudioNode<Options> {
	/**
	 * The callback to invoke after the
	 * source is done playing.
	 */
	onended: onEndedCallback = noOp;

	/**
	 * Sources do not have input nodes
	 */
	input: undefined;

	/**
	 * The start time
	 */
	protected _startTime = -1;

	/**
	 * The stop time
	 */
	protected _stopTime = -1;

	/**
	 * The time at which the current stop envelope begins fading out
	 */
	protected _stopStartTime = -1;

	/**
	 * The raw start time passed to `_startGain`
	 */
	private _gainStartTime = -1;

	/**
	 * The context `currentTime` at which `_startGain` was invoked
	 */
	private _startContextTime = -1;

	/**
	 * The fadeIn duration applied by `_startGain`
	 */
	private _fadeInTime: Seconds = 0;

	/**
	 * The target gain passed to `_startGain`
	 */
	private _startGainValue: GainFactor = 1;

	/**
	 * The curve applied by `_startGain`
	 */
	private _startCurve: OneShotSourceCurve = "linear";

	/**
	 * The fadeOut duration applied by the active stop envelope
	 */
	private _stopFadeOutTime: Seconds = 0;

	/**
	 * Whether a stop envelope has already begun attenuating the gain
	 */
	private _hasAttenuated = false;

	/**
	 * The end time of an active mid-fadeOut cancelStop recovery ramp
	 */
	private _recoveryEndTime = -1;

	/**
	 * The id of the timeout
	 */
	private _timeout = -1;

	/**
	 * Whether the onended lifecycle has already been handled
	 */
	private _hasEnded = false;

	/**
	 * The id of the scheduled idle callback for online auto-disposal
	 */
	private _disposeIdleId: number | null = null;

	/**
	 * The id of the scheduled fallback timeout for online auto-disposal
	 */
	private _disposeTimeoutId: ReturnType<typeof setTimeout> | null = null;

	/**
	 * The public output node
	 */
	output: Gain = new Gain({
		context: this.context,
		gain: 0,
	});

	/**
	 * The output gain node.
	 */
	protected _gainNode = this.output;

	/**
	 * The fadeIn time of the amplitude envelope.
	 */
	protected _fadeIn: Time;

	/**
	 * The fadeOut time of the amplitude envelope.
	 */
	protected _fadeOut: Time;

	/**
	 * The curve applied to the fades, either "linear" or "exponential"
	 */
	protected _curve: OneShotSourceCurve;

	constructor(options: OneShotSourceOptions) {
		super(options);

		this._fadeIn = options.fadeIn;
		this._fadeOut = options.fadeOut;
		this._curve = options.curve;
		this.onended = options.onended;
	}

	static getDefaults(): OneShotSourceOptions {
		return Object.assign(ToneAudioNode.getDefaults(), {
			curve: "linear" as OneShotSourceCurve,
			fadeIn: 0,
			fadeOut: 0,
			onended: noOp,
		});
	}

	/**
	 * Stop the source node
	 */
	protected abstract _stopSource(time: Seconds): void;

	/**
	 * Start the source node at the given time
	 * @param  time When to start the node
	 */
	protected abstract start(time?: Time): this;
	/**
	 * Schedule the initial start / fadeIn gain envelope
	 */
	private _scheduleStartGain(): void {
		const time = this._gainStartTime;
		const fadeInTime = this._fadeInTime;
		const gain = this._startGainValue;
		if (fadeInTime > 0) {
			this._gainNode.gain.setValueAtTime(0, time);
			if (this._startCurve === "linear") {
				this._gainNode.gain.linearRampToValueAtTime(
					gain,
					time + fadeInTime
				);
			} else {
				this._gainNode.gain.exponentialApproachValueAtTime(
					gain,
					time,
					fadeInTime
				);
			}
		} else {
			this._gainNode.gain.setValueAtTime(gain, time);
		}
	}

	/**
	 * Cancel overlapping events from `cancelTime` and re-schedule the start envelope,
	 * preserving the initial zero anchor when starting shortly after `t = 0`.
	 */
	private _resetStartGain(cancelTime: Seconds): void {
		this._gainNode.gain.cancelScheduledValues(cancelTime);
		if (this._gainStartTime > 0 && cancelTime <= this.sampleTime) {
			this._gainNode.gain.setValueAtTime(0, 0);
		}
		this._scheduleStartGain();
	}

	/**
	 * Restore an uninterrupted fadeIn envelope after cancelling a stop scheduled
	 * inside or right after it, without sampling a zero-fadeOut stop at `prevStopStartTime`.
	 */
	private _restoreFadeIn(
		prevStopStartTime: Seconds,
		fadeInEnd: Seconds
	): void {
		if (GT(prevStopStartTime, fadeInEnd)) {
			this._gainNode.gain.cancelScheduledValues(prevStopStartTime);
			return;
		}
		let cancelTime = Math.min(prevStopStartTime, fadeInEnd);
		const linearTailStart = this._gainStartTime + this._fadeInTime * 0.9;
		const needsExpTailHold =
			this._startCurve === "exponential" &&
			!GT(cancelTime, linearTailStart);
		if (needsExpTailHold) {
			cancelTime = Math.min(cancelTime, linearTailStart);
		}
		if (EQ(cancelTime, this._gainStartTime)) {
			this._resetStartGain(this._gainStartTime);
			return;
		}
		this._gainNode.gain.cancelScheduledValues(cancelTime);
		if (needsExpTailHold) {
			this._gainNode.gain.cancelAndHoldAtTime(linearTailStart);
		}
		this._gainNode.gain.linearRampToValueAtTime(
			this._startGainValue,
			fadeInEnd
		);
	}

	/**
	 * Clear the scheduled stop timeout and stop bookkeeping fields
	 */
	private _clearStopState(clearStopTime = true): void {
		this.context.clearTimeout(this._timeout);
		this._timeout = -1;
		if (clearStopTime) {
			this._stopTime = -1;
		}
		this._stopStartTime = -1;
		this._stopFadeOutTime = 0;
	}

	/**
	 * Schedule the stop gain envelope and onended timeout
	 */
	private _scheduleStopEnvelope(
		stopStartTime: Seconds,
		fadeOutTime: Seconds,
		now: Seconds
	): this {
		this._stopStartTime = stopStartTime;
		this._stopFadeOutTime = fadeOutTime;
		this._stopTime = Math.max(stopStartTime + fadeOutTime, now);
		if (
			this._recoveryEndTime !== -1 &&
			!GT(stopStartTime, this._recoveryEndTime + this.sampleTime)
		) {
			this._recoveryEndTime = -1;
		}
		if (fadeOutTime > 0) {
			// start the fade out curve at the given time
			if (this._curve === "linear") {
				this._gainNode.gain.linearRampTo(0, fadeOutTime, stopStartTime);
			} else {
				this._gainNode.gain.targetRampTo(0, fadeOutTime, stopStartTime);
			}
		} else {
			// stop any ongoing ramps, and set the value to 0
			this._gainNode.gain.cancelAndHoldAtTime(stopStartTime);
			this._gainNode.gain.setValueAtTime(0, stopStartTime);
		}
		this.context.clearTimeout(this._timeout);
		this._timeout = this.context.setTimeout(() => {
			// allow additional time for the exponential curve to fully decay
			const additionalTail =
				this._curve === "exponential" ? fadeOutTime * 2 : 0;
			this._stopSource(this.now() + additionalTail);
			this._onended();
		}, this._stopTime - this.context.currentTime);
		return this;
	}

	/**
	 * Cancel any pending stop envelope without causing gain discontinuities.
	 * When `recoverGain` is true and a fadeOut has already attenuated the gain,
	 * smoothly ramps back toward the original start gain.
	 */
	private _cancelStopEnvelope(recoverGain: boolean): void {
		const currentTime = this.context.currentTime;
		const fadeInEnd = this._gainStartTime + this._fadeInTime;
		if (this._stopStartTime === -1) {
			if (
				this._recoveryEndTime !== -1 &&
				currentTime >= Math.max(this._recoveryEndTime, fadeInEnd)
			) {
				this._hasAttenuated = false;
				this._recoveryEndTime = -1;
			}
			this._clearStopState();
			return;
		}
		const prevStopStartTime = this._stopStartTime;
		const prevStopFadeOutTime = this._stopFadeOutTime;
		const recoveryUninterrupted =
			this._recoveryEndTime !== -1 &&
			GT(prevStopStartTime, this._recoveryEndTime + this.sampleTime);

		if (
			!this._hasAttenuated &&
			currentTime <= prevStopStartTime &&
			GT(prevStopStartTime, fadeInEnd + this.sampleTime)
		) {
			// Future stop starts cleanly after the fadeIn envelope
			this._gainNode.gain.cancelScheduledValues(prevStopStartTime);
		} else if (currentTime < this._gainStartTime) {
			// Source has not started yet; cancel pending stop and restore future start
			this._gainNode.gain.cancelAndHoldAtTime(currentTime);
			this._scheduleStartGain();
		} else if (currentTime <= this._startContextTime) {
			// Started during this render quantum (e.g. deferred Clock/Transport tick); restore start envelope
			this._resetStartGain(
				Math.min(prevStopStartTime, this._gainStartTime)
			);
		} else if (
			currentTime > prevStopStartTime ||
			(this._hasAttenuated && !recoveryUninterrupted)
		) {
			// Stop envelope has already begun attenuating (or gain was held attenuated)
			this._hasAttenuated = true;
			const fadeOutTime = Math.max(this.toSeconds(this._fadeOut), 0);
			const recoveryTime =
				fadeOutTime > 0 ? fadeOutTime : prevStopFadeOutTime;
			const currentGain = this._gainNode.gain.getValueAtTime(currentTime);
			if (
				recoverGain &&
				recoveryTime > 0 &&
				!EQ(currentGain, this._startGainValue)
			) {
				if (this._curve === "linear") {
					this._gainNode.gain.linearRampTo(
						this._startGainValue,
						recoveryTime,
						currentTime
					);
				} else {
					this._gainNode.gain.targetRampTo(
						this._startGainValue,
						recoveryTime,
						currentTime
					);
				}
				this._recoveryEndTime = currentTime + recoveryTime;
			} else {
				this._gainNode.gain.cancelAndHoldAtTime(currentTime);
				this._recoveryEndTime = -1;
			}
		} else if (recoveryUninterrupted) {
			// Keep the uninterrupted recovery ramp intact and cancel only the future stop
			this._gainNode.gain.cancelScheduledValues(prevStopStartTime);
			if (currentTime >= Math.max(this._recoveryEndTime, fadeInEnd)) {
				this._hasAttenuated = false;
				this._recoveryEndTime = -1;
			}
		} else if (currentTime <= this._gainStartTime) {
			// currentTime === _gainStartTime and stop overlapped start/fadeIn
			this._resetStartGain(
				Math.min(prevStopStartTime, this._gainStartTime)
			);
		} else if (currentTime < fadeInEnd) {
			// Stop was scheduled during an active fadeIn; cancel stop and restore fadeIn
			this._restoreFadeIn(prevStopStartTime, fadeInEnd);
		} else if (EQ(currentTime, fadeInEnd)) {
			// Stop was scheduled right at fadeInEnd and cancelled at fadeInEnd
			if (this._fadeInTime > 0) {
				this._restoreFadeIn(prevStopStartTime, fadeInEnd);
				this._gainNode.gain.setValueAtTime(
					this._startGainValue,
					currentTime
				);
			} else {
				this._resetStartGain(this._gainStartTime);
			}
		} else {
			// currentTime > fadeInEnd and currentTime <= prevStopStartTime <= fadeInEnd + sampleTime
			this._gainNode.gain.cancelScheduledValues(prevStopStartTime);
			this._gainNode.gain.setValueAtTime(
				this._startGainValue,
				currentTime
			);
		}
		this._clearStopState();
	}

	/**
	 * Start the source at the given time
	 * @param  time When to start the source
	 */
	protected _startGain(time: Seconds, gain: GainFactor = 1): this {
		assert(
			this._startTime === -1,
			"Source cannot be started more than once"
		);
		// apply a fade in envelope
		const currentTime = this.context.currentTime;
		const fadeInTime = Math.max(this.toSeconds(this._fadeIn), 0);

		// record the start time and start envelope parameters
		this._gainStartTime = time;
		this._startContextTime = currentTime;
		this._fadeInTime = fadeInTime;
		this._startGainValue = gain;
		this._startCurve = this._curve;
		this._startTime = time + fadeInTime;
		this._startTime = Math.max(this._startTime, currentTime);

		// schedule the envelope
		this._scheduleStartGain();
		return this;
	}

	/**
	 * Stop the source node at the given time.
	 * @param time When to stop the source
	 */
	stop(time?: Time): this {
		this.log("stop", time);
		this._stopGain(this.toSeconds(time));
		return this;
	}

	/**
	 * Stop the source at the given time
	 * @param  time When to stop the source
	 */
	protected _stopGain(time: Seconds): this {
		assert(this._startTime !== -1, "'start' must be called before 'stop'");
		const computedTime = this.toSeconds(time);
		const now = this.now();
		if (this._hasEnded) {
			if (!this.disposed && this._stopTime === -1) {
				this._stopTime = Math.max(computedTime, now);
			}
			return this;
		}
		const currentTime = this.context.currentTime;
		const fadeOutTime = Math.max(this.toSeconds(this._fadeOut), 0);
		const hasStarted =
			currentTime >= this._gainStartTime &&
			currentTime > this._startContextTime;

		// If a previously scheduled fadeOut has already started, hold the current
		// attenuated gain instead of cancelling into the past (which would snap/click).
		if (
			this._stopStartTime !== -1 &&
			hasStarted &&
			currentTime > this._stopStartTime
		) {
			if (
				fadeOutTime > 0 &&
				computedTime < currentTime &&
				this._stopTime <= currentTime + fadeOutTime
			) {
				return this;
			}
			this._hasAttenuated = true;
			this._recoveryEndTime = -1;
			const effectiveStopTime =
				fadeOutTime > 0
					? Math.max(computedTime, currentTime)
					: computedTime;
			if (effectiveStopTime > currentTime) {
				this._gainNode.gain.cancelAndHoldAtTime(currentTime);
			}
			this._clearStopState();
			return this._scheduleStopEnvelope(
				effectiveStopTime,
				fadeOutTime,
				now
			);
		}

		if (this._stopStartTime !== -1) {
			this._cancelStopEnvelope(false);
		}

		const effectiveStopTime =
			fadeOutTime > 0 && hasStarted
				? Math.max(computedTime, currentTime)
				: computedTime;

		return this._scheduleStopEnvelope(effectiveStopTime, fadeOutTime, now);
	}

	/**
	 * Invoke the onended callback
	 */
	protected _onended(): void {
		if (this._hasEnded || this.disposed) {
			return;
		}
		this._hasEnded = true;
		const onended = this.onended;
		// overwrite onended to make sure it only is called once
		this.onended = noOp;
		try {
			if (onended !== noOp && typeof onended === "function") {
				onended(this);
			}
		} finally {
			// dispose when it's ended to free up for garbage collection only in the online context
			if (!this.context.isOffline && !this.disposed) {
				this._scheduleDispose();
			}
		}
	}

	/**
	 * Schedule asynchronous disposal after ending in an online context
	 */
	private _scheduleDispose(): void {
		if (
			this.disposed ||
			this._disposeIdleId !== null ||
			this._disposeTimeoutId !== null
		) {
			return;
		}
		const disposeCallback = () => {
			this._disposeIdleId = null;
			this._disposeTimeoutId = null;
			if (!this.disposed) {
				this.dispose();
			}
		};
		if (typeof requestIdleCallback === "function") {
			this._disposeIdleId = requestIdleCallback(disposeCallback);
		} else {
			this._disposeTimeoutId = setTimeout(disposeCallback, 10);
		}
	}

	/**
	 * Cancel any pending asynchronous disposal callback
	 */
	private _clearDisposeCallback(): void {
		if (this._disposeIdleId !== null) {
			const idleId = this._disposeIdleId;
			this._disposeIdleId = null;
			if (typeof cancelIdleCallback === "function") {
				cancelIdleCallback(idleId);
			}
		}
		if (this._disposeTimeoutId !== null) {
			const timeoutId = this._disposeTimeoutId;
			this._disposeTimeoutId = null;
			clearTimeout(timeoutId);
		}
	}

	/**
	 * Get the playback state at the given time
	 */
	getStateAtTime = (time: Time): BasicPlaybackState => {
		const computedTime = this.toSeconds(time);
		if (
			this._startTime !== -1 &&
			computedTime >= this._startTime &&
			(this._stopTime === -1 || computedTime <= this._stopTime)
		) {
			return "started";
		} else {
			return "stopped";
		}
	};

	/**
	 * Get the playback state at the current time
	 */
	get state(): BasicPlaybackState {
		return this.getStateAtTime(this.now());
	}

	/**
	 * Cancel a scheduled stop event
	 */
	cancelStop(): this {
		this.log("cancelStop");
		assert(this._startTime !== -1, "Source is not started");
		if (this._hasEnded) {
			return this;
		}
		this._cancelStopEnvelope(true);
		return this;
	}

	dispose(): this {
		super.dispose();
		this._hasEnded = true;
		this._clearDisposeCallback();
		this._clearStopState(false);
		this._hasAttenuated = false;
		this._recoveryEndTime = -1;
		this._gainNode.dispose();
		this.onended = noOp;
		return this;
	}
}
