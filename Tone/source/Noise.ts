import { ToneAudioBuffer } from "../core/context/ToneAudioBuffer.js";
import { Positive, Seconds, Time } from "../core/type/Units.js";
import { assert } from "../core/util/Debug.js";
import { optionsFromArguments } from "../core/util/Defaults.js";
import { noOp } from "../core/util/Interface.js";
import { GTE } from "../core/util/Math.js";
import { Source, SourceOptions } from "../source/Source.js";
import { ToneBufferSource } from "./buffer/ToneBufferSource.js";

export type NoiseType = "white" | "brown" | "pink";

export interface NoiseOptions extends SourceOptions {
	type: NoiseType;
	playbackRate: Positive;
	fadeIn: Time;
	fadeOut: Time;
}

/**
 * Noise is a noise generator. It uses looped noise buffers to save on performance.
 * Noise supports the noise types: "pink", "white", and "brown". Read more about
 * colors of noise on [Wikipedia](https://en.wikipedia.org/wiki/Colors_of_noise).
 *
 * @example
 * // initialize the noise and start
 * const noise = new Tone.Noise("pink").start();
 * // make an autofilter to shape the noise
 * const autoFilter = new Tone.AutoFilter({
 * 	frequency: "8n",
 * 	baseFrequency: 200,
 * 	octaves: 8
 * }).toDestination().start();
 * // connect the noise
 * noise.connect(autoFilter);
 * // start the autofilter LFO
 * autoFilter.start();
 * @category Source
 */
export class Noise extends Source<NoiseOptions> {
	readonly name: string = "Noise";

	/**
	 * Private reference to the source
	 */
	private _source: ToneBufferSource | null = null;

	/**
	 * All currently active buffer sources (including ones awaiting a scheduled stop).
	 */
	private _activeSources: Set<ToneBufferSource> = new Set();

	/**
	 * Scheduled start, fade-in end, stop, and lifecycle metadata for active buffer sources.
	 */
	private _sourceTimes: WeakMap<
		ToneBufferSource,
		{
			start: Seconds;
			fadeInEnd: Seconds;
			stop?: Seconds;
			superseded?: boolean;
			emitsOnstop: boolean;
		}
	> = new WeakMap();

	/**
	 * private reference to the type
	 */
	private _type!: NoiseType;

	/**
	 * The playback rate of the noise. Affects
	 * the "frequency" of the noise.
	 */
	private _playbackRate: Positive;

	/**
	 * The fadeIn time of the amplitude envelope.
	 */
	protected _fadeIn: Time;

	/**
	 * The fadeOut time of the amplitude envelope.
	 */
	protected _fadeOut: Time;

	/**
	 * @param type the noise type (white|pink|brown)
	 */
	constructor(type?: NoiseType);
	constructor(options?: Partial<NoiseOptions>);
	constructor() {
		const options = optionsFromArguments(Noise.getDefaults(), arguments, [
			"type",
		]);
		super(options);

		this._playbackRate = options.playbackRate;
		this.type = options.type;
		this._fadeIn = options.fadeIn;
		this._fadeOut = options.fadeOut;
	}

	static getDefaults(): NoiseOptions {
		return Object.assign(Source.getDefaults(), {
			fadeIn: 0,
			fadeOut: 0,
			playbackRate: 1,
			type: "white" as NoiseType,
		});
	}

