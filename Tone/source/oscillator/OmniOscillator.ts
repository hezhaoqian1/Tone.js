import {
	AudioRange,
	Cents,
	Degrees,
	Frequency,
	Positive,
	Seconds,
	Time,
} from "../../core/type/Units.js";
import { optionsFromArguments } from "../../core/util/Defaults.js";
import { noOp, readOnly } from "../../core/util/Interface.js";
import { isDefined, isNumber, isString } from "../../core/util/TypeCheck.js";
import { Signal } from "../../signal/Signal.js";
import { Source } from "../Source.js";
import { AMOscillator } from "./AMOscillator.js";
import { FatOscillator } from "./FatOscillator.js";
import { FMOscillator } from "./FMOscillator.js";
import { Oscillator } from "./Oscillator.js";
import {
	AMConstructorOptions,
	FatConstructorOptions,
	FMConstructorOptions,
	generateWaveform,
	OmniOscillatorOptions,
	OmniOscillatorType,
	ToneOscillatorConstructorOptions,
	ToneOscillatorInterface,
	ToneOscillatorType,
} from "./OscillatorInterface.js";
import { PulseOscillator } from "./PulseOscillator.js";
import { PWMOscillator } from "./PWMOscillator.js";

export { OmniOscillatorOptions } from "./OscillatorInterface.js";

/**
 * All of the oscillator types that OmniOscillator can take on
 */
type AnyOscillator =
	| Oscillator
	| PWMOscillator
	| PulseOscillator
	| FatOscillator
	| AMOscillator
	| FMOscillator;

/**
 * All of the Oscillator constructor types mapped to their name.
 */
interface OmniOscillatorSource {
	fm: FMOscillator;
	am: AMOscillator;
	pwm: PWMOscillator;
	pulse: PulseOscillator;
	oscillator: Oscillator;
	fat: FatOscillator;
}

/**
 * The available oscillator types.
 */
export type OmniOscSourceType = keyof OmniOscillatorSource;

// Conditional Types
type IsAmOrFmOscillator<Osc, Ret> = Osc extends AMOscillator
	? Ret
	: Osc extends FMOscillator
		? Ret
		: undefined;
type IsFatOscillator<Osc, Ret> = Osc extends FatOscillator ? Ret : undefined;
type IsPWMOscillator<Osc, Ret> = Osc extends PWMOscillator ? Ret : undefined;
type IsPulseOscillator<Osc, Ret> = Osc extends PulseOscillator
	? Ret
	: undefined;
type IsFMOscillator<Osc, Ret> = Osc extends FMOscillator ? Ret : undefined;

type AnyOscillatorConstructor = new (...args: any[]) => AnyOscillator;

const OmniOscillatorSourceMap: {
	[key in OmniOscSourceType]: AnyOscillatorConstructor;
} = {
	am: AMOscillator,
	fat: FatOscillator,
	fm: FMOscillator,
	oscillator: Oscillator,
	pulse: PulseOscillator,
	pwm: PWMOscillator,
};

interface InitialOscillatorOptions {
	phase?: Degrees;
	partials?: number[];
	partialCount?: number;
	width?: AudioRange;
	modulationFrequency?: Frequency;
	harmonicity?: Positive;
	modulationType?: Exclude<ToneOscillatorType, "custom">;
	modulationIndex?: Positive;
	count?: Positive;
	spread?: Cents;
}

const BASIC_OSCILLATOR_TYPES: readonly string[] = [
	"sine",
	"square",
	"sawtooth",
	"triangle",
];

/**
 * OmniOscillator aggregates all of the oscillator types into one.
 * @example
 * return Tone.Offline(() => {
 * 	const omniOsc = new Tone.OmniOscillator("C#4", "pwm").toDestination().start();
 * }, 0.1, 1);
 * @category Source
 */
