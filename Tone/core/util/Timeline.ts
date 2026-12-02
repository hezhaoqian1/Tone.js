import { Tone } from "../Tone.js";
import { Seconds } from "../type/Units.js";
import { assert } from "./Debug.js";
import { optionsFromArguments } from "./Defaults.js";
import { EQ, GT, GTE, LT } from "./Math.js";

type TimelineSearchParam = "ticks" | "time";

/**
 * The options object for Timeline
 */
interface TimelineOptions {
	memory: number;
	increasing: boolean;
}

/**
 * An event must have a time number
 */
export interface TimelineEvent {
	time: number;
}

/**
 * A Timeline class for scheduling and maintaining state
 * along a timeline. All events must have a "time" property.
 * Internally, events are stored in time order for fast
 * retrieval.
 * @internal
 */
export class Timeline<GenericEvent extends TimelineEvent> extends Tone {
	readonly name: string = "Timeline";

	/**
	 * The memory of the timeline, i.e.
	 * how many events in the past it will retain
	 */
	memory: number;

	/**
	 * The array of scheduled timeline events
	 */
	protected _timeline: GenericEvent[] = [];

	/**
	 * The logical start offset into `_timeline` for amortized O(1) head removal.
	 */
	protected _head = 0;

	/**
	 * Copy-on-write flag set while an active multi-element `_iterate` holds a
	 * reference to `_timeline`.
	 */
	private _cow = false;

	/**
	 * If the time value must always be greater than or equal to the last
	 * element on the list.
	 */
	increasing: boolean;

	/**
	 * @param memory The number of previous events that are retained.
	 */
	constructor(memory?: number);
	constructor(options?: Partial<TimelineOptions>);
	constructor() {
		super();
		const options = optionsFromArguments(
			Timeline.getDefaults(),
			arguments,
			["memory"]
		);

		this.memory = options.memory;
		this.increasing = options.increasing;
	}

	static getDefaults(): TimelineOptions {
		return {
			memory: Infinity,
			increasing: false,
		};
	}

	/**
	 * The number of items in the timeline.
	 */
	get length(): number {
		return this._timeline.length - this._head;
	}

	/**
	 * Detach the backing array before in-place modification when an active
	 * multi-element iteration holds a reference to it.
	 */
	private _detachIfShared(): void {
		if (this._cow) {
			this._timeline = this._timeline.slice(this._head);
			this._head = 0;
			this._cow = false;
		}
	}

	/**
	 * Reclaim dead prefix slots when empty or when the head offset reaches
	 * at least half of the backing array.
	 */
	private _maybeCompact(): void {
		if (this._head === this._timeline.length) {
			this._timeline.length = 0;
			this._head = 0;
		} else if (
			this._head >= 64 &&
			this._head * 2 >= this._timeline.length
		) {
			this._timeline = this._timeline.slice(this._head);
			this._head = 0;
		}
	}

	/**
	 * Insert an event object onto the timeline. Events must have a "time" attribute.
	 * @param event  The event object to insert into the timeline.
	 */
	add(event: GenericEvent): this {
		// the event needs to have a time attribute
		assert(
			Reflect.has(event, "time"),
			"Timeline: events must have a time attribute"
		);
		event.time = event.time.valueOf();
		if (this.increasing && this.length) {
			const lastValue = this._timeline[this._timeline.length - 1];
			assert(
				GTE(event.time, lastValue.time),
				"The time must be greater than or equal to the last scheduled time"
			);
			this._detachIfShared();
			this._timeline.push(event);
		} else if (
			this.length === 0 ||
			this._timeline[this._timeline.length - 1].time <= event.time
		) {
			this._detachIfShared();
			this._timeline.push(event);
		} else {
			const index = this._search(event.time);
			this._detachIfShared();
			if (index === -1 && this._head > 0) {
				this._timeline[--this._head] = event;
			} else {
				this._timeline.splice(this._head + index + 1, 0, event);
			}
		}
		// if the length is more than the memory, remove the previous ones
		if (this.length > this.memory) {
			const diff = Math.min(
				Math.floor(this.length - this.memory),
				this.length
			);
			if (diff > 0) {
				const slots = this._timeline as Array<GenericEvent | undefined>;
				const newHead = this._head + diff;
				for (let i = this._head; i < newHead; i++) {
					slots[i] = undefined;
				}
				this._head = newHead;
				this._maybeCompact();
			}
		}
		return this;
	}