	/**
	 * The type of the noise. Can be "white", "brown", or "pink".
	 * @example
	 * const noise = new Tone.Noise().toDestination().start();
	 * noise.type = "brown";
	 */
	get type(): NoiseType {
		return this._type;
	}
	set type(type: NoiseType) {
		assert(type in _noiseBuffers, "Noise: invalid type: " + type);
		if (this._type !== type) {
			this._type = type;
			// if it's playing, stop and restart it
			if (this.state === "started") {
				const now = this.now();
				const nextStop = !this._synced
					? this._state.getNextState("stopped", now)
					: undefined;
				const pendingStopTime =
					nextStop && nextStop.time > now ? nextStop.time : undefined;
				const currentSourceTimes = this._source
					? this._sourceTimes.get(this._source)
					: undefined;
				const futureSource =
					pendingStopTime !== undefined &&
					currentSourceTimes &&
					GTE(currentSourceTimes.start, pendingStopTime)
						? this._source
						: null;
				const currentTime = this.context.currentTime;
				Array.from(this._activeSources).forEach((source) => {
					const times = this._sourceTimes.get(source);
					const isLaterSegment =
						pendingStopTime !== undefined &&
						times !== undefined &&
						GTE(times.start, pendingStopTime);
					const scheduledStop = times?.stop;
					if (
						!source.disposed &&
						!isLaterSegment &&
						(scheduledStop === undefined || scheduledStop > now)
					) {
						if (
							times &&
							times.start >= now &&
							times.start > currentTime
						) {
							this._disposeSource(source);
						} else {
							this._supersedeSource(source);
							if (times) {
								times.stop = now;
							}
							source.stop(now);
						}
					}
				});
				const replacement = this._startSource(now);
				if (pendingStopTime !== undefined) {
					const times = this._sourceTimes.get(replacement);
					if (times) {
						times.stop = pendingStopTime;
					}
					replacement.stop(pendingStopTime);
				}
				if (futureSource) {
					this._source = futureSource;
				}
			}
		}
	}

	/**
	 * The playback rate of the noise. Affects
	 * the "frequency" of the noise.
	 */
	get playbackRate(): Positive {
		return this._playbackRate;
	}
	set playbackRate(rate: Positive) {
		this._playbackRate = rate;
		for (const source of this._activeSources) {
			if (!source.disposed) {
				source.playbackRate.value = rate;
			}
		}
	}

	/**
	 * internal start method
	 */
	protected _start(time?: Time): void {
		this._startSource(this.toSeconds(time));
	}

	/**
	 * Attach an onended handler that removes the source from tracking and optionally emits onstop.
	 */
	private _attachOnEnded(
		source: ToneBufferSource,
		emitOnstop: boolean
	): void {
		const times = this._sourceTimes.get(source);
		if (times) {
			times.emitsOnstop = emitOnstop;
		}
		source.onended = () => {
			this._activeSources.delete(source);
			if (this._source === source) {
				this._source = null;
			}
			if (emitOnstop && !this.disposed) {
				this.onstop(this);
			}
		};
	}

	/**
	 * Mark a tracked source as superseded and suppress its onstop callback while preserving cleanup.
	 */
	private _supersedeSource(source: ToneBufferSource): void {
		const times = this._sourceTimes.get(source);
		if (times) {
			times.superseded = true;
		}
		this._attachOnEnded(source, false);
	}

	/**
	 * Create, track, and start a new looped noise buffer source.
	 */
	private _startSource(computedTime: Seconds): ToneBufferSource {
		const buffer = _noiseBuffers[this._type];
		const source = new ToneBufferSource({
			url: buffer,
			context: this.context,
			fadeIn: this._fadeIn,
			fadeOut: this._fadeOut,
			loop: true,
			playbackRate: this._playbackRate,
		}).connect(this.output);
		const fadeInEnd = Math.max(
			computedTime + this.toSeconds(this._fadeIn),
			this.context.currentTime
		);
		this._activeSources.add(source);
		this._sourceTimes.set(source, {
			emitsOnstop: true,
			fadeInEnd,
			start: computedTime,
		});
		this._attachOnEnded(source, true);
		this._source = source;
		source.start(computedTime, Math.random() * (buffer.duration - 0.001));
		return source;
	}

	/**
	 * Remove and dispose a tracked buffer source without triggering onstop.
	 */
	private _disposeSource(source: ToneBufferSource): void {
		this._activeSources.delete(source);
		if (this._source === source) {
			this._source = null;
		}
		source.onended = noOp;
		if (!source.disposed) {
			source.dispose();
		}
	}

