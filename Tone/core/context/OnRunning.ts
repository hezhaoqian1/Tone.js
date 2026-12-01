import { BaseContext } from "./BaseContext.js";

/**
 * Invoked when the context is started. The callback is invoked immediately
 * if the context is already started or when the context is an OfflineContext.
 * Returns a function which can be called to remove the listener.
 * @internal Used to trigger certain events when the context has been started.
 */
export function onContextRunning(
	context: BaseContext,
	callback: () => void
): () => void {
	if (context.state === "closed" || context.disposed) {
		return () => {};
	}
	if (context.isOffline || context.state === "running") {
		callback();
		return () => {};
	}

	let active = true;
	const remove = () => {
		if (!active) {
			return;
		}
		active = false;
		if (!context.disposed) {
			context.off("statechange", listener);
		}
	};
	const listener = (state: AudioContextState) => {
		if (!active) {
			return;
		}
		if (
			state === "closed" ||
			context.state === "closed" ||
			context.disposed
		) {
			remove();
			return;
		}
		if (state === "running") {
			remove();
			callback();
		}
	};

	context.on("statechange", listener);
	return remove;
}
