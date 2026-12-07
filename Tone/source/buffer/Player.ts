import { TickParam } from "../../core/clock/TickParam.js";
import { ToneAudioBuffer } from "../../core/context/ToneAudioBuffer.js";
import { Positive, Seconds, Time } from "../../core/type/Units.js";
import { assert, assertRange } from "../../core/util/Debug.js";
import { timeRange } from "../../core/util/Decorator.js";
import { defaultArg, optionsFromArguments } from "../../core/util/Defaults.js";
import { noOp } from "../../core/util/Interface.js";
import { EQ } from "../../core/util/Math.js";
import { StateTimelineEvent } from "../../core/util/StateTimeline.js";
import { Timeline } from "../../core/util/Timeline.js";
import { isUndef } from "../../core/util/TypeCheck.js";
import { ToneConstantSource } from "../../signal/ToneConstantSource.js";
import { OneShotSource } from "../OneShotSource.js";
import { Source, SourceOptions } from "../Source.js";
import { ToneBufferSource } from "./ToneBufferSource.js";

export interface PlayerOptions extends SourceOptions {
	onload: () => void;
	onerror: (error: Error) => void;
	playbackRate: Positive;
	loop: boolean;
	autostart: boolean;
	loopStart: Time;
	loopEnd: Time;
	reverse: boolean;
	fadeIn: Time;
	fadeOut: Time;
	url?: ToneAudioBuffer | string | AudioBuffer;
}

/**
 * Player is an audio file player with start, loop, and stop functions.
 * @example
 * const player = new Tone.Player("https://tonejs.github.io/audio/berklee/gong_1.mp3").toDestination();
 * // play as soon as the buffer is loaded
 * player.autostart = true;
 * @category Source
 */
export class Player extends Source<PlayerOptions> {
	readonly name: string = "Player";

	/**
	 * If the file should play as soon
	 * as the buffer is loaded.
	 */
	autostart: boolean;

	/**
	 * The buffer
	 */
	private _buffer: ToneAudioBuffer;

	/**
	 * if the buffer should loop once its over
	 */
	private _loop: boolean;

	/**
	 * if 'loop' is true, the loop will start at this position
	 */
	private _loopStart: Time;

	/**
	 * if 'loop' is true, the loop will end at this position
	 */
	private _loopEnd: Time;

	/**
	 * the playback rate
	 */
	private _playbackRate: Positive;

	/**
	 * All of the active buffer source nodes
	 */
	private _activeSources: Set<ToneBufferSource> = new Set();

	/**
	 * Used as the source of the TickParam, but not started or used for anything else.
	 */
	private _constantSource = new ToneConstantSource({
		context: this.context,
		units: "hertz",
		offset: 0,
	});

	/**
	 * Used to track the progress of the player.
	 */
	private _progressTracker = new TickParam({
		context: this.context,
		units: "hertz",
		value: 0,
		param: this._constantSource.offset,
	});

	/**
	 * Combined with the _progressTracker param to track the progress of the player in seconds.
	 */
	private _progressOffset = new Timeline<{
		time: Seconds;
		offset: Seconds;
	}>(100);

	/**
	 * Metadata for implicitly scheduled stop events so playbackRate changes preserve
	 * explicit start durations and fadeOut envelopes on the owning source.
	 */
	private _implicitEnds = new WeakMap<
		StateTimelineEvent,
		{
			startTime: Seconds;
			startOffset: Seconds;
			endOffset: Seconds;
			fadeOut: Seconds;
			source: ToneBufferSource;
		}
	>();

	/**
	 * Tracks physical buffer end-of-file and unclamped fadeOut for active non-looping
	 * sources so stop(), restart(), and playbackRate changes never extend fadeOut past
	 * the end of the underlying buffer.
	 */
	private _sourceBounds = new WeakMap<
		ToneBufferSource,
		{
			anchorTime: Seconds;
			anchorOffset: Seconds;
			rate: Positive;
			bufferEndTime: Seconds;
			fadeOut: Seconds;
		}
	>();

