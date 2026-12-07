import { AbstractParam } from "../core/context/AbstractParam.js";
import {
	getAttachedParams,
	OverridableParam,
	Param,
	setParamSwapHandler,
} from "../core/context/Param.js";
import {
	connect,
	disconnect,
	InputNode,
	OutputNode,
	ToneAudioNode,
	ToneAudioNodeOptions,
} from "../core/context/ToneAudioNode.js";
import { Time, Unit, UnitMap, UnitName } from "../core/type/Units.js";
import { isAudioParam } from "../core/util/AdvancedTypeCheck.js";
import { optionsFromArguments } from "../core/util/Defaults.js";
import { isUndef } from "../core/util/TypeCheck.js";
import { ToneConstantSource } from "./ToneConstantSource.js";

export interface SignalOptions<TypeName extends UnitName>
	extends ToneAudioNodeOptions {
	value: UnitMap[TypeName];
	units: TypeName;
	convert: boolean;
	minValue?: number;
	maxValue?: number;
}

/**
 * A signal is an audio-rate value. Tone.Signal is a core component of the library.
 * Unlike a number, Signals can be scheduled with sample-level accuracy. Tone.Signal
 * has all of the methods available to native Web Audio
 * [AudioParam](http://webaudio.github.io/web-audio-api/#the-audioparam-interface)
 * as well as additional conveniences. Read more about working with signals
 * [here](https://github.com/Tonejs/Tone.js/wiki/Signals).
 *
 * @example
 * const osc = new Tone.Oscillator().toDestination().start();
 * // a schedulable signal which can be connected to control an AudioParam or another Signal
 * const signal = new Tone.Signal({
 * 	value: "C4",
 * 	units: "frequency"
 * }).connect(osc.frequency);
 * // the scheduled ramp controls the connected signal
 * signal.rampTo("C2", 4, "+0.5");
 * @category Signal
 */
