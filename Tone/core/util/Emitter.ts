import { Tone } from "../Tone.js";

export interface EmitterEventObject {
	[event: string]: Array<(...args: any[]) => void>;
}

type EmitterCallback = EmitterEventObject[string][number];

interface ActiveEmitFrame {
	emitter: object | undefined;
	event: string;
	listeners: Array<EmitterCallback | undefined>;
	length: number;
	index: number;
	detached: boolean;
}

const ONCE_CALLBACKS = new WeakMap<EmitterCallback, EmitterCallback>();
const ONCE_ORIGINALS = new WeakSet<EmitterCallback>();
let hasAnyOnce = false;

const EMPTY_LISTENERS: Array<EmitterCallback | undefined> = [];
const MAX_POOLED_FRAMES = 16;
const activeEmitStack: ActiveEmitFrame[] = [];
let activeEmitDepth = 0;

const WHITESPACE_RE = /\s/;

function hasWhitespace(str: string): boolean {
	for (let i = 0; i < str.length; i++) {
		const code = str.charCodeAt(i);
		if (code <= 32) {
			if (code === 32 || (code >= 9 && code <= 13)) {
				return true;
			}
		} else if (code >= 160) {
			return WHITESPACE_RE.test(str);
		}
	}
	return false;
}

function parseEvents(event: string): string[] {
	const trimmed = event.trim();
	return trimmed.length > 0 ? trimmed.split(/\s+/) : [];
}

function addListener(
	events: EmitterEventObject,
	eventName: string,
	callback: EmitterCallback
): void {
	const list = events[eventName];
	if (list === undefined) {
		events[eventName] = [callback];
	} else {
		list.push(callback);
	}
}

function clearActiveEmits(emitter: object, eventName?: string): void {
	for (let k = 0; k < activeEmitDepth; k++) {
		const frame = activeEmitStack[k];
		if (
			frame.emitter === emitter &&
			(eventName === undefined || frame.event === eventName)
		) {
			frame.length = 0;
			frame.listeners = EMPTY_LISTENERS;
			frame.detached = true;
		}
	}
}

function suppressEventEmits(
	emitter: object,
	eventName: string,
	eventList: EmitterCallback[],
	callback: EmitterCallback,
	checkOnce: boolean
): void {
	for (let k = 0; k < activeEmitDepth; k++) {
		const frame = activeEmitStack[k];
		if (frame.emitter === emitter && frame.event === eventName) {
			const nextIndex = frame.index + 1;
			if (nextIndex >= frame.length) {
				frame.length = 0;
				frame.listeners = EMPTY_LISTENERS;
				frame.detached = true;
				continue;
			}
			if (!frame.detached) {
				frame.listeners = eventList.slice(0, frame.length);
				frame.detached = true;
			}
			const snapshot = frame.listeners;
			if (!checkOnce) {
				let matchIndex = snapshot.indexOf(callback, nextIndex);
				while (matchIndex !== -1) {
					snapshot[matchIndex] = undefined;
					matchIndex = snapshot.indexOf(callback, matchIndex + 1);
				}
			} else {
				for (let j = nextIndex; j < frame.length; j++) {
					const listener = snapshot[j];
					if (
						listener !== undefined &&
						(listener === callback ||
							ONCE_CALLBACKS.get(listener) === callback)
					) {
						snapshot[j] = undefined;
					}
				}
			}
		}
	}
}