	/**
	 * internal stop method
	 */
	protected _stop(time?: Time): void {
		const computedTime = this.toSeconds(time);
		const currentTime = this.context.currentTime;
		const now = this.now();
		const entries = Array.from(this._activeSources);
		let hasStopCarrier = entries.some((source) => {
			if (source.disposed) {
				return false;
			}
			const times = this._sourceTimes.get(source);
			return (
				times !== undefined &&
				times.emitsOnstop &&
				times.start < computedTime &&
				(times.stop === undefined || times.stop >= computedTime)
			);
		});
		let latestRemaining: ToneBufferSource | null = null;
		let latestRemainingStart = -Infinity;
		let fallbackSuperseded: ToneBufferSource | null = null;
		let fallbackSupersededStart = -Infinity;
		let fallbackSupersededOldStop: Seconds | undefined;
		let disposedStopCarrier = false;
		let disposedStopCarrierMinStart = Infinity;
		for (const source of entries) {
			if (source.disposed) {
				this._activeSources.delete(source);
				if (this._source === source) {
					this._source = null;
				}
				continue;
			}
			const times = this._sourceTimes.get(source);
			if (
				times &&
				times.start >= computedTime &&
				times.start > currentTime &&
				(times.start > computedTime ||
					hasStopCarrier ||
					times.start > now ||
					(!times.emitsOnstop &&
						times.stop !== undefined &&
						times.stop <= computedTime))
			) {
				if (times.emitsOnstop) {
					disposedStopCarrier = true;
					disposedStopCarrierMinStart = Math.min(
						disposedStopCarrierMinStart,
						times.start
					);
				}
				this._disposeSource(source);
				continue;
			}
			const oldStop = times?.stop;
			const coversComputedTime =
				oldStop === undefined || oldStop >= computedTime;
			if (oldStop === undefined || oldStop > computedTime) {
				if (times) {
					times.stop = computedTime;
				}
				source.stop(computedTime);
			}
			if (times?.emitsOnstop && coversComputedTime) {
				hasStopCarrier = true;
			}
			if (times && !times.superseded) {
				if (times.start >= latestRemainingStart) {
					latestRemaining = source;
					latestRemainingStart = times.start;
				}
			} else if (
				times &&
				times.superseded &&
				coversComputedTime &&
				times.start >= fallbackSupersededStart
			) {
				fallbackSuperseded = source;
				fallbackSupersededStart = times.start;
				fallbackSupersededOldStop = oldStop;
			}
		}
		if (
			disposedStopCarrier &&
			!hasStopCarrier &&
			fallbackSuperseded &&
			(fallbackSupersededOldStop === undefined ||
				fallbackSupersededOldStop > computedTime ||
				disposedStopCarrierMinStart <= computedTime)
		) {
			this._attachOnEnded(fallbackSuperseded, true);
		}
		if (this._source === null) {
			this._source = latestRemaining;
		}
	}

	/**
	 * The fadeIn time of the amplitude envelope.
	 */
	get fadeIn(): Time {
		return this._fadeIn;
	}
	set fadeIn(time) {
		this._fadeIn = time;
		for (const source of this._activeSources) {
			if (!source.disposed) {
				source.fadeIn = this._fadeIn;
			}
		}
	}

	/**
	 * The fadeOut time of the amplitude envelope.
	 */
	get fadeOut(): Time {
		return this._fadeOut;
	}
	set fadeOut(time) {
		this._fadeOut = time;
		for (const source of this._activeSources) {
			if (!source.disposed) {
				source.fadeOut = this._fadeOut;
			}
		}
	}

	protected _restart(time?: Time): void {
		const computedTime = this.toSeconds(time);
		const currentTime = this.context.currentTime;
		this.log("restart", computedTime);
		let coveringSource: ToneBufferSource | null = null;
		let coveringStart = -Infinity;
		for (const source of Array.from(this._activeSources)) {
			if (source.disposed) {
				this._activeSources.delete(source);
				if (this._source === source) {
					this._source = null;
				}
				continue;
			}
			const times = this._sourceTimes.get(source);
			if (times && times.start > computedTime) {
				this._disposeSource(source);
				continue;
			}
			if (
				times &&
				times.stop !== undefined &&
				times.stop <= computedTime
			) {
				if (
					times.superseded &&
					!times.emitsOnstop &&
					times.start >= computedTime &&
					times.start > currentTime
				) {
					this._disposeSource(source);
				}
				continue;
			}
			const needsReplacement =
				times !== undefined &&
				(times.superseded ||
					(times.stop !== undefined &&
						times.stop <= times.fadeInEnd + this.sampleTime));
			if (needsReplacement) {
				if (times.start >= computedTime && times.start > currentTime) {
					this._disposeSource(source);
				} else {
					this._supersedeSource(source);
					if (times.stop === undefined || times.stop > computedTime) {
						times.stop = computedTime;
						source.stop(computedTime);
					}
				}
				continue;
			}
			source.cancelStop();
			if (times) {
				times.stop = undefined;
			}
			if (!times || times.start >= coveringStart) {
				coveringSource = source;
				coveringStart = times ? times.start : -Infinity;
			}
		}
		if (coveringSource) {
			this._source = coveringSource;
		} else {
			this._startSource(computedTime);
		}
		this._state.cancel(computedTime);
	}