export class OmniOscillator<OscType extends AnyOscillator>
	extends Source<OmniOscillatorOptions>
	implements Omit<ToneOscillatorInterface, "type">
{
	readonly name: string = "OmniOscillator";

	readonly frequency: Signal<"frequency">;
	readonly detune: Signal<"cents">;

	/**
	 * The oscillator that can switch types
	 */
	private _oscillator!: AnyOscillator;

	/**
	 * the type of the oscillator source
	 */
	private _sourceType!: OmniOscSourceType;

	/**
	 * Pending disposal timeouts for replaced sub-oscillators
	 */
	private _pendingDisposals: Map<number, AnyOscillator> = new Map();

	/**
	 * @param frequency The initial frequency of the oscillator.
	 * @param type The type of the oscillator.
	 */
	constructor(frequency?: Frequency, type?: OmniOscillatorType);
	constructor(options?: Partial<OmniOscillatorOptions>);
	constructor() {
		const options = optionsFromArguments(
			OmniOscillator.getDefaults(),
			arguments,
			["frequency", "type"]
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
		readOnly(this, ["frequency", "detune"]);

		// initialize the sub-oscillator directly with constructor options so
		// Signal/Param values take effect at t = 0 rather than after lookAhead
		this._setType(options.type, options);
	}

	static getDefaults(): OmniOscillatorOptions {
		return Object.assign(
			Oscillator.getDefaults(),
			FMOscillator.getDefaults(),
			AMOscillator.getDefaults(),
			FatOscillator.getDefaults(),
			PulseOscillator.getDefaults(),
			PWMOscillator.getDefaults()
		);
	}

	/**
	 * start the oscillator
	 */
	protected _start(time: Time): void {
		this._oscillator.start(time);
	}

	/**
	 * start the oscillator
	 */
	protected _stop(time: Time): void {
		if (this._oscillator && !this._oscillator.disposed) {
			this._oscillator.stop(time);
		}
	}

	protected _restart(time: Seconds): this {
		this._oscillator.restart(time);
		return this;
	}

	/**
	 * Whether the active sub-oscillator (or a pending replacement) has an active voice at or before `time`.
	 * @internal
	 */
	hasActiveVoiceAtTime(time: Seconds): boolean {
		if (!this._oscillator || this._oscillator.disposed) {
			return false;
		}
		if (this._oscillator.hasActiveVoiceAtTime(time)) {
			return true;
		}
		if (
			this._pendingDisposals.size > 0 &&
			this._oscillator.hasActiveVoiceAtTime(Infinity)
		) {
			for (const oldOsc of this._pendingDisposals.values()) {
				if (!oldOsc.disposed && oldOsc.hasActiveVoiceAtTime(time)) {
					return true;
				}
			}
		}
		return false;
	}

	/**
	 * The type of the oscillator. Can be any of the basic types: sine, square, triangle, sawtooth. Or
	 * prefix the basic types with "fm", "am", or "fat" to use the FMOscillator, AMOscillator or FatOscillator
	 * types. The oscillator could also be set to "pwm" or "pulse". All of the parameters of the
	 * oscillator's class are accessible when the oscillator is set to that type, but throws an error
	 * when it's not.
	 * @example
	 * const omniOsc = new Tone.OmniOscillator().toDestination().start();
	 * omniOsc.type = "pwm";
	 * // modulationFrequency is parameter which is available
	 * // only when the type is "pwm".
	 * omniOsc.modulationFrequency.value = 0.5;
	 */
	get type(): OmniOscillatorType {
		let prefix = "";
		if (["am", "fm", "fat"].some((p) => this._sourceType === p)) {
			prefix = this._sourceType;
		}
		return (prefix + this._oscillator.type) as OmniOscillatorType;
	}
	set type(type) {
		this._setType(type);
	}

	/**
	 * The value is an empty array when the type is not "custom".
	 * This is not available on "pwm" and "pulse" oscillator types.
	 * @see {@link Oscillator.partials}
	 */
	get partials(): number[] {
		return this._oscillator.partials;
	}
	set partials(partials) {
		if (
			!this._getOscType(this._oscillator, "pulse") &&
			!this._getOscType(this._oscillator, "pwm")
		) {
			this._oscillator.partials = partials;
		}
	}

	get partialCount(): number {
		return this._oscillator.partialCount;
	}
	set partialCount(partialCount) {
		if (
			!this._getOscType(this._oscillator, "pulse") &&
			!this._getOscType(this._oscillator, "pwm")
		) {
			this._oscillator.partialCount = partialCount;
		}
	}

	set(props: Partial<OmniOscillatorOptions>): this {
		// make sure the type is set first
		if (
			props &&
			typeof props === "object" &&
			Reflect.has(props, "type") &&
			props.type
		) {
			const { created, sourceType } = this._setType(props.type, props);
			if (created) {
				super.set(this._omitAppliedOptions(sourceType, props));
				return this;
			}
		}
		// then set the rest
		super.set(props);
		return this;
	}

	/**
	 * Parse an OmniOscillatorType string into its source type and optional carrier sub-type.
	 */
	private _parseType(type: OmniOscillatorType): {
		sourceType: OmniOscSourceType;
		subType?: ToneOscillatorType;
	} {
		if (type.startsWith("fm")) {
			return {
				sourceType: "fm",
				subType: type.slice(2) as ToneOscillatorType,
			};
		} else if (type.startsWith("am")) {
			return {
				sourceType: "am",
				subType: type.slice(2) as ToneOscillatorType,
			};
		} else if (type.startsWith("fat")) {
			return {
				sourceType: "fat",
				subType: type.slice(3) as ToneOscillatorType,
			};
		} else if (type === "pwm") {
			return { sourceType: "pwm" };
		} else if (type === "pulse") {
			return { sourceType: "pulse" };
		} else {
			return {
				sourceType: "oscillator",
				subType: type as ToneOscillatorType,
			};
		}
	}

	/**
	 * Switch to or initialize the sub-oscillator for the given OmniOscillatorType.
	 */
	private _setType(
		type: OmniOscillatorType,
		initialOptions?: InitialOscillatorOptions
	): {
		created: boolean;
		sourceType: OmniOscSourceType;
	} {
		const { sourceType, subType } = this._parseType(type);
		const created = this._createNewOscillator(
			sourceType,
			subType,
			initialOptions
		);
		if (!created && subType !== undefined) {
			(
				this._oscillator as
					| FMOscillator
					| AMOscillator
					| FatOscillator
					| Oscillator
			).type = subType;
		}
		return { created, sourceType };
	}

	/**
	 * Construct a new sub-oscillator instance initialized with the relevant options.
	 */
	private _instantiateOscillator(
		oscType: OmniOscSourceType,
		subType?: ToneOscillatorType,
		initialOptions?: InitialOscillatorOptions
	): AnyOscillator {
		let resolvedSubType = subType;
		if (
			resolvedSubType &&
			initialOptions?.partialCount &&
			BASIC_OSCILLATOR_TYPES.includes(resolvedSubType)
		) {
			resolvedSubType = (resolvedSubType +
				initialOptions.partialCount.toString()) as ToneOscillatorType;
		}
		const phase = initialOptions?.phase;
		switch (oscType) {
			case "pulse":
				return new PulseOscillator({
					context: this.context,
					...(isDefined(phase) ? { phase } : {}),
					...(isDefined(initialOptions?.width)
						? { width: initialOptions.width }
						: {}),
				});
			case "pwm":
				return new PWMOscillator({
					context: this.context,
					...(isDefined(phase) ? { phase } : {}),
					...(isDefined(initialOptions?.modulationFrequency)
						? {
								modulationFrequency:
									initialOptions.modulationFrequency,
							}
						: {}),
				});
			case "am": {
				const osc = new AMOscillator({
					context: this.context,
					...(isDefined(phase) ? { phase } : {}),
					...(isDefined(initialOptions?.harmonicity)
						? { harmonicity: initialOptions.harmonicity }
						: {}),
					...(isDefined(initialOptions?.modulationType)
						? { modulationType: initialOptions.modulationType }
						: {}),
					...(isDefined(resolvedSubType)
						? { type: resolvedSubType }
						: {}),
				} as Partial<AMConstructorOptions>);
				if (
					resolvedSubType === "custom" &&
					initialOptions?.partials &&
					initialOptions.partials.length > 0
				) {
					osc.partials = initialOptions.partials;
				}
				return osc;
			}
			case "fm": {
				const osc = new FMOscillator({
					context: this.context,
					...(isDefined(phase) ? { phase } : {}),
					...(isDefined(initialOptions?.harmonicity)
						? { harmonicity: initialOptions.harmonicity }
						: {}),
					...(isDefined(initialOptions?.modulationIndex)
						? { modulationIndex: initialOptions.modulationIndex }
						: {}),
					...(isDefined(initialOptions?.modulationType)
						? { modulationType: initialOptions.modulationType }
						: {}),
					...(isDefined(resolvedSubType)
						? { type: resolvedSubType }
						: {}),
				} as Partial<FMConstructorOptions>);
				if (
					resolvedSubType === "custom" &&
					initialOptions?.partials &&
					initialOptions.partials.length > 0
				) {
					osc.partials = initialOptions.partials;
				}
				return osc;
			}
			case "fat":
				return new FatOscillator({
					context: this.context,
					...(isDefined(phase) ? { phase } : {}),
					...(isDefined(initialOptions?.count)
						? { count: initialOptions.count }
						: {}),
					...(isDefined(initialOptions?.spread)
						? { spread: initialOptions.spread }
						: {}),
					...(resolvedSubType === "custom" &&
					isDefined(initialOptions?.partials)
						? { partials: initialOptions.partials }
						: {}),
					...(isDefined(resolvedSubType)
						? { type: resolvedSubType }
						: {}),
				} as Partial<FatConstructorOptions>);
			case "oscillator":
				return new Oscillator({
					context: this.context,
					...(isDefined(phase) ? { phase } : {}),
					...(resolvedSubType === "custom" &&
					isDefined(initialOptions?.partials)
						? {
								partialCount: initialOptions.partials.length,
								partials: initialOptions.partials,
							}
						: {}),
					...(isDefined(resolvedSubType)
						? { type: resolvedSubType }
						: {}),
				} as Partial<ToneOscillatorConstructorOptions>);
		}
	}

	/**
	 * Omit properties already applied when instantiating a replacement sub-oscillator
	 * so `super.set()` does not re-schedule Signal/Param values at `this.now()`.
	 */
	private _omitAppliedOptions(
		oscType: OmniOscSourceType,
		props: Partial<OmniOscillatorOptions>
	): Partial<OmniOscillatorOptions> {
		const applied = new Set<string>(["phase"]);
		switch (oscType) {
			case "pulse":
				applied.add("type");
				applied.add("width");
				break;
			case "pwm":
				applied.add("type");
				applied.add("modulationFrequency");
				break;
			case "am":
				applied.add("harmonicity");
				applied.add("modulationType");
				break;
			case "fm":
				applied.add("harmonicity");
				applied.add("modulationIndex");
				applied.add("modulationType");
				break;
			case "fat":
				applied.add("count");
				applied.add("spread");
				break;
			case "oscillator":
				break;
		}
		if (
			oscType !== "pulse" &&
			oscType !== "pwm" &&
			!Reflect.has(props, "partials") &&
			!Reflect.has(props, "partialCount")
		) {
			applied.add("type");
		}
		const remaining: Record<string, unknown> = {};
		for (const key of Object.keys(props)) {
			if (!applied.has(key)) {
				remaining[key] = (props as Record<string, unknown>)[key];
			}
		}
		return remaining as Partial<OmniOscillatorOptions>;
	}

	/**
	 * Disconnect and dispose a sub-oscillator.
	 */
	private _disposeOscillator(osc: AnyOscillator): void {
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

	/**
	 * connect the oscillator to the frequency and detune signals
	 */
	private _createNewOscillator(
		oscType: OmniOscSourceType,
		subType?: ToneOscillatorType,
		initialOptions?: InitialOscillatorOptions
	): boolean {
		if (oscType !== this._sourceType) {
			const newOsc = this._instantiateOscillator(
				oscType,
				subType,
				initialOptions
			);
			this._sourceType = oscType;
			// short delay to avoid clicks on the change
			const now = this.now();
			const isStarted = this.state === "started";
			if (this._oscillator) {
				const oldOsc = this._oscillator;
				oldOsc.onstop = noOp;
				if (isStarted) {
					oldOsc.stop(now);
					// dispose the old one
					const timeoutId = this.context.setTimeout(() => {
						this._pendingDisposals.delete(timeoutId);
						if (!oldOsc.disposed) {
							this._disposeOscillator(oldOsc);
						}
					}, this.context.lookAhead + this.blockTime);
					this._pendingDisposals.set(timeoutId, oldOsc);
				} else {
					this._disposeOscillator(oldOsc);
				}
			}
			this._oscillator = newOsc;
			this.frequency.connect(this._oscillator.frequency);
			this.detune.connect(this._oscillator.detune);
			this._oscillator.connect(this.output);
			this._oscillator.onstop = () => this.onstop(this);
			if (isStarted) {
				this._oscillator.start(now);
				const nextStop = !this._synced
					? this._state.getNextState("stopped", now)
					: undefined;
				if (nextStop && nextStop.time > now) {
					this._oscillator.stop(nextStop.time);
				}
			}
			return true;
		}
		return false;
	}

	get phase(): Degrees {
		return this._oscillator.phase;
	}
	set phase(phase) {
		this._oscillator.phase = phase;
	}

	/**
	 * The source type of the oscillator.
	 * @example
	 * const omniOsc = new Tone.OmniOscillator(440, "fmsquare");
	 * console.log(omniOsc.sourceType); // 'fm'
	 */
	get sourceType(): OmniOscSourceType {
		return this._sourceType;
	}
	set sourceType(sType) {
		let baseType = "sine";
		if (
			this._oscillator.type !== "pwm" &&
			this._oscillator.type !== "pulse"
		) {
			baseType = this._oscillator.type;
		}

		// set the type
		if (sType === "fm") {
			this.type = ("fm" + baseType) as OmniOscillatorType;
		} else if (sType === "am") {
			this.type = ("am" + baseType) as OmniOscillatorType;
		} else if (sType === "fat") {
			this.type = ("fat" + baseType) as OmniOscillatorType;
		} else if (sType === "oscillator") {
			this.type = baseType as OmniOscillatorType;
		} else if (sType === "pulse") {
			this.type = "pulse";
		} else if (sType === "pwm") {
			this.type = "pwm";
		}
	}

	private _getOscType<SourceType extends OmniOscSourceType>(
		osc: AnyOscillator,
		sourceType: SourceType
	): osc is OmniOscillatorSource[SourceType] {
		return osc instanceof OmniOscillatorSourceMap[sourceType];
	}

	/**
	 * The base type of the oscillator.
	 * @see {@link Oscillator.baseType}
	 * @example
	 * const omniOsc = new Tone.OmniOscillator(440, "fmsquare4");
	 * console.log(omniOsc.sourceType, omniOsc.baseType, omniOsc.partialCount);
	 */
	get baseType(): OscillatorType | "pwm" | "pulse" {
		return this._oscillator.baseType;
	}
	set baseType(baseType) {
		if (
			!this._getOscType(this._oscillator, "pulse") &&
			!this._getOscType(this._oscillator, "pwm") &&
			baseType !== "pulse" &&
			baseType !== "pwm"
		) {
			this._oscillator.baseType = baseType;
		}
	}

	/**
	 * The width of the oscillator when sourceType === "pulse".
	 * @see {@link PWMOscillator}
	 */
	get width(): IsPulseOscillator<OscType, Signal<"audioRange">> {
		if (this._getOscType(this._oscillator, "pulse")) {
			return this._oscillator.width as IsPulseOscillator<
				OscType,
				Signal<"audioRange">
			>;
		} else {
			return undefined as IsPulseOscillator<
				OscType,
				Signal<"audioRange">
			>;
		}
	}

	/**
	 * The number of detuned oscillators when sourceType === "fat".
	 * @see {@link FatOscillator.count}
	 */
	get count(): IsFatOscillator<OscType, number> {
		if (this._getOscType(this._oscillator, "fat")) {
			return this._oscillator.count as IsFatOscillator<OscType, number>;
		} else {
			return undefined as IsFatOscillator<OscType, number>;
		}
	}
	set count(count) {
		if (this._getOscType(this._oscillator, "fat") && isNumber(count)) {
			this._oscillator.count = count;
		}
	}

	/**
	 * The detune spread between the oscillators when sourceType === "fat".
	 * @see {@link FatOscillator.count}
	 */
	get spread(): IsFatOscillator<OscType, Cents> {
		if (this._getOscType(this._oscillator, "fat")) {
			return this._oscillator.spread as IsFatOscillator<OscType, Cents>;
		} else {
			return undefined as IsFatOscillator<OscType, Cents>;
		}
	}
	set spread(spread) {
		if (this._getOscType(this._oscillator, "fat") && isNumber(spread)) {
			this._oscillator.spread = spread;
		}
	}

	/**
	 * The type of the modulator oscillator. Only if the oscillator is set to "am" or "fm" types.
	 * @see {@link AMOscillator} or {@link FMOscillator}
	 */
	get modulationType(): IsAmOrFmOscillator<OscType, ToneOscillatorType> {
		if (
			this._getOscType(this._oscillator, "fm") ||
			this._getOscType(this._oscillator, "am")
		) {
			return this._oscillator.modulationType as IsAmOrFmOscillator<
				OscType,
				ToneOscillatorType
			>;
		} else {
			return undefined as IsAmOrFmOscillator<OscType, ToneOscillatorType>;
		}
	}
	set modulationType(mType) {
		if (
			(this._getOscType(this._oscillator, "fm") ||
				this._getOscType(this._oscillator, "am")) &&
			isString(mType)
		) {
			this._oscillator.modulationType = mType;
		}
	}

	/**
	 * The modulation index when the sourceType === "fm"
	 * @see {@link FMOscillator}.
	 */
	get modulationIndex(): IsFMOscillator<OscType, Signal<"positive">> {
		if (this._getOscType(this._oscillator, "fm")) {
			return this._oscillator.modulationIndex as IsFMOscillator<
				OscType,
				Signal<"positive">
			>;
		} else {
			return undefined as IsFMOscillator<OscType, Signal<"positive">>;
		}
	}

	/**
	 * Harmonicity is the frequency ratio between the carrier and the modulator oscillators.
	 * @see {@link AMOscillator} or {@link FMOscillator}
	 */
	get harmonicity(): IsAmOrFmOscillator<OscType, Signal<"positive">> {
		if (
			this._getOscType(this._oscillator, "fm") ||
			this._getOscType(this._oscillator, "am")
		) {
			return this._oscillator.harmonicity as IsAmOrFmOscillator<
				OscType,
				Signal<"positive">
			>;
		} else {
			return undefined as IsAmOrFmOscillator<OscType, Signal<"positive">>;
		}
	}

	/**
	 * The modulationFrequency Signal of the oscillator when sourceType === "pwm"
	 * see {@link PWMOscillator}
	 * @min 0.1
	 * @max 5
	 */
	get modulationFrequency(): IsPWMOscillator<OscType, Signal<"frequency">> {
		if (this._getOscType(this._oscillator, "pwm")) {
			return this._oscillator.modulationFrequency as IsPWMOscillator<
				OscType,
				Signal<"frequency">
			>;
		} else {
			return undefined as IsPWMOscillator<OscType, Signal<"frequency">>;
		}
	}

	async asArray(length = 1024): Promise<Float32Array> {
		return generateWaveform(this, length);
	}

	dispose(): this {
		const pendingDisposals = Array.from(this._pendingDisposals.entries());
		this._pendingDisposals.clear();
		for (const [timeoutId, osc] of pendingDisposals) {
			this.context.clearTimeout(timeoutId);
			if (!osc.disposed) {
				this._disposeOscillator(osc);
			}
		}
		if (this._oscillator && !this._oscillator.disposed) {
			this._disposeOscillator(this._oscillator);
		}
		super.dispose();
		this.detune.dispose();
		this.frequency.dispose();
		return this;
	}
}