function removeListener(
	emitter: object,
	events: EmitterEventObject,
	eventName: string,
	callback: EmitterCallback | undefined,
	checkOnce: boolean
): void {
	const eventList = events[eventName];
	if (eventList === undefined) {
		return;
	}
	if (callback === undefined) {
		delete events[eventName];
		if (activeEmitDepth > 0) {
			clearActiveEmits(emitter, eventName);
		}
		return;
	}
	const len = eventList.length;
	let firstIndex = -1;
	if (!checkOnce) {
		if (len === 1) {
			if (eventList[0] !== callback) {
				return;
			}
			firstIndex = 0;
		} else {
			firstIndex = eventList.indexOf(callback);
			if (firstIndex === -1) {
				return;
			}
		}
	} else {
		for (let i = 0; i < len; i++) {
			const item = eventList[i];
			if (item === callback || ONCE_CALLBACKS.get(item) === callback) {
				firstIndex = i;
				break;
			}
		}
		if (firstIndex === -1) {
			return;
		}
	}
	if (activeEmitDepth > 0) {
		suppressEventEmits(emitter, eventName, eventList, callback, checkOnce);
	}
	if (len === 1) {
		delete events[eventName];
		return;
	}
	if (firstIndex === len - 1) {
		eventList.pop();
		return;
	}
	if (!checkOnce) {
		if (eventList.indexOf(callback, firstIndex + 1) === -1) {
			eventList.splice(firstIndex, 1);
			return;
		}
		let write = firstIndex;
		for (let read = firstIndex + 1; read < len; read++) {
			const item = eventList[read];
			if (item !== callback) {
				eventList[write++] = item;
			}
		}
		if (write === 0) {
			delete events[eventName];
		} else {
			eventList.length = write;
		}
	} else {
		let write = firstIndex;
		for (let read = firstIndex + 1; read < len; read++) {
			const item = eventList[read];
			if (item !== callback && ONCE_CALLBACKS.get(item) !== callback) {
				eventList[write++] = item;
			}
		}
		if (write === 0) {
			delete events[eventName];
		} else {
			eventList.length = write;
		}
	}
}

/**
 * Emitter gives classes which extend it
 * the ability to listen for and emit events.
 * Inspiration and reference from Jerome Etienne's [MicroEvent](https://github.com/jeromeetienne/microevent.js).
 * MIT (c) 2011 Jerome Etienne.
 */
export class Emitter<EventType extends string = string> extends Tone {
	readonly name: string = "Emitter";

	/**
	 * Private container for the events
	 */
	private _events?: EmitterEventObject;

	/**
	 * Bind a callback to a specific event.
	 * @param  event     The name of the event to listen for.
	 * @param  callback  The callback to invoke when the event is emitted
	 */
	on(event: EventType, callback: (...args: any[]) => void): this {
		if (event.length === 0) {
			return this;
		}
		if (!hasWhitespace(event)) {
			let events = this._events;
			if (events === undefined) {
				events = Object.create(null) as EmitterEventObject;
				this._events = events;
			}
			addListener(events, event, callback);
			return this;
		}
		// split the event
		const eventNames = parseEvents(event);
		if (eventNames.length === 0) {
			return this;
		}
		let events = this._events;
		if (events === undefined) {
			events = Object.create(null) as EmitterEventObject;
			this._events = events;
		}
		for (let i = 0; i < eventNames.length; i++) {
			addListener(events, eventNames[i], callback);
		}
		return this;
	}

	/**
	 * Bind a callback which is only invoked once
	 * @param  event     The name of the event to listen for.
	 * @param  callback  The callback to invoke when the event is emitted
	 */
	once(event: EventType, callback: (...args: any[]) => void): this {
		if (
			event.length === 0 ||
			(hasWhitespace(event) && parseEvents(event).length === 0)
		) {
			return this;
		}
		const boundCallback = (...args: unknown[]) => {
			// remove the event before invoking so throwing or re-entrant callbacks do not re-fire
			this.off(event, boundCallback);
			// invoke the callback
			callback.apply(this, args);
		};
		ONCE_CALLBACKS.set(boundCallback, callback);
		ONCE_ORIGINALS.add(callback);
		hasAnyOnce = true;
		this.on(event, boundCallback);
		return this;
	}

	/**
	 * Remove the event listener.
	 * @param  event     The event to stop listening to.
	 * @param  callback  The callback which was bound to the event with Emitter.on.
	 *                   If no callback is given, all callbacks events are removed.
	 */
	off(event: EventType, callback?: (...args: any[]) => void): this {
		const events = this._events;
		if (events === undefined || event.length === 0) {
			return this;
		}
		const checkOnce =
			callback !== undefined &&
			hasAnyOnce &&
			ONCE_ORIGINALS.has(callback);
		if (!hasWhitespace(event)) {
			removeListener(this, events, event, callback, checkOnce);
			return this;
		}
		const eventNames = parseEvents(event);
		for (let i = 0; i < eventNames.length; i++) {
			removeListener(this, events, eventNames[i], callback, checkOnce);
		}
		return this;
	}

