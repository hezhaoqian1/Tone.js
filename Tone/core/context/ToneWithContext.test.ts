import { expect } from "chai";

import { Offline } from "../../../test/helper/Offline.js";
import { Volume } from "../../component/channel/Volume.js";
import { ToneEvent } from "../../event/ToneEvent.js";
import { Synth } from "../../instrument/Synth.js";
import { Signal } from "../../signal/Signal.js";
import { PWMOscillator } from "../../source/oscillator/PWMOscillator.js";
import { getContext } from "../Global.js";
import { Context } from "./Context.js";
import { Delay } from "./Delay.js";
import { Gain } from "./Gain.js";
import { ToneWithContext } from "./ToneWithContext.js";

/** Exposes {@link ToneWithContext._onContextRunning} for tests without `as any`. */
class GainWithContextRunning extends Gain {
	public triggerOnContextRunning(callback: () => void): void {
		this._onContextRunning(callback);
	}
}

describe("ToneWithContext", () => {
	context("get", () => {
		it("returns an object with all the default properties", () => {
			const gain = new Gain();
			const values = gain.get();
			expect(values).to.be.an("object");
			expect(values).to.have.property("gain");
			gain.dispose();
		});

		it("reflects the current value of properties", () => {
			const gain = new Gain(0.3);
			const values = gain.get();
			expect(values.gain).to.be.closeTo(0.3, 0.001);
			gain.dispose();
		});

		it("handles null member values in get() without throwing", () => {
			const event = new ToneEvent();
			const values = event.get();
			expect(values).to.be.an("object");
			expect(values).to.not.have.property("value");
			event.dispose();
		});
	});

	context("set", () => {
		it("sets properties with an object", () => {
			const gain = new Gain();
			gain.set({ gain: 0.5 });
			expect(gain.gain.value).to.be.closeTo(0.5, 0.001);
			gain.dispose();
		});

		it("returns the instance for chaining", () => {
			const gain = new Gain();
			const returned = gain.set({ gain: 0.5 });
			expect(returned).to.equal(gain);
			gain.dispose();
		});

		it("does not set a value if it is the same", () => {
			const gain = new Gain(0.7);
			gain.set({ gain: 0.7 });
			expect(gain.gain.value).to.be.closeTo(0.7, 0.001);
			gain.dispose();
		});

		it("skips undefined and non-object nested values without mutating or throwing", () => {
			const vol = new Volume({ mute: true, volume: -6 });
			vol.set({ mute: undefined });
			expect(vol.mute).to.be.true;
			vol.dispose();

			const synth = new Synth();
			expect(() =>
				synth.set({
					oscillator: undefined,
				})
			).to.not.throw();
			expect(() =>
				synth.set({
					oscillator: null as unknown as undefined,
				})
			).to.not.throw();
			synth.dispose();
		});

		it("skips read-only and getter-only properties during set(get())", () => {
			const delay = new Delay();
			expect(() => delay.set(delay.get())).to.not.throw();
			delay.dispose();

			const pwm = new PWMOscillator();
			expect(() => pwm.set(pwm.get())).to.not.throw();
			pwm.dispose();

			const sig = new Signal(2);
			expect(() => sig.set(sig.get())).to.not.throw();
			expect(sig.value).to.equal(2);
			sig.dispose();
		});
	});

	context("constructor", () => {
		it("falls back to getContext() when options.context is undefined and keeps context read-only", () => {
			const gain = new Gain({ context: undefined });
			expect(gain.context).to.equal(getContext());
			expect(() => {
				(gain as unknown as { context: unknown }).context = null;
			}).to.throw(TypeError);
			gain.dispose();
		});
	});

	context("getDefaults", () => {
		it("returns defaults with a context", () => {
			const defaults = ToneWithContext.getDefaults();
			expect(defaults).to.have.property("context");
			expect(defaults.context).to.equal(getContext());
		});
	});

	context("_onContextRunning", () => {
		it("invokes the callback immediately for an offline context", () => {
			return Offline(() => {
				let callbackInvoked = false;
				const gain = new GainWithContextRunning();
				gain.triggerOnContextRunning(() => {
					callbackInvoked = true;
				});
				expect(callbackInvoked).to.equal(true);
				gain.dispose();
			});
		});

		it("cleans up the listener on dispose", () => {
			return Offline(() => {
				const gain = new GainWithContextRunning();
				gain.triggerOnContextRunning(() => {
					// no-op
				});
				// Should not throw when disposing
				gain.dispose();
			});
		});

		it("cleans up all pending _onContextRunning listeners on dispose and ignores post-dispose registrations", async () => {
			const ctx = new Context();
			try {
				const gain = new GainWithContextRunning({ context: ctx });
				let firstCalls = 0;
				let secondCalls = 0;
				let postDisposeCalls = 0;
				gain.triggerOnContextRunning(() => {
					firstCalls++;
				});
				gain.triggerOnContextRunning(() => {
					secondCalls++;
				});
				gain.dispose();
				gain.triggerOnContextRunning(() => {
					postDisposeCalls++;
				});
				ctx.emit("statechange", "running");
				expect(firstCalls).to.equal(0);
				expect(secondCalls).to.equal(0);
				expect(postDisposeCalls).to.equal(0);
			} finally {
				await ctx.close();
				ctx.dispose();
			}
		});
	});
});