export class Signal<TypeName extends UnitName = "number">
	extends ToneAudioNode<SignalOptions<any>>
	implements AbstractParam<TypeName>
{
	readonly name: string = "Signal";

	/**
	 * Indicates if the value should be overridden on connection.
	 */
	readonly override: boolean = true;

	/**
	 * The constant source node which generates the signal
	 */
	protected _constantSource: ToneConstantSource<TypeName>;
	readonly output: OutputNode;
	protected _param: Param<TypeName>;
	readonly input: InputNode;

	/**
	 * @param value Initial value of the signal
	 * @param units The unit name, e.g. "frequency"
	 */
	constructor(value?: UnitMap[TypeName], units?: TypeName);
	constructor(options?: Partial<SignalOptions<TypeName>>);
	constructor() {
		const options = optionsFromArguments(Signal.getDefaults(), arguments, [
			"value",
			"units",
		]) as SignalOptions<TypeName>;
		super(options);

		this.output = this._constantSource = new ToneConstantSource({
			context: this.context,
			convert: options.convert,
			offset: options.value,
			units: options.units,
			minValue: options.minValue,
			maxValue: options.maxValue,
		});
		this._constantSource.start(0);
		this.input = this._param = this._constantSource.offset;
	}
	/** @inheritdoc */
	static getDefaults(): SignalOptions<any> {
		return Object.assign(ToneAudioNode.getDefaults(), {
			convert: true,
			units: "number" as UnitName,
			value: 0,
		});
	}
	/** @inheritdoc */
	connect(destination: InputNode, outputNum = 0, inputNum = 0): this {
		// start it only when connected to something
		connectSignal(this, destination, outputNum, inputNum);
		return this;
	}
	/** @inheritdoc */
	disconnect(
		destination?: InputNode,
		outputNum?: number,
		inputNum?: number
	): this {
		// disconnect the signal
		disconnectSignal(this, destination, outputNum, inputNum);
		return this;
	}
	/** @inheritdoc */
	dispose(): this {
		clearConnectedSignals(this);
		super.dispose();
		if (!this._param.disposed) {
			this._param.dispose();
		}
		if (!this._constantSource.disposed) {
			this._constantSource.dispose();
		}
		return this;
	}

	//-------------------------------------
	// ABSTRACT PARAM INTERFACE
	// just a proxy for the ConstantSourceNode's offset AudioParam
	// all docs are generated from AbstractParam.ts
	//-------------------------------------

	/** @inheritdoc */
	setValueAtTime(value: UnitMap[TypeName], time: Time): this {
		this._param.setValueAtTime(value, time);
		return this;
	}
	/** @inheritdoc */
	getValueAtTime(time: Time): UnitMap[TypeName] {
		return this._param.getValueAtTime(time);
	}
	/** @inheritdoc */
	setRampPoint(time: Time): this {
		this._param.setRampPoint(time);
		return this;
	}
	/** @inheritdoc */
	linearRampToValueAtTime(value: UnitMap[TypeName], time: Time): this {
		this._param.linearRampToValueAtTime(value, time);
		return this;
	}
	/** @inheritdoc */
	exponentialRampToValueAtTime(value: UnitMap[TypeName], time: Time): this {
		this._param.exponentialRampToValueAtTime(value, time);
		return this;
	}
	/** @inheritdoc */
	exponentialRampTo(
		value: UnitMap[TypeName],
		rampTime: Time,
		startTime?: Time
	): this {
		this._param.exponentialRampTo(value, rampTime, startTime);
		return this;
	}
	/** @inheritdoc */
	linearRampTo(
		value: UnitMap[TypeName],
		rampTime: Time,
		startTime?: Time
	): this {
		this._param.linearRampTo(value, rampTime, startTime);
		return this;
	}
	/** @inheritdoc */
	targetRampTo(
		value: UnitMap[TypeName],
		rampTime: Time,
		startTime?: Time
	): this {
		this._param.targetRampTo(value, rampTime, startTime);
		return this;
	}
	/** @inheritdoc */
	exponentialApproachValueAtTime(
		value: UnitMap[TypeName],
		time: Time,
		rampTime: Time
	): this {
		this._param.exponentialApproachValueAtTime(value, time, rampTime);
		return this;
	}
	/** @inheritdoc */
	setTargetAtTime(
		value: UnitMap[TypeName],
		startTime: Time,
		timeConstant: number
	): this {
		this._param.setTargetAtTime(value, startTime, timeConstant);
		return this;
	}
	/** @inheritdoc */
	setValueCurveAtTime(
		values: UnitMap[TypeName][],
		startTime: Time,
		duration: Time,
		scaling?: number
	): this {
		this._param.setValueCurveAtTime(values, startTime, duration, scaling);
		return this;
	}
	/** @inheritdoc */
	cancelScheduledValues(time: Time): this {
		this._param.cancelScheduledValues(time);
		return this;
	}
	/** @inheritdoc */
	cancelAndHoldAtTime(time: Time): this {
		this._param.cancelAndHoldAtTime(time);
		return this;
	}
	/** @inheritdoc */
	rampTo(value: UnitMap[TypeName], rampTime: Time, startTime?: Time): this {
		this._param.rampTo(value, rampTime, startTime);
		return this;
	}
	/** @inheritdoc */
	get value(): UnitMap[TypeName] {
		return this._param.value;
	}
	set value(value: UnitMap[TypeName]) {
		this._param.value = value;
	}
	/** @inheritdoc */
	get convert(): boolean {
		return this._param.convert;
	}
	set convert(convert: boolean) {
		this._param.convert = convert;
	}
	/** @inheritdoc */
	get units(): UnitName {
		return this._param.units;
	}
	/** @inheritdoc */
	get overridden(): boolean {
		return this._param.overridden;
	}
	set overridden(overridden: boolean) {
		this._param.overridden = overridden;
	}
	/** @inheritdoc */
	get maxValue(): number {
		return this._param.maxValue;
	}
	get minValue(): number {
		return this._param.minValue;
	}

	/**
	 * @see {@link Param.apply}.
	 */
	apply(param: Param | AudioParam): this {
		this._param.apply(param);
		return this;
	}
}

