import type { BaseToneOptions } from "../Tone.js";
import {
	isAudioBuffer,
	isAudioNode,
	isAudioParam,
} from "./AdvancedTypeCheck.js";
import { isDefined, isObject, isUndef } from "./TypeCheck.js";

/**
 * Some objects should not be merged
 */
function noCopy(key: string, arg: unknown): boolean {
	return (
		key === "value" ||
		isAudioParam(arg) ||
		isAudioNode(arg) ||
		isAudioBuffer(arg)
	);
}

function mergeProperty(
	target: Record<string, unknown>,
	key: string,
	val: unknown
): void {
	if (
		typeof val === "object" &&
		val !== null &&
		key !== "value" &&
		isObject(val) &&
		!noCopy(key, val)
	) {
		const existing = target[key];
		if (!existing) {
			const fresh: Record<string, unknown> = {};
			target[key] = fresh;
			mergeTwo(fresh, val as Record<string, unknown>);
		} else if (isObject(existing)) {
			mergeTwo(
				existing as Record<string, unknown>,
				val as Record<string, unknown>
			);
		}
	} else {
		target[key] = val;
	}
}

function mergeTwo(
	target: Record<string, unknown>,
	source: Record<string, unknown>
): void {
	for (const key in source) {
		mergeProperty(target, key, source[key]);
	}
}

export function deepMerge<T>(target: T): T;
export function deepMerge<T, U>(target: T, source1: U): T & U;
export function deepMerge<T, U, V>(
	target: T,
	source1: U,
	source2: V
): T & U & V;
export function deepMerge<T, U, V, W>(
	target: T,
	source1: U,
	source2: V,
	source3: W
): T & U & V & W;
/**
 * Recursively merge an object
 * @param target the object to merge into
 * @param sources the source objects to merge
 */
export function deepMerge(target: unknown, ...sources: unknown[]): unknown {
	if (sources.length && isObject(target)) {
		const targetRecord = target as Record<string, unknown>;
		for (let i = 0; i < sources.length; i++) {
			const source = sources[i];
			if (isObject(source)) {
				mergeTwo(targetRecord, source as Record<string, unknown>);
			}
		}
	}
	return target;
}

/**
 * Returns true if the two arrays have the same value for each of the elements
 */
export function deepEquals<T>(arrayA: T[], arrayB: T[]): boolean {
	return (
		arrayA.length === arrayB.length &&
		arrayA.every((element, index) => arrayB[index] === element)
	);
}

/**
 * Convert an args array into an object.
 * @internal
 */
export function optionsFromArguments<T extends object>(
	defaults: T,
	argsArray: IArguments,
	keys: Array<keyof T> = [],
	objKey?: keyof T
): T {
	const argLength = argsArray.length;
	if (argLength === 0) {
		return defaults;
	}
	const defaultsIsObj = isObject(defaults);
	const arg0: unknown = argsArray[0];
	if (argLength === 1 && !objKey) {
		if (defaultsIsObj) {
			const target = defaults as Record<string, unknown>;
			if (isObject(arg0)) {
				mergeTwo(target, arg0 as Record<string, unknown>);
			} else if (keys.length > 0 && isDefined(arg0)) {
				mergeProperty(target, String(keys[0]), arg0);
			}
		}
		return defaults;
	}
	let argOffset = 0;
	let skipKeyIndex = -1;
	// if the first argument is an object and has an object key
	if (objKey && isObject(arg0) && !Reflect.has(arg0, objKey)) {
		// if it's not part of the defaults
		let partOfDefaults = false;
		for (const key in arg0) {
			if (
				Object.prototype.hasOwnProperty.call(arg0, key) &&
				Reflect.has(defaults, key)
			) {
				partOfDefaults = true;
				break;
			}
		}
		if (!partOfDefaults) {
			if (defaultsIsObj) {
				mergeProperty(
					defaults as Record<string, unknown>,
					String(objKey),
					arg0
				);
			}
			skipKeyIndex = keys.indexOf(objKey);
			argOffset = 1;
		}
	}
	if (!defaultsIsObj) {
		return defaults;
	}
	const target = defaults as Record<string, unknown>;
	const remaining = argLength - argOffset;
	if (remaining === 1 && isObject(argsArray[argOffset])) {
		mergeTwo(target, argsArray[argOffset] as Record<string, unknown>);
	} else {
		const effectiveKeyLength =
			argOffset === 1 && skipKeyIndex === -1
				? Math.max(0, keys.length - 1)
				: keys.length;
		let argIndex = argOffset;
		for (let i = 0; i < effectiveKeyLength; i++) {
			if (i === skipKeyIndex) {
				continue;
			}
			if (argIndex >= argLength) {
				break;
			}
			const val: unknown = argsArray[argIndex++];
			if (isDefined(val)) {
				mergeProperty(target, String(keys[i]), val);
			}
		}
	}
	return defaults;
}

/**
 * Return this instances default values by calling Constructor.getDefaults()
 */
export function getDefaultsFromInstance<T>(instance: T): BaseToneOptions {
	type ToneClass = {
		constructor: ToneClass;
		getDefaults: () => BaseToneOptions;
	} & T;

	return (instance as ToneClass).constructor.getDefaults();
}

/**
 * Returns the fallback if the given object is undefined.
 * Take an array of arguments and return a formatted options object.
 * @internal
 */
export function defaultArg<T>(given: T, fallback: T): T {
	if (isUndef(given)) {
		return fallback;
	} else {
		return given;
	}
}

/**
 * Remove all of the properties belonging to omit from obj.
 */
export function omitFromObject<T extends object, O extends string[]>(
	obj: T,
	omit: O
): Omit<T, keyof O> {
	omit.forEach((prop) => {
		if (Reflect.has(obj, prop)) {
			delete obj[prop];
		}
	});
	return obj;
}
