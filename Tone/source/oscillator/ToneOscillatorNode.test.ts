import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../../test/helper/Basic.js";
import { CompareToFile } from "../../../test/helper/CompareToFile.js";
import { Offline, whenBetween } from "../../../test/helper/Offline.js";
import { Frequency } from "../../core/type/Frequency.js";
import { ToneOscillatorNode } from "./ToneOscillatorNode.js";

describe("ToneOscillatorNode", () => {
	BasicTests(ToneOscillatorNode);

	it("matches a file", () => {
		return CompareToFile(() => {
			const osc = new ToneOscillatorNode().toDestination();
			osc.start(0.5);
		}, "oscillatorNode.wav");
	});

	context("Constructor", () => {
		it("can be constructed with a frequency and type", () => {
			const osc0 = new ToneOscillatorNode(330, "square");
			expect(osc0.frequency.value).to.equal(330);
			osc0.dispose();
			const osc1 = new ToneOscillatorNode(
				Frequency(550).valueOf(),
				"sawtooth"
			);
			expect(osc1.frequency.value).to.equal(550);
			osc1.dispose();
			const osc2 = new ToneOscillatorNode("A3", "triangle");
			expect(osc2.frequency.value).to.equal(220);
			osc2.dispose();
		});

		it("can be constructed with no arguments", () => {
			const osc = new ToneOscillatorNode();
			expect(osc.frequency.value).to.equal(440);
			expect(osc.detune.value).to.equal(0);
			expect(osc.type).to.equal("sine");
			osc.dispose();
		});

		it("can be constructed with an options object", () => {
			const osc = new ToneOscillatorNode({
				detune: -20,
				frequency: 123,
				type: "square",
			});
			expect(osc.frequency.value).to.be.closeTo(123, 0.01);
			expect(osc.detune.value).to.equal(-20);
			expect(osc.type).to.equal("square");
			osc.dispose();
		});
	});

	context("Type", () => {
		it("can get and set the type", () => {
			const osc = new ToneOscillatorNode();
			osc.type = "triangle";
			expect(osc.type).to.equal("triangle");
			osc.dispose();
		});

		it("can set a periodic wave", () => {
			const osc = new ToneOscillatorNode();
			const periodicWave = osc.context.createPeriodicWave(
				Float32Array.from([1, 0]),
				Float32Array.from([1, 0])
			);
			osc.setPeriodicWave(periodicWave);
			expect(osc.type).to.equal("custom");
			osc.dispose();
		});
	});

	context("onended", () => {
		it("invokes the onended callback in the online context", (done) => {
			const osc = new ToneOscillatorNode();
			osc.start();
			osc.stop("+0.3");
			const now = osc.now();
			osc.onended = () => {
				expect(osc.now() - now).to.be.within(0.25, 0.5);
				osc.dispose();
				done();
			};
		});

		it("invokes the onended callback only once in the online context", (done) => {
			const osc = new ToneOscillatorNode();
			osc.start();
			osc.stop("+0.1");
			osc.stop("+0.2");
			osc.stop("+0.3");
			const now = osc.now();
			osc.onended = () => {
				expect(osc.now() - now).to.be.within(0.25, 0.5);
				osc.dispose();
				done();
			};
		});

		it("invokes the onended callback in the offline context", async () => {
			let wasInvoked = false;
			await Offline(() => {
				const osc = new ToneOscillatorNode();
				osc.start(0);
				osc.stop(0.2);
				osc.onended = () => {
					expect(osc.now() - 0.2).to.be.closeTo(0, 0.05);
					osc.dispose();
					wasInvoked = true;
				};
			}, 0.3);
			expect(wasInvoked).to.equal(true);
		});

		it("invokes the onended callback only once in offline context", async () => {
			let wasInvoked = false;
			await Offline(() => {
				const osc = new ToneOscillatorNode();
				osc.start(0);
				osc.stop(0.1);
				osc.stop(0.2);
				osc.stop(0.3);
				osc.onended = () => {
					expect(osc.now() - 0.3).to.be.closeTo(0, 0.05);
					osc.dispose();
					expect(wasInvoked).to.equal(false);
					wasInvoked = true;
				};
			}, 0.4);
			expect(wasInvoked).to.equal(true);
		});

		function waitForAutoDispose(): Promise<void> {
			return new Promise((resolve) => {
				if (typeof requestIdleCallback === "function") {
					requestIdleCallback(() => setTimeout(resolve, 20));
				} else {
					setTimeout(resolve, 30);
				}
			});
		}

		it("auto-disposes in the online context with default onended", async () => {
			const osc = new ToneOscillatorNode();
			const disposeSpy = sinon.spy(osc, "dispose");
			try {
				osc.start();
				osc.stop("+0.05");
				await new Promise<void>((resolve) => {
					osc.context.setTimeout(
						resolve,
						osc.context.lookAhead + 0.1
					);
				});
				await waitForAutoDispose();
				expect(osc.disposed).to.equal(true);
				expect(disposeSpy.callCount).to.equal(1);
			} finally {
				sinon.restore();
				if (!osc.disposed) {
					osc.dispose();
				}
			}
		});

		it("fires custom onended once and auto-disposes once in the online context", async () => {
			const osc = new ToneOscillatorNode();
			const disposeSpy = sinon.spy(osc, "dispose");
			let callCount = 0;
			try {
				osc.start();
				osc.stop("+0.05");
				await new Promise<void>((resolve) => {
					osc.onended = () => {
						callCount++;
						resolve();
					};
				});
				await waitForAutoDispose();
				expect(callCount).to.equal(1);
				expect(osc.disposed).to.equal(true);
				expect(disposeSpy.callCount).to.equal(1);
			} finally {
				sinon.restore();
				if (!osc.disposed) {
					osc.dispose();
				}
			}
		});

		it("does not double-dispose when disposed during onended or before idle callback", async () => {
			const oscInCallback = new ToneOscillatorNode();
			const oscAfterCallback = new ToneOscillatorNode();
			const disposeInCallbackSpy = sinon.spy(oscInCallback, "dispose");
			const disposeAfterCallbackSpy = sinon.spy(
				oscAfterCallback,
				"dispose"
			);
			try {
				oscInCallback.start();
				oscInCallback.stop("+0.05");
				await new Promise<void>((resolve) => {
					oscInCallback.onended = () => {
						oscInCallback.dispose();
						resolve();
					};
				});

				oscAfterCallback.start();
				oscAfterCallback.stop("+0.05");
				await new Promise<void>((resolve) => {
					oscAfterCallback.onended = () => resolve();
				});
				oscAfterCallback.dispose();

				await waitForAutoDispose();
				expect(oscInCallback.disposed).to.equal(true);
				expect(disposeInCallbackSpy.callCount).to.equal(1);
				expect(oscAfterCallback.disposed).to.equal(true);
				expect(disposeAfterCallbackSpy.callCount).to.equal(1);
			} finally {
				sinon.restore();
				if (!oscInCallback.disposed) {
					oscInCallback.dispose();
				}
				if (!oscAfterCallback.disposed) {
					oscAfterCallback.dispose();
				}
			}
		});

		it("still auto-disposes once if onended throws or _onended is re-invoked", async () => {
			const osc = new ToneOscillatorNode();
			const disposeSpy = sinon.spy(osc, "dispose");
			try {
				osc.onended = () => {
					throw new Error("onended failure");
				};
				const internalOsc = osc as unknown as { _onended(): void };
				expect(() => internalOsc._onended()).to.throw(
					"onended failure"
				);
				expect(() => internalOsc._onended()).to.not.throw();
				await waitForAutoDispose();
				expect(osc.disposed).to.equal(true);
				expect(disposeSpy.callCount).to.equal(1);
			} finally {
				sinon.restore();
				if (!osc.disposed) {
					osc.dispose();
				}
			}
		});

		it("does not invoke onended or schedule auto-dispose if _onended runs after dispose", async () => {
			const osc = new ToneOscillatorNode();
			const disposeSpy = sinon.spy(osc, "dispose");
			const onendedSpy = sinon.spy();
			try {
				osc.dispose();
				osc.onended = onendedSpy;
				(osc as unknown as { _onended(): void })._onended();
				await waitForAutoDispose();
				expect(onendedSpy.callCount).to.equal(0);
				expect(disposeSpy.callCount).to.equal(1);
			} finally {
				sinon.restore();
			}
		});

		it("falls back to setTimeout when requestIdleCallback is unavailable", async () => {
			const hasOwn = Object.prototype.hasOwnProperty.call(
				globalThis,
				"requestIdleCallback"
			);
			const originalDescriptor = hasOwn
				? Object.getOwnPropertyDescriptor(
						globalThis,
						"requestIdleCallback"
					)
				: undefined;
			const oscAuto = new ToneOscillatorNode();
			const oscManual = new ToneOscillatorNode();
			const autoDisposeSpy = sinon.spy(oscAuto, "dispose");
			const manualDisposeSpy = sinon.spy(oscManual, "dispose");
			try {
				Object.defineProperty(globalThis, "requestIdleCallback", {
					configurable: true,
					value: undefined,
					writable: true,
				});
				(oscAuto as unknown as { _onended(): void })._onended();
				(oscManual as unknown as { _onended(): void })._onended();
				oscManual.dispose();
				await new Promise<void>((resolve) => setTimeout(resolve, 30));
				expect(oscAuto.disposed).to.equal(true);
				expect(autoDisposeSpy.callCount).to.equal(1);
				expect(oscManual.disposed).to.equal(true);
				expect(manualDisposeSpy.callCount).to.equal(1);
			} finally {
				if (hasOwn && originalDescriptor) {
					Object.defineProperty(
						globalThis,
						"requestIdleCallback",
						originalDescriptor
					);
				} else {
					Reflect.deleteProperty(globalThis, "requestIdleCallback");
				}
				sinon.restore();
				if (!oscAuto.disposed) {
					oscAuto.dispose();
				}
				if (!oscManual.disposed) {
					oscManual.dispose();
				}
			}
		});

		it("does not auto-dispose in the offline context after ending", async () => {
			let defaultOsc!: ToneOscillatorNode;
			let customOsc!: ToneOscillatorNode;
			let customEnded = false;
			try {
				await Offline(() => {
					defaultOsc = new ToneOscillatorNode();
					defaultOsc.start(0).stop(0.05);

					customOsc = new ToneOscillatorNode();
					customOsc.onended = () => {
						customEnded = true;
					};
					customOsc.start(0).stop(0.05);
				}, 0.15);
				await waitForAutoDispose();
				expect(customEnded).to.equal(true);
				expect(defaultOsc.disposed).to.equal(false);
				expect(customOsc.disposed).to.equal(false);
			} finally {
				if (defaultOsc && !defaultOsc.disposed) {
					defaultOsc.dispose();
				}
				if (customOsc && !customOsc.disposed) {
					customOsc.dispose();
				}
			}
		});
	});

	context("Scheduling", () => {
		it("throw an error if start is called multiple time", () => {
			const osc = new ToneOscillatorNode();
			osc.start();
			expect(() => {
				osc.start();
			}).to.throw();
			osc.dispose();
		});

		it("can play for a specific duration", async () => {
			const buffer = await Offline(() => {
				const osc = new ToneOscillatorNode().toDestination();
				osc.start(0).stop(0.1);
			}, 0.4);
			expect(buffer.getRmsAtTime(0)).to.be.above(0);
			expect(buffer.getRmsAtTime(0.09)).to.be.above(0);
			expect(buffer.getRmsAtTime(0.1)).to.equal(0);
		});

		it("can call stop multiple times and takes the last value", async () => {
			const buffer = await Offline(() => {
				const osc = new ToneOscillatorNode().toDestination();
				osc.start(0).stop(0.1).stop(0.2);
			}, 0.4);
			expect(buffer.getRmsAtTime(0)).to.be.above(0);
			expect(buffer.getRmsAtTime(0.1)).to.be.above(0);
			expect(buffer.getRmsAtTime(0.19)).to.be.above(0);
			expect(buffer.getRmsAtTime(0.2)).to.equal(0);
		});

		it("clamps start time to the currentTime", () => {
			const osc = new ToneOscillatorNode();
			osc.start(0);
			const currentTime = osc.context.currentTime;
			expect(osc.getStateAtTime(0)).to.equal("stopped");
			expect(osc.getStateAtTime(currentTime)).to.equal("started");
			osc.dispose();
		});

		it("clamps stop time to the currentTime", (done) => {
			const osc = new ToneOscillatorNode();
			osc.start(0);
			let currentTime = osc.context.currentTime;
			expect(osc.getStateAtTime(0)).to.equal("stopped");
			expect(osc.getStateAtTime(currentTime)).to.equal("started");
			setTimeout(() => {
				currentTime = osc.now();
				osc.stop(0);
				expect(osc.getStateAtTime(currentTime + 0.01)).to.equal(
					"stopped"
				);
				osc.dispose();
				done();
			}, 100);
		});

		it("stops a started or future-scheduled oscillator once on dispose without scheduling timeouts", () => {
			try {
				const stopSpy = sinon.spy(OscillatorNode.prototype, "stop");
				const idle = new ToneOscillatorNode();
				idle.dispose();
				expect(stopSpy.callCount).to.equal(0);

				const osc = new ToneOscillatorNode().start();
				const timeoutSpy = sinon.spy(osc.context, "setTimeout");
				osc.dispose();
				osc.dispose();
				expect(stopSpy.callCount).to.equal(1);
				expect(timeoutSpy.callCount).to.equal(0);

				const future = new ToneOscillatorNode().start("+5");
				future.dispose();
				future.dispose();
				expect(stopSpy.callCount).to.equal(2);
				expect(timeoutSpy.callCount).to.equal(0);
			} finally {
				sinon.restore();
			}
		});

		it("cancels pending stop timeouts on dispose so onended does not fire", async () => {
			let ended = false;
			await Offline(() => {
				const osc = new ToneOscillatorNode();
				osc.onended = () => {
					ended = true;
				};
				osc.start(0).stop(0.05);
				osc.dispose();
			}, 0.15);
			expect(ended).to.equal(false);
		});
	});

	context("State", () => {
		it("reports the right state", async () => {
			await Offline(() => {
				const osc = new ToneOscillatorNode();
				osc.start(0);
				osc.stop(0.05);
				return (time) => {
					whenBetween(time, 0, 0.05, () => {
						expect(osc.state).to.equal("started");
					});
					whenBetween(time, 0.05, 0.1, () => {
						expect(osc.state).to.equal("stopped");
					});
				};
			}, 0.1);
		});

		it("can call stop multiple times, takes the last value", async () => {
			await Offline(() => {
				const osc = new ToneOscillatorNode();
				osc.start(0);
				osc.stop(0.05);
				osc.stop(0.1);
				return (time) => {
					whenBetween(time, 0, 0.1, () => {
						expect(osc.state).to.equal("started");
					});
					whenBetween(time, 0.1, 0.2, () => {
						expect(osc.state).to.equal("stopped");
					});
				};
			}, 0.2);
		});
	});
});