	/**
	 * Remove an event from the timeline.
	 * @param  {Object}  event  The event object to remove from the list.
	 * @returns {Timeline} this
	 */
	remove(event: GenericEvent): this {
		const index = this._indexOf(event);
		if (index !== -1) {
			this._detachIfShared();
			const len = this.length;
			if (index === 0) {
				(this._timeline as Array<GenericEvent | undefined>)[
					this._head
				] = undefined;
				this._head++;
				this._maybeCompact();
			} else if (index === len - 1) {
				this._timeline.pop();
				this._maybeCompact();
			} else {
				this._timeline.splice(this._head + index, 1);
				this._maybeCompact();
			}
		}
		return this;
	}

	/**
	 * Get the nearest event whose time is less than or equal to the given time.
	 * @param  time  The time to query.
	 */
	get(
		time: number,
		param: TimelineSearchParam = "time"
	): GenericEvent | null {
		const index = this._search(time, param);
		if (index !== -1) {
			return this._timeline[this._head + index];
		} else {
			return null;
		}
	}

	/**
	 * Search for the logical index of the nearest event whose comparator value
	 * is less than or equal to the given time, or `-1` if none exists.
	 * @internal
	 */
	searchIndex(time: number, param: TimelineSearchParam = "time"): number {
		return this._search(time, param);
	}

	/**
	 * Return the event at the given logical index, or `null` if out of bounds.
	 * @internal
	 */
	getAt(index: number): GenericEvent | null {
		if (index >= 0 && index < this.length) {
			return this._timeline[this._head + index];
		}
		return null;
	}

	/**
	 * Return the first event in the timeline without removing it
	 * @returns {Object} The first event object
	 * @deprecated
	 */
	peek(): GenericEvent | undefined {
		if (this.length > 0) {
			return this._timeline[this._head];
		}
		return undefined;
	}

	/**
	 * Return the first event in the timeline and remove it
	 * @deprecated
	 */
	shift(): GenericEvent | undefined {
		if (this.length === 0) {
			return undefined;
		}
		this._detachIfShared();
		const slots = this._timeline as Array<GenericEvent | undefined>;
		const event = this._timeline[this._head];
		slots[this._head] = undefined;
		this._head++;
		this._maybeCompact();
		return event;
	}

	/**
	 * Get the event which is scheduled after the given time.
	 * @param  time  The time to query.
	 */
	getAfter(
		time: number,
		param: TimelineSearchParam = "time"
	): GenericEvent | null {
		const index = this._search(time, param);
		if (index + 1 < this.length) {
			return this._timeline[this._head + index + 1];
		} else {
			return null;
		}
	}

	/**
	 * Get the event before the event at the given time.
	 * @param  time  The time to query.
	 */
	getBefore(time: number): GenericEvent | null {
		const len = this.length;
		// if it's after the last item, return the last item
		if (len > 0 && this._timeline[this._timeline.length - 1].time < time) {
			return this._timeline[this._timeline.length - 1];
		}
		const index = this._search(time);
		if (index - 1 >= 0) {
			return this._timeline[this._head + index - 1];
		} else {
			return null;
		}
	}

	/**
	 * Cancel events at and after the given time
	 * @param  after  The time to query.
	 */
	cancel(after: number): this {
		const len = this.length;
		if (len > 1) {
			let index = this._search(after);
			let keepCount: number;
			if (index >= 0) {
				if (EQ(this._timeline[this._head + index].time, after)) {
					// get the first item with that time
					for (let i = index - 1; i >= 0; i--) {
						if (EQ(this._timeline[this._head + i].time, after)) {
							index = i;
						} else {
							break;
						}
					}
					keepCount = index;
				} else {
					keepCount = index + 1;
				}
			} else {
				keepCount = 0;
			}
			if (keepCount < len) {
				if (keepCount === 0) {
					if (this._cow) {
						this._timeline = [];
						this._head = 0;
						this._cow = false;
					} else {
						this._timeline.length = 0;
						this._head = 0;
					}
				} else if (this._cow) {
					this._timeline = this._timeline.slice(
						this._head,
						this._head + keepCount
					);
					this._head = 0;
					this._cow = false;
				} else {
					this._timeline.length = this._head + keepCount;
					this._maybeCompact();
				}
			}
		} else if (len === 1) {
			// the first item's time
			if (GTE(this._timeline[this._head].time, after)) {
				if (this._cow) {
					this._timeline = [];
					this._head = 0;
					this._cow = false;
				} else {
					this._timeline.length = 0;
					this._head = 0;
				}
			}
		}
		return this;
	}