type OverrideDestination = Param | AudioParam | Signal;

interface OverridableTarget {
	readonly disposed: boolean;
	overridden: boolean;
	readonly value: Unit;
	readonly units: UnitName;
	readonly convert: boolean;
	readonly minValue: number;
	readonly maxValue: number;
	cancelScheduledValues(time: Time): unknown;
	setValueAtTime(value: Unit, time: Time): unknown;
}

interface SignalConnection {
	destination: OverrideDestination;
	outputNum: number;
	inputNum: number;
}

interface ParamOverrideEntry {
	count: number;
	originalValue: Unit;
	originalRawValue?: number;
}

interface RawOverrideEntry {
	count: number;
	originalValue: number;
}

interface TransferredRawOverride {
	audioParam: AudioParam;
	count: number;
}

/**
 * Keep track of connected signals so they can be disconnected and restored to their previous value
 */
const connectedSignals = new WeakMap<OutputNode, SignalConnection[]>();

/**
 * Reference-count overridden Signal and Param destinations independently of any
 * shared or swappable backing AudioParam.
 */
const paramOverrides = new WeakMap<OverridableTarget, ParamOverrideEntry>();

/**
 * Reference-count direct signal overrides targeting native AudioParams.
 */
const rawOverrides = new WeakMap<AudioParam, RawOverrideEntry>();

/**
 * Track active overrides transferred from disposed non-swappable Params to their
 * backing native AudioParam so later disconnects or disposals release them.
 */
const transferredRawOverrides = new WeakMap<
	OverridableTarget,
	TransferredRawOverride
>();

/**
 * Return the target-unit value that corresponds to linear 0 on the backing AudioParam.
 */
function getOverrideZeroValue(target: OverridableTarget): number {
	return target.units === "decibels" && target.convert ? -Infinity : 0;
}

/**
 * Return true if the target's range permits scheduling its override zero value.
 */
function canZeroOverridableTarget(target: OverridableTarget): boolean {
	const zeroValue = getOverrideZeroValue(target);
	return zeroValue >= target.minValue && zeroValue <= target.maxValue;
}

/**
 * Return true if any other active Param currently bound to `audioParam` has an
 * active Signal/Param override.
 */
function hasActiveParamOverride(
	audioParam: AudioParam,
	exclude?: OverridableTarget
): boolean {
	const attached = getAttachedParams(audioParam);
	if (!attached) {
		return false;
	}
	for (const param of attached) {
		if (param === exclude || param.disposed) {
			continue;
		}
		const entry = paramOverrides.get(param);
		if (entry && entry.count > 0 && param.overridden) {
			return true;
		}
	}
	return false;
}

/**
 * Recover the pre-override raw numeric value from an attached Param bound to
 * `audioParam`, if any, preferring an active Param override's saved raw value
 * before falling back to a scheduled un-overridden Param's current raw value.
 */
function getAttachedParamOriginalRawValue(
	audioParam: AudioParam
): number | undefined {
	const attached = getAttachedParams(audioParam);
	if (!attached) {
		return undefined;
	}
	for (const param of attached) {
		if (param.disposed) {
			continue;
		}
		const entry = paramOverrides.get(param);
		if (
			entry &&
			entry.count > 0 &&
			param.overridden &&
			entry.originalRawValue !== undefined
		) {
			return entry.originalRawValue;
		}
	}
	for (const param of attached) {
		if (param.disposed) {
			continue;
		}
		if (param._hasScheduledValue()) {
			return param._getRawValue();
		}
	}
	return undefined;
}

/**
 * Restore a native AudioParam to a raw numeric value without throwing on closed or invalid contexts.
 */
function restoreAudioParam(audioParam: AudioParam, value: number): void {
	try {
		audioParam.cancelScheduledValues(0);
		audioParam.setValueAtTime(value, 0);
	} catch {
		// ignore if AudioParam is on a closed or invalid context
	}
}

/**
 * Zero a native AudioParam without throwing on closed or invalid contexts.
 */