	/**
	 * The fadeIn time of the amplitude envelope.
	 */
	@timeRange(0)
	fadeIn: Time;

	/**
	 * The fadeOut time of the amplitude envelope.
	 */
	@timeRange(0)
	fadeOut: Time;

	/**
	 * @param url Either the AudioBuffer or the url from which to load the AudioBuffer
	 * @param onload The function to invoke when the buffer is loaded.
	 */
	constructor(
		url?: string | AudioBuffer | ToneAudioBuffer,
		onload?: () => void
	);
	constructor(options?: Partial<PlayerOptions>);
	constructor() {
		const options = optionsFromArguments(Player.getDefaults(), arguments, [
			"url",
			"onload",
		]);
		super(options);

		this._buffer = new ToneAudioBuffer({
			onload: this._onload.bind(this, options.onload),
			onerror: options.onerror,
			reverse: options.reverse,
			url: options.url,
		});
		this.autostart = options.autostart;
		this._loop = options.loop;
		this._loopStart = options.loopStart;
		this._loopEnd = options.loopEnd;
		this._playbackRate = options.playbackRate;
		this.fadeIn = options.fadeIn;
		this.fadeOut = options.fadeOut;
	}

	static getDefaults(): PlayerOptions {
		return Object.assign(Source.getDefaults(), {
			autostart: false,
			fadeIn: 0,
			fadeOut: 0,
			loop: false,
			loopEnd: 0,
			loopStart: 0,
			onload: noOp,
			onerror: noOp,
			playbackRate: 1,
			reverse: false,
		});
	}

	/**
	 * Load the audio file as an audio buffer.
	 * Decodes the audio asynchronously and invokes
	 * the callback once the audio buffer loads.
	 * Note: this does not need to be called if a url
	 * was passed in to the constructor. Only use this
	 * if you want to manually load a new url.
	 * @param url The url of the buffer to load. Filetype support depends on the browser.
	 */
	async load(url: string): Promise<this> {
		if (this.disposed) {
			return this;
		}
		await this._buffer.load(url);
		if (this.disposed) {
			return this;
		}
		this._onload();
		return this;
	}

	/**
	 * Internal method to get the unwrapped buffer progress at a specific time.
	 * @param time The time to evaluate the progress at.
	 */
	private _getRawProgressAtTime(time: Seconds): Seconds {
		const state = this._state.getValueAtTime(time);
		if (state === "stopped") {
			return 0;
		}
		const startEvent = this._state.getLastState("started", time);
		if (!startEvent || startEvent.time > time) {
			return 0;
		}
		let entry = this._progressOffset.get(time);
		while (entry && entry.time > time) {
			entry = this._progressOffset.previousEvent(entry);
		}
		if (!entry || entry.time < startEvent.time) {
			return 0;
		}
		return (
			entry.offset +
			(this._progressTracker.getTicksAtTime(time) -
				this._progressTracker.getTicksAtTime(entry.time))
		);
	}

	/**
	 * Internal method to get the progress at a specific time.
	 * @param time The time to evaluate the progress at.
	 */
	private _getProgressAtTime(time: Seconds): Seconds {
		const progress = this._getRawProgressAtTime(time);
		if (this._loop) {
			const loopEnd =
				this.toSeconds(this._loopEnd) || this._buffer.duration;
			const loopStart = this.toSeconds(this._loopStart);
			const duration = loopEnd - loopStart;
			if (duration > 0 && progress >= loopEnd) {
				return ((progress - loopStart) % duration) + loopStart;
			}
		}

		return progress;
	}

	/**
	 * Displays the elapsed seconds since the player was started, taking into account playbackRate changes.
	 * @example
	 * const player = new Tone.Player("https://tonejs.github.io/audio/berklee/gong_1.mp3", () => {
	 * 	player.start();
	 * 	setInterval(() => {
	 * 		console.log(player.progress);
	 * 	}, 100);
	 * }).toDestination();
	 */
	get progress(): Seconds {
		const now = this.now();
		return this._getProgressAtTime(now);
	}