	/**
	 * Clean up.
	 */
	dispose(): this {
		const activeSources = Array.from(this._activeSources);
		this._activeSources.clear();
		this._source = null;
		super.dispose();
		activeSources.forEach((source) => {
			if (!source.disposed) {
				source.dispose();
			}
		});
		return this;
	}
}

//--------------------
// THE NOISE BUFFERS
//--------------------

// Noise buffer stats
const BUFFER_LENGTH = 44100 * 5;
const NUM_CHANNELS = 2;

/**
 * The cached noise buffers
 */
interface NoiseCache {
	[key: string]: ToneAudioBuffer | null;
}

/**
 * Cache the noise buffers
 */
const _noiseCache: NoiseCache = {
	brown: null,
	pink: null,
	white: null,
};

/**
 * The noise arrays. Generated on initialization.
 * borrowed heavily from https://github.com/zacharydenton/noise.js
 * (c) 2013 Zach Denton (MIT)
 */
const _noiseBuffers = {
	get brown(): ToneAudioBuffer {
		if (!_noiseCache.brown) {
			const buffer: Float32Array[] = [];
			for (let channelNum = 0; channelNum < NUM_CHANNELS; channelNum++) {
				const channel = new Float32Array(BUFFER_LENGTH);
				buffer[channelNum] = channel;
				let lastOut = 0.0;
				for (let i = 0; i < BUFFER_LENGTH; i++) {
					const white = Math.random() * 2 - 1;
					channel[i] = (lastOut + 0.02 * white) / 1.02;
					lastOut = channel[i];
					channel[i] *= 3.5; // (roughly) compensate for gain
				}
			}
			_noiseCache.brown = new ToneAudioBuffer().fromArray(buffer);
		}
		return _noiseCache.brown;
	},

	get pink(): ToneAudioBuffer {
		if (!_noiseCache.pink) {
			const buffer: Float32Array[] = [];
			for (let channelNum = 0; channelNum < NUM_CHANNELS; channelNum++) {
				const channel = new Float32Array(BUFFER_LENGTH);
				buffer[channelNum] = channel;
				let b0, b1, b2, b3, b4, b5, b6;
				b0 = b1 = b2 = b3 = b4 = b5 = b6 = 0.0;
				for (let i = 0; i < BUFFER_LENGTH; i++) {
					const white = Math.random() * 2 - 1;
					b0 = 0.99886 * b0 + white * 0.0555179;
					b1 = 0.99332 * b1 + white * 0.0750759;
					b2 = 0.969 * b2 + white * 0.153852;
					b3 = 0.8665 * b3 + white * 0.3104856;
					b4 = 0.55 * b4 + white * 0.5329522;
					b5 = -0.7616 * b5 - white * 0.016898;
					channel[i] =
						b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
					channel[i] *= 0.11; // (roughly) compensate for gain
					b6 = white * 0.115926;
				}
			}
			_noiseCache.pink = new ToneAudioBuffer().fromArray(buffer);
		}
		return _noiseCache.pink;
	},

	get white(): ToneAudioBuffer {
		if (!_noiseCache.white) {
			const buffer: Float32Array[] = [];
			for (let channelNum = 0; channelNum < NUM_CHANNELS; channelNum++) {
				const channel = new Float32Array(BUFFER_LENGTH);
				buffer[channelNum] = channel;
				for (let i = 0; i < BUFFER_LENGTH; i++) {
					channel[i] = Math.random() * 2 - 1;
				}
			}
			_noiseCache.white = new ToneAudioBuffer().fromArray(buffer);
		}
		return _noiseCache.white;
	},
};