	/**
	 * Cancel events before or equal to the given time.
	 * @param  time  The time to cancel before.
	 */
	cancelBefore(time: number): this {
		const index = this._search(time);
		if (index >= 0) {
			const removeCount = index + 1;
			if (this._cow) {
				this._timeline =
					removeCount === this.length
						? []
						: this._timeline.slice(this._head + removeCount);
				this._head = 0;
				this._cow = false;
			} else {
				const newHead = this._head + removeCount;
				if (newHead === this._timeline.length) {
					this._timeline.length = 0;
					this._head = 0;
				} else {
					const slots = this._timeline as Array<
						GenericEvent | undefined
					>;
					for (let i = this._head; i < newHead; i++) {
						slots[i] = undefined;
					}
					this._head = newHead;
					this._maybeCompact();
				}
			}
		}
		return this;
	}

	/**
	 * Returns the previous event if there is one. null otherwise
	 * @param  event The event to find the previous one of
	 * @return The event right before the given event
	 */
	previousEvent(event: GenericEvent): GenericEvent | null {
		const index = this._indexOf(event);
		if (index > 0) {
			return this._timeline[this._head + index - 1];
		} else {
			return null;
		}
	}

	/**
	 * Return the logical index of the given event in the timeline. -1 if it is not found.
	 */
	private _indexOf(event: GenericEvent): number {
		const head = this._head;
		const backingLength = this._timeline.length;
		if (head === backingLength) {
			return -1;
		}
		if (this._timeline[head] === event) {
			return 0;
		}
		// Use _search since internally implemented with binary search.
		const index = this._search(event.time);
		if (index !== -1) {
			// There may be multiple events within EPSILON of the same time, so find
			// the exact event by scanning forward and backward across the cluster.
			const physicalIndex = head + index;
			for (let i = physicalIndex; i < backingLength; i++) {
				if (this._timeline[i] === event) {
					return i - head;
				} else if (!EQ(this._timeline[i].time, event.time)) {
					break;
				}
			}
			for (let j = physicalIndex - 1; j >= head; j--) {
				if (this._timeline[j] === event) {
					return j - head;
				} else if (!EQ(this._timeline[j].time, event.time)) {
					break;
				}
			}
		}
		// Fallback for chained sub-EPSILON insertions where events span > EPSILON
		const fallbackIndex = this._timeline.indexOf(event, head);
		return fallbackIndex === -1 ? -1 : fallbackIndex - head;
	}

	/**
	 * Does a binary search on the timeline array and returns the
	 * nearest logical event index whose time is before or equal to the given time.
	 * If a time is searched before the first index in the timeline, -1 is returned.
	 * If the time is after the end, the index of the last item is returned.
	 */
	protected _search(
		time: number,
		param: TimelineSearchParam = "time"
	): number {
		const head = this._head;
		const backingLength = this._timeline.length;
		if (head === backingLength) {
			return -1;
		}
		if (this._timeline[backingLength - 1][param] <= time) {
			return backingLength - 1 - head;
		}
		let beginning = head;
		let end = backingLength;
		while (beginning < end) {
			// calculate the midpoint for roughly equal partition
			let midPoint = Math.floor(beginning + (end - beginning) / 2);
			const event = this._timeline[midPoint];
			const nextEvent = this._timeline[midPoint + 1];
			if (EQ(event[param], time)) {
				// choose the last one that has the same time
				for (let i = midPoint + 1; i < backingLength; i++) {
					const testEvent = this._timeline[i];
					if (EQ(testEvent[param], time)) {
						midPoint = i;
					} else {
						break;
					}
				}
				return midPoint - head;
			} else if (LT(event[param], time) && GT(nextEvent[param], time)) {
				return midPoint - head;
			} else if (GT(event[param], time)) {
				// search lower
				end = midPoint;
			} else {
				// search upper
				beginning = midPoint + 1;
			}
		}
		return -1;
	}

	/**
	 * Internal iterator. Uses copy-on-write on multi-element ranges so
	 * mutating the timeline inside callbacks does not disturb iteration
	 * while read-only iterations allocate nothing.
	 */
	private _iterate(
		callback: (event: GenericEvent) => void,
		lowerBound = 0,
		upperBound = this.length - 1
	): void {
		if (lowerBound > upperBound) {
			return;
		}
		if (lowerBound === upperBound) {
			callback(this._timeline[this._head + lowerBound]);
			return;
		}
		const list = this._timeline;
		const start = this._head + lowerBound;
		const end = this._head + upperBound;
		const previousCow = this._cow;
		this._cow = true;
		try {
			for (let i = start; i <= end; i++) {
				callback(list[i]);
			}
		} finally {
			if (this._timeline === list) {
				this._cow = previousCow;
			}
		}
	}