	/**
	 * Internal callback when the buffer is loaded.
	 */
	private _onload(callback: () => void = noOp): void {
		if (this.disposed) {
			return;
		}
		callback();
		if (this.autostart && !this.disposed) {
			this.start();
		}
	}

	/**
	 * Internal callback when the buffer is done playing.
	 */
	private _onSourceEnd(source: OneShotSource<any>): void {
		// invoke the onstop function
		this.onstop(this);

		// delete the source from the active sources
		this._activeSources.delete(source as ToneBufferSource);
		this._sourceBounds.delete(source as ToneBufferSource);
		if (
			this._activeSources.size === 0 &&
			!this._synced &&
			this._state.getValueAtTime(this.now()) === "started"
		) {
			// remove the 'implicitEnd' event and replace with an explicit end
			this._state.cancel(this.now());
			this._state.setStateAtTime("stopped", this.now());
		}
	}

	/**
	 * Play the buffer at the given startTime. Optionally add an offset
	 * and/or duration which will play the buffer from a position
	 * within the buffer for the given duration.
	 *
	 * @param  time When the player should start.
	 * @param  offset The offset from the beginning of the sample to start at.
	 * @param  duration How long the sample should play. If no duration is given, it will default to the full length of the sample (minus any offset)
	 */
	start(time?: Time, offset?: Time, duration?: Time): this {
		super.start(time, offset, duration);
		return this;
	}

	/**
	 * Factor in the playback rate to compute the buffer offset when the player
	 * is synced to the Transport.
	 */
	protected _getSyncedStartOffset(
		explicitOffset: number,
		transportElapsed: number
	): number {
		return explicitOffset + transportElapsed * this._playbackRate;
	}

	/**
	 * Factor in the playback rate to compute the remaining buffer duration when
	 * the player is synced to the Transport.
	 */
	protected _getSyncedStartDuration(
		explicitDuration: Seconds,
		transportElapsed: Seconds
	): Seconds {
		return explicitDuration - transportElapsed * this._playbackRate;
	}

	/**
	 * Remove a pending "started" transition written by Source.start() if _start() throws.
	 */
	private _rollbackFailedStartState(startTime: Seconds): void {
		if (!this._synced) {
			const startEvent = this._state.get(startTime);
			if (
				startEvent &&
				startEvent.state === "started" &&
				EQ(startEvent.time, startTime)
			) {
				this._state.remove(startEvent);
			}
		}
	}

	/**
	 * Clamp or proportionally scale fadeIn and fadeOut so their sum never exceeds
	 * a bounded playback duration, returning the effective fades and stop delay.
	 */
	private _clampFades(
		fadeIn: Seconds,
		fadeOut: Seconds,
		duration: Seconds
	): { fadeIn: Seconds; fadeOut: Seconds; stopDelay: Seconds } {
		const clampedDuration = Math.max(duration, 0);
		const totalFade = fadeIn + fadeOut;
		if (totalFade <= clampedDuration) {
			return {
				fadeIn,
				fadeOut,
				stopDelay: clampedDuration - fadeOut,
			};
		}
		if (clampedDuration === 0) {
			return { fadeIn: 0, fadeOut: 0, stopDelay: 0 };
		}
		if (fadeIn === 0) {
			return { fadeIn: 0, fadeOut: clampedDuration, stopDelay: 0 };
		}
		if (fadeOut === 0) {
			return {
				fadeIn: clampedDuration,
				fadeOut: 0,
				stopDelay: clampedDuration,
			};
		}
		const scale = clampedDuration / totalFade;
		const effectiveFadeIn = fadeIn * scale;
		const effectiveFadeOut = Math.max(clampedDuration - effectiveFadeIn, 0);
		return {
			fadeIn: effectiveFadeIn,
			fadeOut: effectiveFadeOut,
			stopDelay: effectiveFadeIn,
		};
	}

