import { expect } from "chai";

import { OfflineContext } from "../context/OfflineContext.js";
import { DrawInstance } from "./Draw.js";

describe("Draw", () => {
	const originalRAF = window.requestAnimationFrame;
	before(async () => {
		window.requestAnimationFrame = (callback) => {
			return setTimeout(callback, 10);
		};
	});

	after(() => {
		window.requestAnimationFrame = originalRAF;
	});

	it("can schedule a callback at a AudioContext time", (done) => {
		const draw = new DrawInstance();
		const scheduledTime = draw.now() + 0.2;
		draw.schedule(() => {
			expect(draw.context.currentTime).to.be.closeTo(scheduledTime, 0.05);
			draw.dispose();
			done();
		}, scheduledTime);
	});

	it("can schedule multiple callbacks", (done) => {
		const draw = new DrawInstance();
		let callbackCount = 0;
		const firstEvent = draw.now() + 0.1;
		draw.schedule(() => {
			callbackCount++;
			expect(draw.context.currentTime).to.be.closeTo(firstEvent, 0.05);
		}, firstEvent);

		const thirdEvent = draw.now() + 0.3;
		draw.schedule(() => {
			callbackCount++;
			expect(draw.context.currentTime).to.be.closeTo(thirdEvent, 0.05);
			expect(callbackCount).to.equal(3);
			done();
			draw.dispose();
		}, thirdEvent);

		const secondEvent = draw.now() + 0.2;
		draw.schedule(() => {
			callbackCount++;
			expect(draw.context.currentTime).to.be.closeTo(secondEvent, 0.05);
		}, secondEvent);
	});

	it("can cancel scheduled events", (done) => {
		const draw = new DrawInstance();
		let callbackCount = 0;
		draw.schedule(() => {
			callbackCount++;
		}, draw.now() + 0.1);

		draw.schedule(() => {
			throw new Error("should not call this method");
		}, draw.now() + 0.2);

		draw.schedule(() => {
			throw new Error("should not call this method");
		}, draw.now() + 0.25);

		// cancel the second and third events
		draw.cancel(draw.now() + 0.15);

		// schedule another one after
		draw.schedule(() => {
			callbackCount++;
			expect(callbackCount).to.equal(2);
			done();
			draw.dispose();
		}, draw.now() + 0.3);
	});

	function withMockAnimationFrame(
		fn: (controls: {
			pending: Map<number, FrameRequestCallback>;
			getMaxPending: () => number;
			getRequestCount: () => number;
			getCancelCount: () => number;
			flush: (maxFrames?: number) => unknown[];
		}) => void
	): void {
		const prevRAF = window.requestAnimationFrame;
		const prevCancelRAF = window.cancelAnimationFrame;
		const pending = new Map<number, FrameRequestCallback>();
		let nextId = 1;
		let maxPending = 0;
		let requestCount = 0;
		let cancelCount = 0;

		window.requestAnimationFrame = (
			callback: FrameRequestCallback
		): number => {
			requestCount++;
			const id = nextId++;
			pending.set(id, callback);
			if (pending.size > maxPending) {
				maxPending = pending.size;
			}
			return id;
		};
		window.cancelAnimationFrame = (id: number): void => {
			cancelCount++;
			pending.delete(id);
		};

		const flush = (maxFrames = 6): unknown[] => {
			const errors: unknown[] = [];
			let frames = 0;
			while (pending.size > 0 && frames < maxFrames) {
				frames++;
				const batch = Array.from(pending.entries());
				pending.clear();
				for (const [, cb] of batch) {
					try {
						cb(frames * 16.67);
					} catch (err) {
						errors.push(err);
					}
				}
			}
			return errors;
		};

		try {
			fn({
				pending,
				getMaxPending: () => maxPending,
				getRequestCount: () => requestCount,
				getCancelCount: () => cancelCount,
				flush,
			});
		} finally {
			window.requestAnimationFrame = prevRAF;
			window.cancelAnimationFrame = prevCancelRAF;
		}
	}

	it("does not spawn duplicate concurrent animation frames across schedule, cancel, and re-schedule", () => {
		const ctx = new OfflineContext(1, 1, 8000);
		const draw = new DrawInstance({ context: ctx });
		try {
			withMockAnimationFrame(
				({ pending, getMaxPending, getCancelCount }) => {
					draw.schedule(() => {}, 0.5);
					expect(pending.size).to.equal(1);
					expect(getMaxPending()).to.equal(1);
					expect(getCancelCount()).to.equal(0);

					draw.cancel(0);
					expect(pending.size).to.equal(0);
					expect(getCancelCount()).to.equal(1);

					// Cancelling when already empty does not cancel again
					draw.cancel(0);
					expect(getCancelCount()).to.equal(1);

					draw.schedule(() => {}, 0.5);
					expect(pending.size).to.equal(1);
					draw.cancel(0);
					expect(pending.size).to.equal(0);
					expect(getCancelCount()).to.equal(2);

					// Partial cancel preserves the active animation frame
					draw.schedule(() => {}, 0.5);
					draw.schedule(() => {}, 0.8);
					expect(pending.size).to.equal(1);
					draw.cancel(0.6);
					expect(pending.size).to.equal(1);
					expect(getCancelCount()).to.equal(2);

					// Scheduling while still active does not spawn a duplicate loop
					draw.schedule(() => {}, 0.9);
					expect(pending.size).to.equal(1);
					expect(getMaxPending()).to.equal(1);

					draw.cancel(0);
					expect(pending.size).to.equal(0);
					expect(getCancelCount()).to.equal(3);
				}
			);
		} finally {
			draw.dispose();
			ctx.dispose();
		}
	});

	it("does not spawn duplicate concurrent animation frames on re-entrant schedule inside callbacks", () => {
		const ctx = new OfflineContext(1, 1, 8000);
		const draw = new DrawInstance({ context: ctx });
		try {
			withMockAnimationFrame(
				({
					pending,
					getMaxPending,
					getRequestCount,
					getCancelCount,
					flush,
				}) => {
					let followUpRan = 0;
					let cancelledSameFrameRan = 0;

					// Sole due event schedules another event from inside its callback
					draw.schedule(() => {
						draw.schedule(() => {
							followUpRan++;
						}, 0);
					}, 0);
					expect(pending.size).to.equal(1);

					expect(flush(1)).to.deep.equal([]);
					expect(followUpRan).to.equal(0);
					expect(pending.size).to.equal(1);
					expect(getMaxPending()).to.equal(1);

					expect(flush(1)).to.deep.equal([]);
					expect(followUpRan).to.equal(1);
					expect(pending.size).to.equal(0);
					expect(getMaxPending()).to.equal(1);

					// Re-entrant schedule while another future event is already queued
					draw.schedule(() => {
						draw.schedule(() => {}, 0.5);
					}, 0);
					draw.schedule(() => {}, 0.5);
					expect(flush(1)).to.deep.equal([]);
					expect(pending.size).to.equal(1);
					expect(getMaxPending()).to.equal(1);
					draw.cancel(0);
					expect(pending.size).to.equal(0);

					// Re-entrant schedule -> cancel -> schedule inside a callback does not churn extra RAFs
					draw.schedule(() => {
						draw.schedule(() => {}, 0.5);
						draw.cancel(0);
						draw.schedule(() => {}, 0.5);
					}, 0);
					const reqBeforeChurn = getRequestCount();
					const cancelBeforeChurn = getCancelCount();
					expect(flush(1)).to.deep.equal([]);
					expect(getRequestCount() - reqBeforeChurn).to.equal(1);
					expect(getCancelCount() - cancelBeforeChurn).to.equal(0);
					expect(pending.size).to.equal(1);
					expect(getMaxPending()).to.equal(1);
					draw.cancel(0);
					expect(pending.size).to.equal(0);

					// Cancelling inside a callback skips cancelled same-frame events
					draw.schedule(() => {
						draw.cancel(0);
					}, 0);
					draw.schedule(() => {
						cancelledSameFrameRan++;
					}, 0);
					expect(flush(2)).to.deep.equal([]);
					expect(cancelledSameFrameRan).to.equal(0);
					expect(pending.size).to.equal(0);
					expect(getMaxPending()).to.equal(1);
				}
			);
		} finally {
			draw.dispose();
			ctx.dispose();
		}
	});

	it("recovers after a throwing callback without sticking events or bricking the loop", () => {
		const ctx = new OfflineContext(1, 1, 8000);
		const draw = new DrawInstance({ context: ctx });
		try {
			withMockAnimationFrame(({ pending, getMaxPending, flush }) => {
				const boom = new Error("draw callback error");
				let throwCount = 0;
				let secondCount = 0;
				let thirdCount = 0;

				draw.schedule(() => {
					throwCount++;
					throw boom;
				}, 0);
				draw.schedule(() => {
					secondCount++;
				}, 0);

				const firstErrors = flush(1);
				expect(throwCount).to.equal(1);
				expect(firstErrors).to.deep.equal([boom]);
				expect(secondCount).to.equal(1);
				expect(pending.size).to.equal(0);

				draw.schedule(() => {
					thirdCount++;
				}, 0);
				const secondErrors = flush(6);
				expect(secondErrors).to.deep.equal([]);
				expect(thirdCount).to.equal(1);
				expect(pending.size).to.equal(0);

				// Multiple throwing callbacks on the same frame preserve all errors while running survivors
				const boomA = new Error("first same-frame error");
				const boomB = new Error("second same-frame error");
				let survivorCount = 0;
				draw.schedule(() => {
					throw boomA;
				}, 0);
				draw.schedule(() => {
					throw boomB;
				}, 0);
				draw.schedule(() => {
					survivorCount++;
				}, 0);
				const multiErrors = flush(1);
				expect(survivorCount).to.equal(1);
				expect(pending.size).to.equal(0);
				expect(multiErrors.length).to.equal(1);
				expect(multiErrors[0]).to.be.instanceOf(Error);
				expect(
					(multiErrors[0] as Error & { errors?: unknown[] }).errors
				).to.deep.equal([boomA, boomB]);

				// Future events stay scheduled after a throwing callback
				const secondBoom = new Error("future surviving error");
				draw.schedule(() => {
					throw secondBoom;
				}, 0);
				draw.schedule(() => {}, 0.5);
				const thirdErrors = flush(1);
				expect(thirdErrors).to.deep.equal([secondBoom]);
				expect(pending.size).to.equal(1);
				expect(getMaxPending()).to.equal(1);

				draw.cancel(0);
				expect(pending.size).to.equal(0);

				// Expired events drain without invoking callback or leaving RAF spinning
				let expiredRan = false;
				draw.schedule(() => {
					expiredRan = true;
				}, -1);
				expect(flush(2)).to.deep.equal([]);
				expect(expiredRan).to.equal(false);
				expect(pending.size).to.equal(0);
			});
		} finally {
			draw.dispose();
			ctx.dispose();
		}
	});

	it("treats schedule after dispose and double-dispose as safe no-ops without leaking animation frames", () => {
		const ctx = new OfflineContext(1, 1, 8000);
		const draw = new DrawInstance({ context: ctx });
		const unusedDraw = new DrawInstance({ context: ctx });
		const inCallbackDraw = new DrawInstance({ context: ctx });
		const disposeAndThrowDraw = new DrawInstance({ context: ctx });
		try {
			withMockAnimationFrame(
				({ pending, getRequestCount, getCancelCount, flush }) => {
					let ranAfterDispose = false;

					// Disposing an instance that never scheduled does not call cancelAnimationFrame
					unusedDraw.dispose();
					unusedDraw.dispose();
					expect(getCancelCount()).to.equal(0);

					draw.schedule(() => {
						ranAfterDispose = true;
					}, 0.5);
					expect(pending.size).to.equal(1);
					expect(getRequestCount()).to.equal(1);
					const staleCallback = Array.from(pending.values())[0];

					draw.dispose();
					expect(pending.size).to.equal(0);
					expect(getCancelCount()).to.equal(1);

					// Double-dispose is idempotent
					draw.dispose();
					expect(getCancelCount()).to.equal(1);

					// schedule and cancel after dispose are safe no-ops
					expect(
						draw.schedule(() => {
							ranAfterDispose = true;
						}, 0)
					).to.equal(draw);
					expect(draw.cancel(0)).to.equal(draw);
					expect(pending.size).to.equal(0);
					expect(getRequestCount()).to.equal(1);
					expect(getCancelCount()).to.equal(1);

					// A stale uncancelled frame callback firing after dispose is a safe no-op
					expect(staleCallback).to.be.a("function");
					staleCallback?.(16.67);
					expect(ranAfterDispose).to.equal(false);
					expect(pending.size).to.equal(0);
					expect(getRequestCount()).to.equal(1);

					// Disposing inside a callback stops subsequent same-frame callbacks and rescheduling
					let ranSecondCallback = false;
					inCallbackDraw.schedule(() => {
						inCallbackDraw.schedule(() => {}, 0.5);
						inCallbackDraw.dispose();
					}, 0);
					inCallbackDraw.schedule(() => {
						ranSecondCallback = true;
					}, 0);
					inCallbackDraw.schedule(() => {}, 0.5);
					const reqBeforeInCb = getRequestCount();
					expect(flush(4)).to.deep.equal([]);
					expect(ranSecondCallback).to.equal(false);
					expect(getRequestCount() - reqBeforeInCb).to.equal(0);
					expect(pending.size).to.equal(0);

					// Re-entrant schedule + dispose + throw inside a callback still propagates error with zero leaked RAFs
					const disposeBoom = new Error("dispose then throw");
					let ranAfterDisposeThrow = false;
					disposeAndThrowDraw.schedule(() => {
						disposeAndThrowDraw.schedule(() => {}, 0.5);
						disposeAndThrowDraw.dispose();
						throw disposeBoom;
					}, 0);
					disposeAndThrowDraw.schedule(() => {
						ranAfterDisposeThrow = true;
					}, 0);
					const reqBeforeDisposeThrow = getRequestCount();
					expect(flush(4)).to.deep.equal([disposeBoom]);
					expect(ranAfterDisposeThrow).to.equal(false);
					expect(getRequestCount() - reqBeforeDisposeThrow).to.equal(
						0
					);
					expect(pending.size).to.equal(0);
				}
			);
		} finally {
			if (!draw.disposed) {
				draw.dispose();
			}
			if (!unusedDraw.disposed) {
				unusedDraw.dispose();
			}
			if (!inCallbackDraw.disposed) {
				inCallbackDraw.dispose();
			}
			if (!disposeAndThrowDraw.disposed) {
				disposeAndThrowDraw.dispose();
			}
			ctx.dispose();
		}
	});
});
