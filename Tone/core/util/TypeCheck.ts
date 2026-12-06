import { Note } from "../type/Units.js";

/**
 * Test if the arg is undefined
 */
export function isUndef(arg: unknown): arg is undefined {
	return arg === undefined;
}

/**
 * Test if the arg is not undefined
 */
export function isDefined<T>(arg: T | undefined): arg is T {
	return arg !== undefined;
}

/**
 * Test if the arg is a function
 */
export function isFunction(arg: unknown): arg is (a: any) => any {
	return typeof arg === "function";
}

/**
 * Test if the argument is a number.
 */
export function isNumber(arg: unknown): arg is number {
	return typeof arg === "number";
}

/**
 * Test if the given argument is an object literal (i.e. `{}`);
 */
export function isObject(arg: unknown): arg is object {
	if (typeof arg !== "object" || arg === null) {
		return false;
	}
	if (arg.constructor !== Object) {
		return false;
	}
	if (
		Object.getPrototypeOf(arg) === Object.prototype &&
		!(Symbol.toStringTag in arg) &&
		!("callee" in arg) &&
		!Array.isArray(arg)
	) {
		return true;
	}
	return Object.prototype.toString.call(arg) === "[object Object]";
}

/**
 * Test if the argument is a boolean.
 */
export function isBoolean(arg: unknown): arg is boolean {
	return typeof arg === "boolean";
}

/**
 * Test if the argument is an Array
 */
export function isArray(arg: unknown): arg is any[] {
	return Array.isArray(arg);
}

/**
 * Test if the argument is a string.
 */
export function isString(arg: unknown): arg is string {
	return typeof arg === "string";
}

/**
 * Test if the argument is in the form of a note in scientific pitch notation.
 * e.g. "C4"
 */
export function isNote(arg: unknown): arg is Note {
	return isString(arg) && /^([a-g]{1}(?:b|#|x|bb)?)(-?[0-9]+)/i.test(arg);
}