	/**
	 * Stop a single active source at `time`, clamping its fadeOut to the remaining
	 * physical buffer duration for non-looping sources to avoid end-of-buffer clicks.
	 */
	private _stopSource(source: ToneBufferSource, time: Seconds): void {
		const bounds = this._sourceBounds.get(source);
		if (bounds && !source.loop) {
			const remainingTime = bounds.bufferEndTime - time;
			if (remainingTime <= 0) {
				// Source is already bounded to finish at or before buffer end;
				// calling stop() past buffer end would cancel its scheduled fadeOut.
				return;
			}
			source.fadeOut = Math.min(bounds.fadeOut, remainingTime);
		}
		source.stop(time);
	}

	/**
	 * Recompute a non-looping source's physical buffer end time after a playbackRate change.
	 */
	private _updateSourceBoundsForRate(
		source: ToneBufferSource,
		rate: Positive,
		now: Seconds
	): void {
		const bounds = this._sourceBounds.get(source);
		if (bounds && !source.loop) {
			if (now > bounds.anchorTime) {
				bounds.anchorOffset += (now - bounds.anchorTime) * bounds.rate;
				bounds.anchorTime = now;
			}
			bounds.rate = rate;
			const remainingBuffer = Math.max(
				source.buffer.duration - bounds.anchorOffset,
				0
			);
			bounds.bufferEndTime = bounds.anchorTime + remainingBuffer / rate;
		}
	}

	/**
	 * Internal start method
	 */
	protected _start(startTime?: Time, offset?: Time, duration?: Time): void {
		const computedStartTime = this.toSeconds(startTime);
		let source: ToneBufferSource | undefined;
		try {
			assert(
				this._buffer.loaded,
				"buffer is either not set or not loaded"
			);

			// if it's a loop the default offset is the loopStart point
			if (this._loop) {
				offset = defaultArg(offset, this._loopStart);
			} else {
				// otherwise the default offset is 0
				offset = defaultArg(offset, 0);
			}

			// compute the values in seconds
			const computedOffset = this.toSeconds(offset);

			// compute the duration which is either the passed in duration of the buffer.duration - offset
			const origDuration = duration;
			const clampedOffset = Math.max(computedOffset, 0);
			const remainingBuffer = Math.max(
				this._buffer.duration - clampedOffset,
				0
			);
			duration = defaultArg(
				duration,
				Math.max(this._buffer.duration - computedOffset, 0)
			);
			const bufferDuration = this.toSeconds(duration);

			// scale it by the playback rate
			const computedDuration = bufferDuration / this._playbackRate;
			const stopTime = computedStartTime + computedDuration;
			if (!this._loop && !this._synced) {
				assertRange(stopTime, 0);
			}

			const baseFadeIn = this.toSeconds(this.fadeIn);
			const baseFadeOut = this.toSeconds(this.fadeOut);
			const isUnboundedLoop = this._loop && isUndef(origDuration);
			const audibleDuration = this._loop
				? computedDuration
				: Math.min(
						computedDuration,
						remainingBuffer / this._playbackRate
					);
			const clampedFades = isUnboundedLoop
				? { fadeIn: baseFadeIn, fadeOut: baseFadeOut, stopDelay: 0 }
				: this._clampFades(baseFadeIn, baseFadeOut, audibleDuration);

			// make the source
			source = new ToneBufferSource({
				url: this._buffer,
				context: this.context,
				fadeIn: isUnboundedLoop ? this.fadeIn : clampedFades.fadeIn,
				fadeOut: isUnboundedLoop ? this.fadeOut : clampedFades.fadeOut,
				loop: this._loop,
				loopEnd: this._loopEnd,
				loopStart: this._loopStart,
				onended: this._onSourceEnd.bind(this),
				playbackRate: this._playbackRate,
			}).connect(this.output);

			// start it before mutating player state/activeSources so a failed start
			// leaves no leaked source or stale state behind
			if (isUnboundedLoop) {
				source.start(computedStartTime, computedOffset);
			} else {
				// subtract the effective fade out time
				source.start(
					computedStartTime,
					computedOffset,
					clampedFades.stopDelay
				);
			}

			// schedule the "stopped" state
			if (!this._loop && !this._synced) {
				// cancel the previous stop
				this._state.cancel(stopTime);
				// if it's not looping, set the state change at the end of the sample
				this._state.setStateAtTime("stopped", stopTime, {
					implicitEnd: true,
				});
				const stopEvent = this._state.get(stopTime);
				if (stopEvent) {
					this._implicitEnds.set(stopEvent, {
						endOffset: Math.min(
							computedOffset + bufferDuration,
							this._buffer.duration
						),
						fadeOut: baseFadeOut,
						source,
						startOffset: computedOffset,
						startTime: computedStartTime,
					});
				}
			}

			// track physical buffer end for non-looping sources
			if (!this._loop) {
				this._sourceBounds.set(source, {
					anchorOffset: clampedOffset,
					anchorTime: computedStartTime,
					bufferEndTime:
						computedStartTime +
						remainingBuffer / this._playbackRate,
					fadeOut: baseFadeOut,
					rate: this._playbackRate,
				});
			}

			// add it to the array of active sources
			this._activeSources.add(source);

			// used to track the progress of the player
			this._progressOffset.cancel(computedStartTime);
			this._progressOffset.add({
				time: computedStartTime,
				offset: computedOffset,
			});
			this._progressTracker.setValueAtTime(
				this._playbackRate,
				computedStartTime
			);
		} catch (error) {
			if (source) {
				this._activeSources.delete(source);
				this._sourceBounds.delete(source);
				source.dispose();
			}
			this._rollbackFailedStartState(computedStartTime);
			throw error;
		}
	}

