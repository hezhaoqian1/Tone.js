import {
	Cents,
	Degrees,
	Frequency,
	Seconds,
	Time,
} from "../../core/type/Units.js";
import { assertRange } from "../../core/util/Debug.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { noOp, readOnly } from "../../core/util/Interface.js";
import { Signal } from "../../signal/Signal.js";
import { Source } from "../Source.js";
import { Oscillator } from "./Oscillator.js";
import {
	FatConstructorOptions,
	FatOscillatorOptions,
	generateWaveform,
	NonCustomOscillatorType,
	ToneOscillatorInterface,
	ToneOscillatorType,
} from "./OscillatorInterface.js";

export { FatOscillatorOptions } from "./OscillatorInterface.js";

/**
 * FatOscillator is an array of oscillators with detune spread between the oscillators
 * @example
 * const fatOsc = new Tone.FatOscillator("Ab3", "sawtooth", 40).toDestination().start();
 * @category Source
 */
export class FatOscillator
	extends Source<FatOscillatorOptions>
	implements ToneOscillatorInterface
{
	readonly name: string = "FatOscillator";

	readonly frequency: Signal<"frequency">;
	readonly detune: Signal<"cents">;

	/**
	 * The array of oscillators
	 */
	private _oscillators: Oscillator[] = [];

	/**
	 * The total spread of the oscillators
	 */
	private _spread: Cents;

	/**
	 * The type of the oscillator
	 */
	private _type: ToneOscillatorType;

	/**
	 * The phase of the oscillators
	 */
	private _phase: Degrees;

	/**
	 * The partials array
	 */
	private _partials: number[];

	/**
	 * The number of partials to use
	 */
	private _partialCount: number;

	/**
	 * Pending disposal timeouts for replaced oscillators
	 */
	private _pendingDisposals: Map<number, Oscillator[]> = new Map();

	/**
	 * @param frequency The oscillator's frequency.
	 * @param type The type of the oscillator.
	 * @param spread The detune spread between the oscillators.
	 */
	constructor(
		frequency?: Frequency,
		type?: ToneOscillatorType,
		spread?: Cents
	);
	constructor(options?: Partial<FatConstructorOptions>);
	constructor() {
		const options = optionsFromArguments(
			FatOscillator.getDefaults(),
			arguments,
			["frequency", "type", "spread"]
		);
		super(options);

		this.frequency = new Signal({
			context: this.context,
			units: "frequency",
			value: options.frequency,
		});
		this.detune = new Signal({
			context: this.context,
			units: "cents",
			value: options.detune,
		});

		this._spread = options.spread;
		this._type = options.type;
		this._phase = options.phase;
		this._partials = options.partials;
		this._partialCount = options.partialCount;

		// set the count initially
		this.count = options.count;

		readOnly(this, ["frequency", "detune"]);
	}

	static getDefaults(): FatOscillatorOptions {
		return Object.assign(Oscillator.getDefaults(), {
			count: 3,
			spread: 20,
			type: "sawtooth",
		});
	}

	/**
	 * start the oscillator
	 */
	protected _start(time: Time): void {
		time = this.toSeconds(time);
		this._forEach((osc) => osc.start(time));
	}

	/**
	 * stop the oscillator
	 */
	protected _stop(time: Time): void {
		time = this.toSeconds(time);
		this._forEach((osc) => osc.stop(time));
	}

	protected _restart(time: Seconds): void {
		this._forEach((osc) => osc.restart(time));
	}

	/**
	 * Whether the primary oscillator (or a pending replacement) has an active voice at or before `time`.
	 * @internal
	 */
	hasActiveVoiceAtTime(time: Seconds): boolean {
		const primary = this._oscillators[0];
		if (!primary || primary.disposed) {
			return false;
		}
		if (primary.hasActiveVoiceAtTime(time)) {
			return true;
		}
		if (
			this._pendingDisposals.size > 0 &&
			primary.hasActiveVoiceAtTime(Infinity)
		) {
			for (const oldOscillators of this._pendingDisposals.values()) {
				const oldPrimary = oldOscillators[0];
				if (
					oldPrimary &&
					!oldPrimary.disposed &&
					oldPrimary.hasActiveVoiceAtTime(time)
				) {
					return true;
				}
			}
		}
		return false;
	}

	/**
	 * Iterate over all of the oscillators
	 */
	private _forEach(iterator: (osc: Oscillator, index: number) => void): void {
		for (let i = 0; i < this._oscillators.length; i++) {
			iterator(this._oscillators[i], i);
		}
	}

	/**
	 * The type of the oscillator
	 */
	get type(): ToneOscillatorType {
		return this._type;
	}
	set type(type: ToneOscillatorType) {
		this._type = type;
		this._forEach((osc) => (osc.type = type));
	}

	/**
	 * The detune spread between the oscillators. If "count" is
	 * set to 3 oscillators and the "spread" is set to 40,
	 * the three oscillators would be detuned like this: [-20, 0, 20]
	 * for a total detune spread of 40 cents.
	 * @example
	 * const fatOsc = new Tone.FatOscillator().toDestination().start();
	 * fatOsc.spread = 70;
	 */
	get spread(): Cents {
		return this._spread;
	}
	set spread(spread: Cents) {
		this._spread = spread;
		if (this._oscillators.length > 1) {
			const start = -spread / 2;
			const step = spread / (this._oscillators.length - 1);
			this._forEach((osc, i) => (osc.detune.value = start + step * i));
		}
	}

	/**
	 * The number of detuned oscillators. Must be an integer greater than 1.
	 * @example
	 * const fatOsc = new Tone.FatOscillator("C#3", "sawtooth").toDestination().start();
	 * // use 4 sawtooth oscillators
	 * fatOsc.count = 4;
	 */
	get count(): number {
		return this._oscillators.length;
	}
	set count(count: number) {
		assertRange(count, 1);
		if (this._oscillators.length !== count) {
			const now = this.now();
			const isStarted = this.state === "started";
			// dispose the previous oscillators
			if (
				isStarted &&
				this.context.lookAhead > 0 &&
				this._oscillators.length > 0
			) {
				const oldOscillators = this._oscillators;
				this._oscillators = [];
				oldOscillators.forEach((osc) => {
					osc.onstop = noOp;
					osc.stop(now);
				});
				const timeoutId = this.context.setTimeout(() => {
					this._pendingDisposals.delete(timeoutId);
					this._disposeOscillatorList(oldOscillators);
				}, this.context.lookAhead + this.blockTime);
				this._pendingDisposals.set(timeoutId, oldOscillators);
			} else {
				this._disposeOscillators();
			}
			for (let i = 0; i < count; i++) {
				const osc = new Oscillator({
					context: this.context,
					volume: -6 - count * 1.1,
					type: this._type as NonCustomOscillatorType,
					phase: this._phase + (i / count) * 360,
					partialCount: this._partialCount,
					onstop: i === 0 ? () => this.onstop(this) : noOp,
				});
				if (this.type === "custom") {
					osc.partials = this._partials;
				}
				this.frequency.connect(osc.frequency);
				this.detune.connect(osc.detune);
				osc.detune.overridden = false;
				osc.connect(this.output);
				this._oscillators[i] = osc;
			}
			// initialize spread at t = 0 so new voices do not wait for lookAhead
			// at 0 cents detune (where symmetrically phased voices cancel out)
			if (this._oscillators.length > 1) {
				const start = -this._spread / 2;
				const step = this._spread / (this._oscillators.length - 1);
				this._forEach((osc, i) => {
					osc.detune.cancelScheduledValues(0);
					osc.detune.setValueAtTime(start + step * i, 0);
				});
			}
			if (isStarted) {
				const nextStop = !this._synced
					? this._state.getNextState("stopped", now)
					: undefined;
				this._forEach((osc) => {
					osc.start(now);
					if (nextStop && nextStop.time > now) {
						osc.stop(nextStop.time);
					}
				});
			}
		}
	}

	get phase(): Degrees {
		return this._phase;
	}
	set phase(phase: Degrees) {
		this._phase = phase;
		this._forEach(
			(osc, i) => (osc.phase = this._phase + (i / this.count) * 360)
		);
	}

	get baseType(): OscillatorType {
		return this._oscillators[0].baseType;
	}
	set baseType(baseType: OscillatorType) {
		this._forEach((osc) => (osc.baseType = baseType));
		this._type = this._oscillators[0].type;
	}

	get partials(): number[] {
		return this._oscillators[0].partials;
	}
	set partials(partials: number[]) {
		this._partials = partials;
		this._partialCount = this._partials.length;
		if (partials.length) {
			this._type = "custom";
			this._forEach((osc) => (osc.partials = partials));
		}
	}

	get partialCount(): number {
		return this._oscillators[0].partialCount;
	}
	set partialCount(partialCount: number) {
		this._partialCount = partialCount;
		this._forEach((osc) => (osc.partialCount = partialCount));
		this._type = this._oscillators[0].type;
	}

	async asArray(length = 1024): Promise<Float32Array> {
		return generateWaveform(this, length);
	}

	/**
	 * Disconnect and dispose a list of internal oscillators.
	 */
	private _disposeOscillatorList(oscillators: Oscillator[]): void {
		oscillators.forEach((osc) => {
			if (!osc.disposed) {
				osc.onstop = noOp;
				try {
					this.frequency.disconnect(osc.frequency);
				} catch {
					// ignore if already disconnected
				}
				try {
					this.detune.disconnect(osc.detune);
				} catch {
					// ignore if already disconnected
				}
				osc.dispose();
			}
		});
	}

	/**
	 * Disconnect and dispose all internal oscillators.
	 */
	private _disposeOscillators(): void {
		const oscillators = this._oscillators;
		this._oscillators = [];
		this._disposeOscillatorList(oscillators);
	}

	/**
	 * Clean up.
	 */
	dispose(): this {
		const pendingDisposals = Array.from(this._pendingDisposals.entries());
		this._pendingDisposals.clear();
		for (const [timeoutId, oscillators] of pendingDisposals) {
			this.context.clearTimeout(timeoutId);
			this._disposeOscillatorList(oscillators);
		}
		this._disposeOscillators();
		super.dispose();
		this.frequency.dispose();
		this.detune.dispose();
		return this;
	}
}