	/**
	 * Invoke all of the callbacks bound to the event
	 * with any arguments passed in.
	 * @param  event  The name of the event.
	 * @param args The arguments to pass to the functions listening.
	 */
	emit(event: EventType, ...args: unknown[]): this;
	emit(event: EventType): this {
		const events = this._events;
		if (events === undefined) {
			return this;
		}
		const currentListeners = events[event];
		if (currentListeners === undefined) {
			return this;
		}
		const len = currentListeners.length;
		if (len === 0) {
			return this;
		}
		const argCount = arguments.length;
		if (len === 1) {
			const listener = currentListeners[0];
			if (argCount === 1) {
				listener.call(this);
			} else if (argCount === 2) {
				listener.call(this, arguments[1]);
			} else if (argCount === 3) {
				listener.call(this, arguments[1], arguments[2]);
			} else if (argCount === 4) {
				listener.call(this, arguments[1], arguments[2], arguments[3]);
			} else {
				const rest = new Array<unknown>(argCount - 1);
				for (let a = 1; a < argCount; a++) {
					rest[a - 1] = arguments[a];
				}
				listener.apply(this, rest);
			}
			return this;
		}
		const depth = activeEmitDepth;
		let frame = activeEmitStack[depth];
		if (frame === undefined) {
			frame = {
				emitter: undefined,
				event: "",
				listeners: EMPTY_LISTENERS,
				length: 0,
				index: 0,
				detached: false,
			};
			activeEmitStack[depth] = frame;
		}
		frame.emitter = this;
		frame.event = event;
		frame.listeners = currentListeners;
		frame.length = len;
		frame.index = 0;
		frame.detached = false;
		activeEmitDepth = depth + 1;
		try {
			if (argCount === 1) {
				for (let i = 0; i < frame.length; i++) {
					const listener = frame.listeners[i];
					if (listener !== undefined) {
						frame.index = i;
						listener.call(this);
					}
				}
			} else if (argCount === 2) {
				const arg0 = arguments[1];
				for (let i = 0; i < frame.length; i++) {
					const listener = frame.listeners[i];
					if (listener !== undefined) {
						frame.index = i;
						listener.call(this, arg0);
					}
				}
			} else if (argCount === 3) {
				const arg0 = arguments[1];
				const arg1 = arguments[2];
				for (let i = 0; i < frame.length; i++) {
					const listener = frame.listeners[i];
					if (listener !== undefined) {
						frame.index = i;
						listener.call(this, arg0, arg1);
					}
				}
			} else if (argCount === 4) {
				const arg0 = arguments[1];
				const arg1 = arguments[2];
				const arg2 = arguments[3];
				for (let i = 0; i < frame.length; i++) {
					const listener = frame.listeners[i];
					if (listener !== undefined) {
						frame.index = i;
						listener.call(this, arg0, arg1, arg2);
					}
				}
			} else {
				const rest = new Array<unknown>(argCount - 1);
				for (let a = 1; a < argCount; a++) {
					rest[a - 1] = arguments[a];
				}
				for (let i = 0; i < frame.length; i++) {
					const listener = frame.listeners[i];
					if (listener !== undefined) {
						frame.index = i;
						listener.apply(this, rest);
					}
				}
			}
		} finally {
			frame.emitter = undefined;
			frame.event = "";
			frame.listeners = EMPTY_LISTENERS;
			frame.length = 0;
			frame.index = 0;
			frame.detached = false;
			activeEmitDepth = depth;
			if (depth === 0 && activeEmitStack.length > MAX_POOLED_FRAMES) {
				activeEmitStack.length = MAX_POOLED_FRAMES;
			}
		}
		return this;
	}

	/**
	 * Add Emitter functions (on/off/emit) to the object
	 */
	static mixin(constr: any): void {
		// instance._events = {};
		["on", "once", "off", "emit"].forEach((name) => {
			const property = Object.getOwnPropertyDescriptor(
				Emitter.prototype,
				name
			) as PropertyDescriptor;
			Object.defineProperty(constr.prototype, name, property);
		});
	}

	/**
	 * Clean up
	 */
	dispose(): this {
		super.dispose();
		this._events = undefined;
		if (activeEmitDepth > 0) {
			clearActiveEmits(this);
		}
		return this;
	}
}