	/**
	 * Stop playback.
	 */
	protected _stop(time?: Time): void {
		const computedTime = this.toSeconds(time);
		this._activeSources.forEach((source) =>
			this._stopSource(source, computedTime)
		);
		this._progressOffset.cancel(computedTime);
		this._progressTracker.setValueAtTime(0, computedTime);
	}

	/**
	 * Stop and then restart the player from the beginning (or offset)
	 * @param  time When the player should start.
	 * @param  offset The offset from the beginning of the sample to start at.
	 * @param  duration How long the sample should play. If no duration is given,
	 * 					it will default to the full length of the sample (minus any offset)
	 */
	restart(time?: Seconds, offset?: Time, duration?: Time): this {
		super.restart(time, offset, duration);
		return this;
	}

	protected _restart(time?: Seconds, offset?: Time, duration?: Time): void {
		const lastSource = [...this._activeSources].pop();
		if (lastSource) {
			// explicitly stop only the most recently created source, to avoid edge case when > 1 source exists and _stop() erroneously sets all stop times past original end offset
			this._stopSource(lastSource, this.toSeconds(time));
		}
		this._start(time, offset, duration);
	}

	/**
	 * Seek to a specific time in the player's buffer. If the
	 * source is no longer playing at that time, it will stop.
	 * @param offset The time to seek to.
	 * @param when The time for the seek event to occur.
	 * @example
	 * const player = new Tone.Player("https://tonejs.github.io/audio/berklee/gurgling_theremin_1.mp3", () => {
	 * 	player.start();
	 * 	// seek to the offset in 1 second from now
	 * 	player.seek(0.4, "+1");
	 * }).toDestination();
	 */
	seek(offset: Time, when?: Time): this {
		const computedTime = this.toSeconds(when);
		if (this._state.getValueAtTime(computedTime) === "started") {
			const computedOffset = this.toSeconds(offset);
			// if it's currently playing, stop it
			this._stop(computedTime);
			// remove the stop event
			this._state.cancel(computedTime);
			// restart it at the given time
			this._start(computedTime, computedOffset);
		}
		return this;
	}

	/**
	 * Set the loop start and end. Will only loop if loop is set to true.
	 * @param loopStart The loop start time
	 * @param loopEnd The loop end time
	 * @example
	 * const player = new Tone.Player("https://tonejs.github.io/audio/berklee/malevoices_aa2_F3.mp3").toDestination();
	 * // loop between the given points
	 * player.setLoopPoints(0.2, 0.3);
	 * player.loop = true;
	 * player.autostart = true;
	 */
	setLoopPoints(loopStart: Time, loopEnd: Time): this {
		this.loopStart = loopStart;
		this.loopEnd = loopEnd;
		return this;
	}

