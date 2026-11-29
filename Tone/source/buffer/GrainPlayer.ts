import { Clock } from "../../core/clock/Clock.js";
import { ToneAudioBuffer } from "../../core/context/ToneAudioBuffer.js";
import { intervalToFrequencyRatio } from "../../core/type/Conversions.js";
import { Cents, Positive, Seconds, Time } from "../../core/type/Units.js";
import { assertRange } from "../../core/util/Debug.js";
import { defaultArg, optionsFromArguments } from "../../core/util/Defaults.js";
import { noOp } from "../../core/util/Interface.js";
import { GT } from "../../core/util/Math.js";
import { Timeline } from "../../core/util/Timeline.js";
import { Source, SourceOptions } from "../Source.js";
import { ToneBufferSource } from "./ToneBufferSource.js";

interface GrainPlayerOptions extends SourceOptions {
	onload: () => void;
	onerror: (error: Error) => void;
	reverse: boolean;
	url?: ToneAudioBuffer | string | AudioBuffer;
	overlap: Seconds;
	grainSize: Seconds;
	playbackRate: Positive;
	detune: Cents;
	loop: boolean;
	loopStart: Time;
	loopEnd: Time;
}

/**
 * GrainPlayer implements [granular synthesis](https://en.wikipedia.org/wiki/Granular_synthesis).
 * Granular Synthesis enables you to adjust pitch and playback rate independently. The grainSize is the
 * amount of time each small chunk of audio is played for and the overlap is the
 * amount of crossfading transition time between successive grains.
 * @category Source
 */
export class GrainPlayer extends Source<GrainPlayerOptions> {
	readonly name: string = "GrainPlayer";

	/**
	 * The audio buffer belonging to the player.
	 */
	buffer: ToneAudioBuffer;

	/**
	 * Create a repeating tick to schedule the grains.
	 */
	private _clock: Clock;

	/**
	 * Internal loopStart value
	 */
	private _loopStart = 0;

	/**
	 * Internal loopStart value
	 */
	private _loopEnd = 0;

	/**
	 * All of the currently playing BufferSources
	 */
	private _activeSources: ToneBufferSource[] = [];

	/**
	 * Most recently scheduled grain source and its stop time, used to avoid
	 * double-overlapping grains when grainSize shrinks or playbackRate increases.
	 */
	private _lastGrain: {
		source: ToneBufferSource;
		stopTime: Seconds;
	} | null = null;

	/**
	 * Tracks start timestamps and initial buffer offsets independently of grainSize.
	 */
	private _positionOffset = new Timeline<{
		time: Seconds;
		offset: Seconds;
	}>();

	/**
	 * Tracks piecewise-constant playbackRate changes so buffer read position
	 * integrates playbackRate independently of grainSize changes.
	 */
	private _rateTimeline = new Timeline<{
		time: Seconds;
		rate: Positive;
	}>();

	/**
	 * Internal reference to the playback rate
	 */
	private _playbackRate: Positive;

	/**
	 * Internal grain size reference;
	 */
	private _grainSize: Seconds;

	/**
	 * Internal overlap reference;
	 */
	private _overlap: Seconds;

	/**
	 * Adjust the pitch independently of the playbackRate.
	 */
	detune: Cents;

	/**
	 * If the buffer should loop back to the loopStart when completed
	 */
	loop: boolean;

	/**
	 * @param url Either the AudioBuffer or the url from which to load the AudioBuffer
	 * @param onload The function to invoke when the buffer is loaded.
	 */
	constructor(
		url?: string | AudioBuffer | ToneAudioBuffer,
		onload?: () => void
	);
	constructor(options?: Partial<GrainPlayerOptions>);
	constructor() {
		const options = optionsFromArguments(
			GrainPlayer.getDefaults(),
			arguments,
			["url", "onload"]
		);
		super(options);

		this.buffer = new ToneAudioBuffer({
			onload: options.onload,
			onerror: options.onerror,
			reverse: options.reverse,
			url: options.url,
		});
		this._clock = new Clock({
			context: this.context,
			callback: this._tick.bind(this),
			frequency: 1 / options.grainSize,
		});
		this._playbackRate = options.playbackRate;
		this._grainSize = options.grainSize;
		this._overlap = options.overlap;
		this.detune = options.detune;
		this._rateTimeline.add({
			rate: options.playbackRate,
			time: 0,
		});

		// setup
		this.overlap = options.overlap;
		this.loop = options.loop;
		this.playbackRate = options.playbackRate;
		this.grainSize = options.grainSize;
		this.loopStart = options.loopStart;
		this.loopEnd = options.loopEnd;
		this.reverse = options.reverse;
		this._clock.on("stop", this._onstop.bind(this));
	}

	static getDefaults(): GrainPlayerOptions {
		return Object.assign(Source.getDefaults(), {
			onload: noOp,
			onerror: noOp,
			overlap: 0.1,
			grainSize: 0.2,
			playbackRate: 1,
			detune: 0,
			loop: false,
			loopStart: 0,
			loopEnd: 0,
			reverse: false,
		});
	}

	/**
	 * Internal start method
	 */
	protected _start(time?: Time, offset?: Time, duration?: Time): void {
		offset = defaultArg(offset, 0);
		offset = this.toSeconds(offset);
		time = this.toSeconds(time);

		this._positionOffset.cancel(time);
		this._positionOffset.add({
			offset,
			time,
		});
		this._clock.start(time, 0);

		if (duration) {
			this.stop(time + this.toSeconds(duration));
		}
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
		this._stop(time);
		this._start(time, offset, duration);
	}