function zeroAudioParam(audioParam: AudioParam): void {
	restoreAudioParam(audioParam, 0);
}

/**
 * Restore an overridden Param or Signal target to its saved pre-override value.
 */
function restoreOverridableTarget(
	target: OverridableTarget,
	originalValue: Unit
): void {
	if (!target.disposed) {
		target.overridden = false;
		try {
			target.cancelScheduledValues(0);
		} catch {
			// ignore if destination context is closed or disposed
		}
		try {
			target.setValueAtTime(originalValue, 0);
		} catch {
			// ignore if destination context is closed or disposed
		}
	}
}

/**
 * Suppress an un-overridden Param bound to a raw-overridden AudioParam when its
 * range allows zeroing, preserving its pre-override value for later restoration.
 * Returns true if the Param was mutated.
 */
function suppressAttachedParam(param: OverridableParam): boolean {
	if (param.disposed || paramOverrides.has(param)) {
		return false;
	}
	if (!canZeroOverridableTarget(param)) {
		return false;
	}
	const originalValue = param.value;
	const originalRawValue = param._getRawValue();
	const zeroValue = getOverrideZeroValue(param);
	try {
		param.cancelScheduledValues(0);
		param.setValueAtTime(zeroValue, 0);
		param.overridden = true;
		paramOverrides.set(param, {
			count: 0,
			originalValue,
			originalRawValue,
		});
		return true;
	} catch {
		param.overridden = false;
		try {
			param.setValueAtTime(originalValue, 0);
		} catch {
			// ignore restore errors during rollback
		}
		return true;
	}
}

/**
 * Suppress all currently attached un-overridden Params bound to `audioParam`
 * and re-zero `audioParam` if any attached Param was mutated.
 */
function suppressAttachedParams(audioParam: AudioParam): void {
	const attached = getAttachedParams(audioParam);
	if (attached) {
		let touchedAttached = false;
		for (const param of attached) {
			if (suppressAttachedParam(param)) {
				touchedAttached = true;
			}
		}
		if (touchedAttached) {
			zeroAudioParam(audioParam);
		}
	}
}

setParamSwapHandler(
	(param, oldParam, newParam) => {
		const entry = paramOverrides.get(param);
		const newIsRawOverridden = rawOverrides.has(newParam);
		if (
			oldParam !== newParam &&
			entry &&
			entry.count > 0 &&
			param.overridden &&
			entry.originalRawValue !== undefined &&
			!rawOverrides.has(oldParam) &&
			!hasActiveParamOverride(oldParam, param)
		) {
			restoreAudioParam(oldParam, entry.originalRawValue);
		}
		if (entry) {
			if (entry.count === 0 && !newIsRawOverridden) {
				paramOverrides.delete(param);
				if (param.overridden) {
					restoreOverridableTarget(param, entry.originalValue);
				}
			}
		} else if (newIsRawOverridden) {
			suppressAttachedParam(param);
		}
		if (newIsRawOverridden || hasActiveParamOverride(newParam)) {
			zeroAudioParam(newParam);
			return true;
		}
		return false;
	},
	(param, nativeParam, swappable) => {
		const entry = paramOverrides.get(param);
		paramOverrides.delete(param);
		if (
			swappable &&
			entry &&
			entry.count > 0 &&
			param.overridden &&
			entry.originalRawValue !== undefined &&
			!rawOverrides.has(nativeParam) &&
			!hasActiveParamOverride(nativeParam, param)
		) {
			restoreAudioParam(nativeParam, entry.originalRawValue);
		} else if (!swappable && entry && entry.count > 0 && param.overridden) {
			const existingRaw = rawOverrides.get(nativeParam);
			if (existingRaw) {
				existingRaw.count += entry.count;
			} else {
				rawOverrides.set(nativeParam, {
					count: entry.count,
					originalValue:
						entry.originalRawValue ??
						getAttachedParamOriginalRawValue(nativeParam) ??
						nativeParam.value,
				});
				suppressAttachedParams(nativeParam);
			}
			transferredRawOverrides.set(param, {
				audioParam: nativeParam,
				count: entry.count,
			});
		}
	},
	(param, nativeParam) => {
		if (rawOverrides.has(nativeParam)) {
			suppressAttachedParam(param);
			zeroAudioParam(nativeParam);
		} else if (hasActiveParamOverride(nativeParam, param)) {
			zeroAudioParam(nativeParam);
		}
	}
);