	/**
	 * If loop is true, the loop will start at this position.
	 */
	get loopStart(): Time {
		return this._loopStart;
	}
	set loopStart(loopStart) {
		this._loopStart = loopStart;
		if (this.buffer.loaded) {
			assertRange(this.toSeconds(loopStart), 0, this.buffer.duration);
		}
		// get the current source
		this._activeSources.forEach((source) => {
			source.loopStart = loopStart;
		});
	}

	/**
	 * If loop is true, the loop will end at this position.
	 */
	get loopEnd(): Time {
		return this._loopEnd;
	}
	set loopEnd(loopEnd) {
		this._loopEnd = loopEnd;
		if (this.buffer.loaded) {
			assertRange(this.toSeconds(loopEnd), 0, this.buffer.duration);
		}
		// get the current source
		this._activeSources.forEach((source) => {
			source.loopEnd = loopEnd;
		});
	}

	/**
	 * The audio buffer belonging to the player.
	 */
	get buffer(): ToneAudioBuffer {
		return this._buffer;
	}
	set buffer(buffer) {
		this._buffer.set(buffer);
	}

	/**
	 * If the buffer should loop once its over.
	 * @example
	 * const player = new Tone.Player("https://tonejs.github.io/audio/drum-samples/breakbeat.mp3").toDestination();
	 * player.loop = true;
	 * player.autostart = true;
	 */
	get loop(): boolean {
		return this._loop;
	}
	set loop(loop) {
		// if no change, do nothing
		if (this._loop === loop) {
			return;
		}
		this._loop = loop;
		// set the loop of all of the sources
		this._activeSources.forEach((source) => {
			if (loop) {
				const bounds = this._sourceBounds.get(source);
				if (bounds) {
					source.fadeOut = bounds.fadeOut;
					this._sourceBounds.delete(source);
				}
			}
			source.loop = loop;
		});
		if (loop) {
			// remove the next stopEvent
			const stopEvent = this._state.getNextState("stopped", this.now());
			if (stopEvent) {
				this._state.cancel(stopEvent.time);
			}
		}
	}