	/**
	 * Iterate over everything in the array
	 * @param  callback The callback to invoke with every item
	 */
	forEach(callback: (event: GenericEvent) => void): this {
		this._iterate(callback);
		return this;
	}

	/**
	 * Iterate over everything in the array at or before the given time.
	 * @param  time The time to check if items are before
	 * @param  callback The callback to invoke with every item
	 */
	forEachBefore(
		time: Seconds,
		callback: (event: GenericEvent) => void
	): this {
		// iterate over the items in reverse so that removing an item doesn't break things
		const upperBound = this._search(time);
		if (upperBound !== -1) {
			this._iterate(callback, 0, upperBound);
		}
		return this;
	}

	/**
	 * Iterate over everything in the array after the given time.
	 * @param  time The time to check if items are before
	 * @param  callback The callback to invoke with every item
	 */
	forEachAfter(time: Seconds, callback: (event: GenericEvent) => void): this {
		// iterate over the items in reverse so that removing an item doesn't break things
		const lowerBound = this._search(time);
		this._iterate(callback, lowerBound + 1);
		return this;
	}

	/**
	 * Iterate over everything in the array between the startTime and endTime.
	 * The time range is inclusive of the startTime, but exclusive of the endTime.
	 * range = [startTime, endTime).
	 * @param  startTime The time to check if items are before
	 * @param  endTime The end of the test interval.
	 * @param  callback The callback to invoke with every item
	 */
	forEachBetween(
		startTime: number,
		endTime: number,
		callback: (event: GenericEvent) => void
	): this {
		// _search compares times with an epsilon, so do the same here
		let lowerBound = this._search(startTime);
		let upperBound = this._search(endTime);
		const head = this._head;
		if (lowerBound === -1) {
			// every event is after the start time
			lowerBound = 0;
		} else if (EQ(this._timeline[head + lowerBound].time, startTime)) {
			// _search returns the last event at the start time,
			// include every event at the start time
			while (
				lowerBound > 0 &&
				EQ(this._timeline[head + lowerBound - 1].time, startTime)
			) {
				lowerBound -= 1;
			}
		} else {
			lowerBound += 1;
		}
		// exclusive of the end time
		while (
			upperBound >= 0 &&
			EQ(this._timeline[head + upperBound].time, endTime)
		) {
			upperBound -= 1;
		}
		this._iterate(callback, lowerBound, upperBound);
		return this;
	}

	/**
	 * Iterate over everything in the array at or after the given time. Similar to
	 * forEachAfter, but includes the item(s) at the given time.
	 * @param  time The time to check if items are before
	 * @param  callback The callback to invoke with every item
	 */
	forEachFrom(time: number, callback: (event: GenericEvent) => void): this {
		// iterate over the items in reverse so that removing an item doesn't break things
		let lowerBound = this._search(time);
		const head = this._head;
		// work backwards until the event time is less than time
		while (
			lowerBound >= 0 &&
			GTE(this._timeline[head + lowerBound].time, time)
		) {
			lowerBound--;
		}
		this._iterate(callback, lowerBound + 1);
		return this;
	}

	/**
	 * Iterate over everything in the array at the given time
	 * @param  time The time to check if items are before
	 * @param  callback The callback to invoke with every item
	 */
	forEachAtTime(time: number, callback: (event: GenericEvent) => void): this {
		// iterate over the items in reverse so that removing an item doesn't break things
		const upperBound = this._search(time);
		const head = this._head;
		if (
			upperBound !== -1 &&
			EQ(this._timeline[head + upperBound].time, time)
		) {
			let lowerBound = upperBound;
			for (let i = upperBound - 1; i >= 0; i--) {
				if (EQ(this._timeline[head + i].time, time)) {
					lowerBound = i;
				} else {
					break;
				}
			}
			this._iterate(callback, lowerBound, upperBound);
		}
		return this;
	}

	/**
	 * Clean up.
	 */
	dispose(): this {
		super.dispose();
		this._timeline = [];
		this._head = 0;
		this._cow = false;
		return this;
	}
}