	/**
	 * Internal stop method
	 */
	protected _stop(time?: Time): void {
		const computedTime = this.toSeconds(time);
		this._positionOffset.cancel(computedTime);
		this._clock.stop(computedTime);
	}

	/**
	 * Compute the buffer offset in seconds at the given audio time by integrating
	 * playbackRate from the active start event independently of grainSize.
	 */
	private _getOffsetAtTime(time: Seconds): Seconds {
		let startEntry = this._positionOffset.get(time);
		while (startEntry && startEntry.time > time) {
			startEntry = this._positionOffset.previousEvent(startEntry);
		}
		if (!startEntry) {
			return 0;
		}
		let offset = startEntry.offset;
		let cursor = startEntry.time;
		if (time <= cursor) {
			return offset;
		}
		let rateEvent = this._rateTimeline.get(cursor);
		while (rateEvent && rateEvent.time > cursor) {
			rateEvent = this._rateTimeline.previousEvent(rateEvent);
		}
		let currentRate = rateEvent ? rateEvent.rate : this._playbackRate;
		this._rateTimeline.forEachBetween(cursor, time + 1e-5, (event) => {
			if (event.time <= cursor || event.time >= time) {
				return;
			}
			offset += (event.time - cursor) * currentRate;
			cursor = event.time;
			currentRate = event.rate;
		});
		offset += (time - cursor) * currentRate;
		return offset;
	}

	/**
	 * Invoked when the clock is stopped
	 */
	private _onstop(time: Seconds): void {
		// stop the players
		this._activeSources.forEach((source) => {
			source.fadeOut = 0;
			source.stop(time);
		});
		this._lastGrain = null;
		this.onstop(this);
	}

	/**
	 * Invoked on each clock tick. scheduled a new grain at this time.
	 */
	private _tick(time: Seconds): void {
		// check if it should stop looping
		const offset = this._getOffsetAtTime(time);
		this.log("offset", offset);

		if (!this.loop && offset > this.buffer.duration) {
			this.stop(time);
			return;
		}

		// at the beginning of the file, the fade in should be 0
		const fadeIn = offset < this._overlap ? 0 : this._overlap;

		// create a buffer source
		const source = new ToneBufferSource({
			context: this.context,
			url: this.buffer,
			fadeIn: fadeIn,
			fadeOut: this._overlap,
			loop: this.loop,
			loopStart: this._loopStart,
			loopEnd: this._loopEnd,
			// compute the playbackRate based on the detune
			playbackRate: intervalToFrequencyRatio(this.detune / 100),
		}).connect(this.output);

		// If the previous grain was scheduled to run past this grain's start
		// (e.g., after grainSize shrank or playbackRate increased mid-grain),
		// begin its crossfade out now so overlapping gains stay bounded.
		if (
			this._lastGrain &&
			GT(this._lastGrain.stopTime, time) &&
			!this._lastGrain.source.disposed &&
			this._activeSources.includes(this._lastGrain.source)
		) {
			this._lastGrain.source.stop(time);
		}

		const stopTime = time + this._grainSize / this.playbackRate;
		source.start(time, offset);
		source.stop(stopTime);
		this._lastGrain = { source, stopTime };

		// add it to the active sources
		this._activeSources.push(source);
		// remove it when it's done
		source.onended = () => {
			const index = this._activeSources.indexOf(source);
			if (index !== -1) {
				this._activeSources.splice(index, 1);
			}
			if (this._lastGrain?.source === source) {
				this._lastGrain = null;
			}
		};
	}

	/**
	 * The playback rate of the sample
	 */
	get playbackRate(): Positive {
		return this._playbackRate;
	}
	set playbackRate(rate) {
		assertRange(rate, 0.001);
		this._playbackRate = rate;
		const now = this.now();
		this._rateTimeline.cancel(now);
		this._rateTimeline.add({
			rate,
			time: now,
		});
		this.grainSize = this._grainSize;
	}

	/**
	 * The loop start time.
	 */
	get loopStart(): Time {
		return this._loopStart;
	}
	set loopStart(time) {
		if (this.buffer.loaded) {
			assertRange(this.toSeconds(time), 0, this.buffer.duration);
		}
		this._loopStart = this.toSeconds(time);
	}

	/**
	 * The loop end time.
	 */
	get loopEnd(): Time {
		return this._loopEnd;
	}
	set loopEnd(time) {
		if (this.buffer.loaded) {
			assertRange(this.toSeconds(time), 0, this.buffer.duration);
		}
		this._loopEnd = this.toSeconds(time);
	}

	/**
	 * The direction the buffer should play in
	 */
	get reverse() {
		return this.buffer.reverse;
	}

	set reverse(rev) {
		this.buffer.reverse = rev;
	}

	/**
	 * The size of each chunk of audio that the
	 * buffer is chopped into and played back at.
	 */
	get grainSize(): Time {
		return this._grainSize;
	}
	set grainSize(size) {
		this._grainSize = this.toSeconds(size);
		this._clock.frequency.setValueAtTime(
			this._playbackRate / this._grainSize,
			this.now()
		);
	}

	/**
	 * The duration of the cross-fade between successive grains.
	 */
	get overlap(): Time {
		return this._overlap;
	}
	set overlap(time) {
		const computedTime = this.toSeconds(time);
		assertRange(computedTime, 0);
		this._overlap = computedTime;
	}

	/**
	 * If all the buffer is loaded
	 */
	get loaded(): boolean {
		return this.buffer.loaded;
	}

	dispose(): this {
		super.dispose();
		this.buffer.dispose();
		this._clock.dispose();
		this._positionOffset.dispose();
		this._rateTimeline.dispose();
		this._activeSources.forEach((source) => source.dispose());
		this._activeSources = [];
		this._lastGrain = null;
		return this;
	}
}
