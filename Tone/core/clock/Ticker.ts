import { Seconds } from "../type/Units.js";

export type TickerClockSource = "worker" | "timeout" | "offline";

/**
 * Maximum delay accepted by `setTimeout` without 32-bit signed integer overflow
 * (`2^31 - 1` ms = `2147483.647` s). Larger values wrap to 1 ms in browsers.
 */
const MAX_UPDATE_INTERVAL: Seconds = 2147483.647;

/**
 * A class which provides a reliable callback using either
 * a Web Worker, or if that isn't supported, falls back to setTimeout.
 */
export class Ticker {
	/**
	 * Either "worker" or "timeout" or "offline"
	 */
	private _type: TickerClockSource;

	/**
	 * The update interval of the worker
	 */
	private _updateInterval!: Seconds;

	/**
	 * The lowest allowable interval, preferably calculated from context sampleRate
	 */
	private _minimumUpdateInterval: Seconds;

	/**
	 * The callback to invoke at regular intervals
	 */
	private _callback: () => void;

	/**
	 * track the callback interval
	 */
	private _timeout?: ReturnType<typeof setTimeout>;

	/**
	 * private reference to the worker
	 */
	private _worker?: Worker;

	/**
	 * Object URL created for the worker blob, revoked when disposed.
	 */
	private _blobUrl?: string;

	/**
	 * Whether this ticker has been disposed.
	 */
	private _disposed = false;

	constructor(
		callback: () => void,
		type: TickerClockSource,
		updateInterval: Seconds,
		contextSampleRate?: number
	) {
		this._callback = callback;
		this._type = type;
		this._minimumUpdateInterval = Math.max(
			128 / (contextSampleRate || 44100),
			0.001
		);
		this.updateInterval = updateInterval;

		// create the clock source for the first time
		this._createClock();
	}

	/**
	 * Generate a web worker
	 */
	private _createWorker(): void {
		const blob = new Blob(
			[
				/* javascript */ `
			// the initial timeout time
			let timeoutTime = ${this._updateInterval * 1000};
			// onmessage callback
			self.onmessage = function(msg){
				const next = Number(msg.data);
				if (Number.isFinite(next) && next > 0) {
					timeoutTime = next;
				}
			};
			// the tick function which posts a message
			// and schedules a new tick
			function tick(){
				setTimeout(tick, timeoutTime);
				self.postMessage('tick');
			}
			// call tick initially
			tick();
			`,
			],
			{ type: "text/javascript" }
		);
		const blobUrl = URL.createObjectURL(blob);
		let worker: Worker;
		try {
			worker = new Worker(blobUrl);
		} catch (e) {
			URL.revokeObjectURL(blobUrl);
			throw e;
		}

		this._blobUrl = blobUrl;
		worker.onmessage = () => {
			if (this._disposed || this._worker !== worker) {
				return;
			}
			this._callback();
		};
		worker.onerror = (event) => {
			if (typeof event?.preventDefault === "function") {
				event.preventDefault();
			}
			if (this._disposed || this._worker !== worker) {
				return;
			}
			this._disposeClock();
			this._type = "timeout";
			this._createClock();
		};

		this._worker = worker;
	}

	/**
	 * Create a timeout loop
	 */
	private _createTimeout(): void {
		if (this._disposed || this._type !== "timeout") {
			return;
		}
		const timeout = setTimeout(() => {
			if (this._disposed || this._timeout !== timeout) {
				return;
			}
			this._timeout = undefined;
			try {
				this._callback();
			} finally {
				if (
					!this._disposed &&
					this._type === "timeout" &&
					!this._timeout
				) {
					this._createTimeout();
				}
			}
		}, this._updateInterval * 1000);
		this._timeout = timeout;
	}

	/**
	 * Create the clock source.
	 */
	private _createClock(): void {
		if (this._disposed) {
			return;
		}
		if (this._type === "worker") {
			try {
				this._createWorker();
				// eslint-disable-next-line unused-imports/no-unused-vars
			} catch (e) {
				// workers not supported, fallback to timeout
				this._type = "timeout";
				this._createClock();
			}
		} else if (this._type === "timeout") {
			this._createTimeout();
		}
	}

	/**
	 * Clean up the current clock source
	 */
	private _disposeClock(): void {
		if (this._timeout) {
			clearTimeout(this._timeout);
			this._timeout = undefined;
		}
		if (this._worker) {
			this._worker.terminate();
			this._worker.onmessage = null;
			this._worker.onerror = null;
			this._worker = undefined;
		}
		if (this._blobUrl) {
			URL.revokeObjectURL(this._blobUrl);
			this._blobUrl = undefined;
		}
	}

	/**
	 * The rate in seconds the ticker will update
	 */
	get updateInterval(): Seconds {
		return this._updateInterval;
	}
	set updateInterval(interval: Seconds) {
		if (this._disposed) {
			return;
		}
		if (!Number.isFinite(interval)) {
			throw new RangeError(
				`updateInterval must be a finite number, got ${interval}`
			);
		}
		this._updateInterval = Math.min(
			Math.max(interval, this._minimumUpdateInterval),
			MAX_UPDATE_INTERVAL
		);
		if (this._type === "worker") {
			this._worker?.postMessage(this._updateInterval * 1000);
		}
	}

	/**
	 * The type of the ticker, either a worker or a timeout
	 */
	get type(): TickerClockSource {
		return this._type;
	}
	set type(type: TickerClockSource) {
		if (this._disposed) {
			return;
		}
		this._disposeClock();
		this._type = type;
		this._createClock();
	}

	/**
	 * Clean up
	 */
	dispose(): void {
		this._disposed = true;
		this._disposeClock();
	}
}
