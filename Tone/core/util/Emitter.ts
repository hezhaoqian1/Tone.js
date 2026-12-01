import { Tone } from "../Tone.js";
import { isUndef } from "./TypeCheck.js";

export interface EmitterEventObject {
	[event: string]: Array<(...args: any[]) => void>;
}

type EmitterCallback = EmitterEventObject[string][number];

interface ActiveEmit {
	event: string;
	listeners: Array<EmitterCallback | undefined>;
}

const ONCE_CALLBACKS = new WeakMap<EmitterCallback, EmitterCallback>();
const ACTIVE_EMITS = new WeakMap<object, Set<ActiveEmit>>();

function hasOwn(obj: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(obj, key);
}

function parseEvents(event: string): string[] {
	const trimmed = event.trim();
	return trimmed.length > 0 ? trimmed.split(/\s+/) : [];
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
		// split the event
		const events = parseEvents(event);
		events.forEach((eventName) => {
			if (isUndef(this._events)) {
				this._events = Object.create(null) as EmitterEventObject;
			}
			if (!hasOwn(this._events, eventName)) {
				this._events[eventName] = [];
			}
			this._events[eventName].push(callback);
		});
		return this;
	}

	/**
	 * Bind a callback which is only invoked once
	 * @param  event     The name of the event to listen for.
	 * @param  callback  The callback to invoke when the event is emitted
	 */
	once(event: EventType, callback: (...args: any[]) => void): this {
		if (parseEvents(event).length === 0) {
			return this;
		}
		const boundCallback = (...args: any[]) => {
			// remove the event before invoking so throwing or re-entrant callbacks do not re-fire
			this.off(event, boundCallback);
			// invoke the callback
			callback.apply(this, args);
		};
		ONCE_CALLBACKS.set(boundCallback, callback);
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
		if (isUndef(this._events)) {
			return this;
		}
		const events = parseEvents(event);
		const activeEmits = ACTIVE_EMITS.get(this);
		events.forEach((eventName) => {
			if (this._events && hasOwn(this._events, eventName)) {
				if (isUndef(callback)) {
					delete this._events[eventName];
					if (activeEmits) {
						activeEmits.forEach((active) => {
							if (active.event === eventName) {
								active.listeners.fill(undefined);
							}
						});
					}
				} else {
					const eventList = this._events[eventName];
					for (let i = eventList.length - 1; i >= 0; i--) {
						if (
							eventList[i] === callback ||
							ONCE_CALLBACKS.get(eventList[i]) === callback
						) {
							eventList.splice(i, 1);
						}
					}
					if (eventList.length === 0) {
						delete this._events[eventName];
					}
					if (activeEmits) {
						activeEmits.forEach((active) => {
							if (active.event === eventName) {
								for (
									let i = 0;
									i < active.listeners.length;
									i++
								) {
									const listener = active.listeners[i];
									if (
										listener &&
										(listener === callback ||
											ONCE_CALLBACKS.get(listener) ===
												callback)
									) {
										active.listeners[i] = undefined;
									}
								}
							}
						});
					}
				}
			}
		});
		return this;
	}

	/**
	 * Invoke all of the callbacks bound to the event
	 * with any arguments passed in.
	 * @param  event  The name of the event.
	 * @param args The arguments to pass to the functions listening.
	 */
	emit(event: EventType, ...args: any[]): this {
		if (this._events && hasOwn(this._events, event)) {
			const currentListeners = this._events[event];
			if (currentListeners.length === 0) {
				return this;
			}
			const activeEmit: ActiveEmit = {
				event,
				listeners: currentListeners.slice(0),
			};
			let activeEmits = ACTIVE_EMITS.get(this);
			if (!activeEmits) {
				activeEmits = new Set();
				ACTIVE_EMITS.set(this, activeEmits);
			}
			activeEmits.add(activeEmit);
			try {
				for (let i = 0; i < activeEmit.listeners.length; i++) {
					const listener = activeEmit.listeners[i];
					if (listener) {
						listener.apply(this, args);
					}
				}
			} finally {
				activeEmits.delete(activeEmit);
				if (activeEmits.size === 0) {
					ACTIVE_EMITS.delete(this);
				}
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
		const activeEmits = ACTIVE_EMITS.get(this);
		if (activeEmits) {
			activeEmits.forEach((active) => {
				active.listeners.fill(undefined);
			});
		}
		return this;
	}
}