/**
 * Return true if the destination should have its value overridden when a signal connects.
 */
function isOverrideDestination(
	destination: InputNode | undefined
): destination is OverrideDestination {
	return (
		destination instanceof Param ||
		isAudioParam(destination) ||
		(destination instanceof Signal && destination.override)
	);
}

/**
 * Normalize a Signal with override=true to its backing Param so Signal and Signal.input
 * share the same override state and unit space.
 */
function normalizeOverrideDestination(
	destination: OverrideDestination
): OverrideDestination {
	if (destination instanceof Signal && destination.input instanceof Param) {
		return destination.input;
	}
	return destination;
}

/**
 * Resolve the underlying Web Audio node or AudioParam targeted by a connection.
 */
function getNativeInput(destination: InputNode): InputNode | undefined {
	let dst: InputNode | undefined = destination;
	while (dst instanceof ToneAudioNode || dst instanceof Param) {
		dst = dst.input;
	}
	return dst;
}

/**
 * Return true if the resolved Web Audio destination is an AudioParam (which has no inputNum).
 */
function isAudioParamDestination(destination: InputNode): boolean {
	return isAudioParam(getNativeInput(destination));
}

/**
 * Return true if `signal` already tracks a connection to the same underlying Web Audio input.
 */
function isAlreadyConnected(
	signal: OutputNode,
	destination: InputNode,
	resolvedOutputNum: number,
	resolvedInputNum: number
): boolean {
	const nativeTarget = getNativeInput(destination);
	const ignoreInputNum = isAudioParam(nativeTarget);
	return (
		connectedSignals
			.get(signal)
			?.some(
				(conn) =>
					getNativeInput(conn.destination) === nativeTarget &&
					conn.outputNum === resolvedOutputNum &&
					(ignoreInputNum || conn.inputNum === resolvedInputNum)
			) ?? false
	);
}

/**
 * Decrement the raw override reference count for `audioParam` and restore the
 * AudioParam (or any suppressed attached Params) when the last raw override disconnects.
 */
function releaseRawOverride(audioParam: AudioParam): void {
	const rawEntry = rawOverrides.get(audioParam);
	if (!rawEntry) {
		return;
	}
	rawEntry.count--;
	if (rawEntry.count > 0) {
		return;
	}
	rawOverrides.delete(audioParam);
	let activeParamOverride = false;
	let restoredAttachedParam = false;
	const attached = getAttachedParams(audioParam);
	if (attached) {
		for (const param of attached) {
			if (param.disposed) {
				continue;
			}
			const paramEntry = paramOverrides.get(param);
			if (!paramEntry) {
				continue;
			}
			if (paramEntry.count > 0) {
				if (param.overridden) {
					activeParamOverride = true;
				}
			} else {
				paramOverrides.delete(param);
				if (param.overridden) {
					restoreOverridableTarget(param, paramEntry.originalValue);
					restoredAttachedParam = true;
				}
			}
		}
	}
	if (activeParamOverride) {
		if (restoredAttachedParam) {
			zeroAudioParam(audioParam);
		}
	} else if (!restoredAttachedParam) {
		restoreAudioParam(audioParam, rawEntry.originalValue);
	}
}

/**
 * Restore the overridden state and previous value of a tracked signal connection.
 */