	/**
	 * Normal speed is 1. The pitch will change with the playback rate.
	 * @example
	 * const player = new Tone.Player("https://tonejs.github.io/audio/berklee/femalevoices_aa2_A5.mp3").toDestination();
	 * // play at 1/4 speed
	 * player.playbackRate = 0.25;
	 * // play as soon as the buffer is loaded
	 * player.autostart = true;
	 */
	get playbackRate(): Positive {
		return this._playbackRate;
	}
	set playbackRate(rate) {
		this._playbackRate = rate;
		const now = this.now();

		if (this._synced) {
			this._progressTracker.setValueAtTime(rate, now);
			this._activeSources.forEach((source) => {
				this._updateSourceBoundsForRate(source, rate, now);
				source.playbackRate.setValueAtTime(rate, now);
			});
			return;
		}

		// Determine exact playback state at `now` (rewinding past any EPSILON lookahead)
		let eventAtNow = this._state.get(now);
		while (eventAtNow && eventAtNow.time > now) {
			eventAtNow = this._state.previousEvent(eventAtNow);
		}
		const isStartedNow = eventAtNow?.state === "started";
		const progressAtNow = isStartedNow
			? this._getRawProgressAtTime(now)
			: 0;

		// Collect all strictly-future state transitions
		const futureEvents: Array<
			StateTimelineEvent & {
				duration?: Seconds;
				offset?: Seconds;
				implicitEnd?: boolean;
			}
		> = [];
		this._state.forEachFrom(now, (event) => {
			if (event.time > now) {
				futureEvents.push(event);
			}
		});

		const firstImplicitIndex = futureEvents.findIndex(
			(event) => event.state === "stopped" && Boolean(event.implicitEnd)
		);

		let rebuiltFuture = futureEvents;
		if (firstImplicitIndex !== -1) {
			// Remove the tail from the first implicit stop onward and re-add in order
			for (
				let i = futureEvents.length - 1;
				i >= firstImplicitIndex;
				i--
			) {
				this._state.remove(futureEvents[i]);
			}

			rebuiltFuture = futureEvents.slice(0, firstImplicitIndex);
			for (let i = firstImplicitIndex; i < futureEvents.length; i++) {
				const event = futureEvents[i];
				if (event.state === "stopped" && event.implicitEnd) {
					const implicitInfo = this._implicitEnds.get(event);
					let newStopTime: Seconds;
					if (implicitInfo && implicitInfo.startTime > now) {
						const remaining = Math.max(
							implicitInfo.endOffset - implicitInfo.startOffset,
							0
						);
						newStopTime = implicitInfo.startTime + remaining / rate;
					} else {
						const targetEnd =
							implicitInfo?.endOffset ?? this._buffer.duration;
						const remaining = Math.max(
							targetEnd - progressAtNow,
							0
						);
						newStopTime = now + remaining / rate;
					}

					const nextEvent = futureEvents[i + 1];
					if (nextEvent && newStopTime > nextEvent.time) {
						newStopTime = nextEvent.time;
					}

					const newStopEvent: StateTimelineEvent & {
						duration?: Seconds;
						offset?: Seconds;
						implicitEnd?: boolean;
					} = {
						implicitEnd: true,
						state: "stopped",
						time: newStopTime,
					};
					this._state.add(newStopEvent);
					rebuiltFuture.push(newStopEvent);

					if (implicitInfo) {
						this._implicitEnds.set(newStopEvent, implicitInfo);
						const source = implicitInfo.source;
						if (this._activeSources.has(source)) {
							const baseFadeOut = implicitInfo.fadeOut;
							if (implicitInfo.startTime >= now) {
								const totalDuration = Math.max(
									newStopTime - implicitInfo.startTime,
									0
								);
								const { fadeOut: clampedFadeOut, stopDelay } =
									this._clampFades(
										this.toSeconds(source.fadeIn),
										baseFadeOut,
										totalDuration
									);
								source.fadeOut = clampedFadeOut;
								source.stop(implicitInfo.startTime + stopDelay);
							} else if (newStopTime - baseFadeOut < now) {
								source.fadeOut = Math.max(newStopTime - now, 0);
								source.stop(now);
							} else {
								source.fadeOut = baseFadeOut;
								source.stop(newStopTime - baseFadeOut);
							}
						}
					}
				} else {
					this._state.add(event);
					rebuiltFuture.push(event);
				}
			}
		}

		// Update _progressTracker at `now` and across any future start/stop transitions
		this._progressTracker.cancelScheduledValues(now);
		this._progressTracker.setValueAtTime(isStartedNow ? rate : 0, now);
		for (const event of rebuiltFuture) {
			this._progressTracker.setValueAtTime(
				event.state === "started" ? rate : 0,
				event.time
			);
		}

		// set all the sources
		this._activeSources.forEach((source) => {
			this._updateSourceBoundsForRate(source, rate, now);
			source.playbackRate.setValueAtTime(rate, now);
		});
	}

	/**
	 * If the buffer should be reversed. Note that this sets the underlying {@link ToneAudioBuffer.reverse}, so
	 * if multiple players are pointing at the same ToneAudioBuffer, they will all be reversed.
	 * @example
	 * const player = new Tone.Player("https://tonejs.github.io/audio/berklee/chime_1.mp3").toDestination();
	 * player.autostart = true;
	 * player.reverse = true;
	 */
	get reverse(): boolean {
		return this._buffer.reverse;
	}
	set reverse(rev) {
		this._buffer.reverse = rev;
	}

	/**
	 * If the buffer is loaded
	 */
	get loaded(): boolean {
		return this._buffer.loaded;
	}

	dispose(): this {
		// dispose active sources before super.dispose() invokes unsync() -> _stop(0)
		this._activeSources.forEach((source) => source.dispose());
		this._activeSources.clear();
		super.dispose();
		this._buffer.dispose();
		this._constantSource.dispose();
		this._progressTracker.dispose();
		this._progressOffset.dispose();
		return this;
	}
}
