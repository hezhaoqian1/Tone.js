import "./Destination.js";
import "./Listener.js";

import { getContext, setContext } from "../Global.js";
import { Seconds } from "../type/Units.js";
import type { BaseContext } from "./BaseContext.js";
import { OfflineContext } from "./OfflineContext.js";
import { ToneAudioBuffer } from "./ToneAudioBuffer.js";

interface OfflineContextFrame {
	context: OfflineContext;
	previous: BaseContext;
}

const activeOfflineFrames: OfflineContextFrame[] = [];

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
	return (
		value !== null &&
		(typeof value === "object" || typeof value === "function") &&
		typeof (value as PromiseLike<unknown>).then === "function"
	);
}

function pushOfflineContext(context: OfflineContext): OfflineContextFrame {
	const previous = getContext();
	const frame: OfflineContextFrame = { context, previous };
	activeOfflineFrames.push(frame);
	setContext(context);
	return frame;
}

function popOfflineContext(frame: OfflineContextFrame): void {
	const idx = activeOfflineFrames.lastIndexOf(frame);
	if (idx === -1) {
		return;
	}
	activeOfflineFrames.splice(idx, 1);
	for (let i = idx; i < activeOfflineFrames.length; i++) {
		if (activeOfflineFrames[i].previous === frame.context) {
			activeOfflineFrames[i].previous = frame.previous;
		}
	}
	if (getContext() === frame.context) {
		setContext(frame.previous);
	}
}

/**
 * Generate a buffer by rendering all of the Tone.js code within the callback using the OfflineAudioContext.
 * The OfflineAudioContext is capable of rendering much faster than real time in many cases.
 * The callback function also passes in an offline instance of {@link Context} which can be used
 * to schedule events along the Transport.
 * @param  callback  All Tone.js nodes which are created and scheduled within this callback are recorded into the output Buffer.
 * @param  duration     the amount of time to record for.
 * @return  The promise which is invoked with the ToneAudioBuffer of the recorded output.
 * @example
 * // render 2 seconds of the oscillator
 * Tone.Offline(() => {
 * 	// only nodes created in this callback will be recorded
 * 	const oscillator = new Tone.Oscillator().toDestination().start(0);
 * }, 2).then((buffer) => {
 * 	// do something with the output buffer
 * 	console.log(buffer);
 * });
 * @example
 * // can also schedule events along the Transport
 * // using the passed in Offline Transport
 * Tone.Offline(({ transport }) => {
 * 	const osc = new Tone.Oscillator().toDestination();
 * 	transport.schedule(time => {
 * 		osc.start(time).stop(time + 0.1);
 * 	}, 1);
 * 	// make sure to start the transport
 * 	transport.start(0.2);
 * }, 4).then((buffer) => {
 * 	// do something with the output buffer
 * 	console.log(buffer);
 * });
 * @category Core
 */
export async function Offline(
	callback: (context: OfflineContext) => Promise<void> | void,
	duration: Seconds,
	channels = 2,
	sampleRate: number = getContext().sampleRate
): Promise<ToneAudioBuffer> {
	const context = new OfflineContext(channels, duration, sampleRate);
	const frame = pushOfflineContext(context);

	let bufferPromise: Promise<ToneAudioBuffer>;
	try {
		try {
			// invoke the callback/scheduling
			const callbackResult = callback(context);
			if (isPromiseLike(callbackResult)) {
				await callbackResult;
			}

			// then render the audio
			bufferPromise = context.render();
		} finally {
			// restore the previous AudioContext before awaiting rendering
			popOfflineContext(frame);
		}

		// await the rendering
		const buffer = await bufferPromise;

		// return the audio
		return new ToneAudioBuffer(buffer);
	} finally {
		context.dispose();
	}
}