function restoreSignalConnection(connection: SignalConnection): void {
	const normalized = normalizeOverrideDestination(connection.destination);
	if (isAudioParam(normalized)) {
		releaseRawOverride(normalized);
	} else {
		const entry = paramOverrides.get(normalized);
		if (!entry || entry.count <= 0) {
			const transferred = transferredRawOverrides.get(normalized);
			if (transferred && transferred.count > 0) {
				transferred.count--;
				if (transferred.count <= 0) {
					transferredRawOverrides.delete(normalized);
				}
				releaseRawOverride(transferred.audioParam);
			}
			return;
		}
		entry.count--;
		if (entry.count > 0) {
			return;
		}
		if (normalized.disposed || !normalized.overridden) {
			paramOverrides.delete(normalized);
			return;
		}
		const nativeParam =
			normalized instanceof Param
				? normalized._getNativeParam()
				: undefined;
		if (nativeParam && rawOverrides.has(nativeParam)) {
			// Keep the zero-count entry and saved originalValue until the last
			// direct AudioParam override releases this backing AudioParam.
			return;
		}
		paramOverrides.delete(normalized);
		restoreOverridableTarget(normalized, entry.originalValue);
		if (nativeParam && hasActiveParamOverride(nativeParam, normalized)) {
			zeroAudioParam(nativeParam);
		}
	}
}

/**
 * Clear all tracked connections from a signal and restore any overridden destinations.
 */
export function clearConnectedSignals(signal: OutputNode): void {
	const connections = connectedSignals.get(signal);
	if (connections) {
		connectedSignals.delete(signal);
		for (let i = connections.length - 1; i >= 0; i--) {
			restoreSignalConnection(connections[i]);
		}
	}
}

/**
 * When connecting from a signal, it's necessary to zero out the node destination
 * node if that node is also a signal. If the destination is not 0, then the values
 * will be summed. This method insures that the output of the destination signal will
 * be the same as the source signal, making the destination signal a pass through node.
 * @param signal The output signal to connect from
 * @param destination the destination to connect to
 * @param outputNum the optional output number
 * @param inputNum the input number
 */
export function connectSignal(
	signal: OutputNode,
	destination: InputNode,
	outputNum?: number,
	inputNum?: number
): void {
	connect(signal, destination, outputNum, inputNum);
	if (isOverrideDestination(destination)) {
		let normalized = normalizeOverrideDestination(destination);
		let trackedDestination: OverrideDestination = destination;
		if (!isAudioParam(normalized) && normalized.disposed) {
			if (normalized instanceof Param && isAudioParam(normalized.input)) {
				normalized = normalized.input;
				trackedDestination = normalized;
			} else {
				return;
			}
		}
		const resolvedOutputNum = outputNum || 0;
		const resolvedInputNum = isAudioParamDestination(destination)
			? 0
			: inputNum || 0;

		if (isAudioParam(normalized)) {
			const existing = rawOverrides.get(normalized);
			if (!existing) {
				const activeParamOverride = hasActiveParamOverride(normalized);
				const attachedOriginalRaw =
					getAttachedParamOriginalRawValue(normalized);
				const originalValue = attachedOriginalRaw ?? normalized.value;
				const alreadyConnected = isAlreadyConnected(
					signal,
					destination,
					resolvedOutputNum,
					resolvedInputNum
				);
				try {
					// cancel changes
					normalized.cancelScheduledValues(0);
					// reset the value
					normalized.setValueAtTime(0, 0);
					rawOverrides.set(normalized, {
						count: 1,
						originalValue,
					});
				} catch (err) {
					const rollbackValue = activeParamOverride
						? 0
						: originalValue;
					try {
						normalized.setValueAtTime(rollbackValue, 0);
					} catch {
						// ignore restore errors during rollback
					}
					if (!alreadyConnected) {
						try {
							disconnect(
								signal,
								destination,
								outputNum,
								inputNum
							);
						} catch {
							// ignore disconnect errors during rollback
						}
					}
					throw err;
				}
				suppressAttachedParams(normalized);
			} else {
				existing.count++;
			}
		} else {
			const existing = paramOverrides.get(normalized);
			if (!existing) {
				const originalValue = normalized.value;
				const originalRawValue =
					normalized instanceof Param
						? normalized._getRawValue()
						: undefined;
				const zeroValue = getOverrideZeroValue(normalized);
				const alreadyConnected = isAlreadyConnected(
					signal,
					destination,
					resolvedOutputNum,
					resolvedInputNum
				);
				let cancelled = false;
				try {
					if (!canZeroOverridableTarget(normalized)) {
						// Trigger Param's RangeError before cancelling any scheduled events
						normalized.setValueAtTime(zeroValue, 0);
					}
					// cancel changes
					normalized.cancelScheduledValues(0);
					cancelled = true;
					// reset the value
					normalized.setValueAtTime(zeroValue, 0);
					// mark the value as overridden
					normalized.overridden = true;
					paramOverrides.set(normalized, {
						count: 1,
						originalValue,
						originalRawValue,
					});
				} catch (err) {
					if (cancelled) {
						try {
							normalized.setValueAtTime(originalValue, 0);
						} catch {
							// ignore restore errors during rollback
						}
					}
					if (normalized instanceof Param) {
						const nativeParam = normalized._getNativeParam();
						if (
							rawOverrides.has(nativeParam) ||
							hasActiveParamOverride(nativeParam, normalized)
						) {
							zeroAudioParam(nativeParam);
						}
					}
					if (!alreadyConnected) {
						try {
							disconnect(
								signal,
								destination,
								outputNum,
								inputNum
							);
						} catch {
							// ignore disconnect errors during rollback
						}
					}
					throw err;
				}
			} else {
				existing.count++;
			}
		}
		// store the connection
		if (!connectedSignals.has(signal)) {
			connectedSignals.set(signal, []);
		}
		connectedSignals.get(signal)?.push({
			destination: trackedDestination,
			outputNum: resolvedOutputNum,
			inputNum: resolvedInputNum,
		});
	}
}

/**
 * Disconnect a signal connection and restore the value of the destination if
 * it was a signal that was overridden by the connection.
 * @param signal
 * @param destination
 * @param outputNum
 * @param inputNum
 */
export function disconnectSignal(
	signal: OutputNode,
	destination?: InputNode,
	outputNum?: number,
	inputNum?: number
): void {
	let connectionsToRestore: SignalConnection[] | undefined;
	const overrideDestination = isOverrideDestination(destination)
		? destination
		: undefined;
	const normalizedOverride = overrideDestination
		? normalizeOverrideDestination(overrideDestination)
		: undefined;
	const isUntrackedDisposedTarget =
		normalizedOverride !== undefined &&
		!isAudioParam(normalizedOverride) &&
		normalizedOverride.disposed &&
		!(
			normalizedOverride instanceof Param &&
			isAudioParam(normalizedOverride.input)
		);
	if (connectedSignals.has(signal)) {
		let connections = connectedSignals.get(signal)!;

		if (destination !== undefined) {
			const targetNativeInput = getNativeInput(destination);
			const ignoreInputNum = isAudioParam(targetNativeInput);
			connections = connections.filter((conn) => {
				return (
					getNativeInput(conn.destination) === targetNativeInput &&
					(isUndef(outputNum) || conn.outputNum === outputNum) &&
					(ignoreInputNum ||
						isUndef(inputNum) ||
						conn.inputNum === inputNum)
				);
			});
		}

		if (connections.length) {
			connectionsToRestore = connections;
		} else if (
			(overrideDestination && !isUntrackedDisposedTarget) ||
			destination === undefined
		) {
			throw new Error("Not connected to destination node");
		}
	}
	try {
		disconnect(signal, destination, outputNum, inputNum);
	} finally {
		if (connectionsToRestore) {
			// restore the value in reverse order so duplicate connections restore the initial value
			for (let i = connectionsToRestore.length - 1; i >= 0; i--) {
				restoreSignalConnection(connectionsToRestore[i]);
			}
			// remove the connection from the stored array
			const current = connectedSignals.get(signal);
			if (current) {
				const remaining = current.filter(
					(conn) => !connectionsToRestore!.includes(conn)
				);
				if (remaining.length === 0) {
					connectedSignals.delete(signal);
				} else {
					connectedSignals.set(signal, remaining);
				}
			}
		}
	}
}
