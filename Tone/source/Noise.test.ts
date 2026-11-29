import { expect } from "chai";
import sinon from "sinon";

import { BasicTests } from "../../test/helper/Basic.js";
import { CompareToFile } from "../../test/helper/CompareToFile.js";
import { OutputAudio } from "../../test/helper/OutputAudio.js";
import { SourceTests } from "../../test/helper/SourceTests.js";
import { Context } from "../core/context/Context.js";
import { ToneBufferSource } from "./buffer/ToneBufferSource.js";
import { Noise } from "./Noise.js";

describe("Noise", () => {
	// run the common tests
	BasicTests(Noise);
	SourceTests(Noise);

	it("matches a file", () => {
		return CompareToFile(
			() => {
				const noise = new Noise().toDestination();
				noise.start(0.1).stop(0.2);
			},
			"noise.wav",
			9
		);
	});

	context("Get/Set", () => {
		it("can be constructed with an options object", () => {
			const noise = new Noise({
				type: "brown",
			});
			expect(noise.type).to.equal("brown");
			noise.dispose();
		});

		it("can be disposed while started", () => {
			const noise = new Noise().toDestination();
			noise.start();
			noise.dispose();
		});

		it("can set the playbackRate in the constructor", () => {
			const noise = new Noise({
				playbackRate: 2,
			});
			expect(noise.playbackRate).to.equal(2);
			noise.dispose();
		});

		it("can set the playbackRate after the noise is started", () => {
			return OutputAudio(() => {
				const noise = new Noise().toDestination();
				noise.start();
				noise.playbackRate = 3;
				expect(noise.playbackRate).to.equal(3);
			});
		});
	});

	context("Fades", () => {
		it("can set the fade in/out", () => {
			const noise = new Noise({
				fadeIn: 0.1,
			});
			expect(noise.fadeIn).to.equal(0.1);
			expect(noise.fadeOut).to.equal(0);
			noise.start();
			noise.fadeIn = 0.2;
			noise.fadeOut = 0.1;
			expect(noise.fadeIn).to.equal(0.2);
			expect(noise.fadeOut).to.equal(0.1);
			noise.dispose();
		});
	});

	context("Type", () => {
		it("can be set to 3 noise types", () => {
			const noise = new Noise();
			const types = ["white", "brown", "pink"];
			types.forEach((type) => {
				// @ts-ignore
				noise.type = type;
				expect(noise.type).to.equal(type);
			});
			noise.dispose();
		});

		it("cant set invalid type", () => {
			const noise = new Noise();
			expect(() => {
				// @ts-ignore
				noise.type = "else";
			}).to.throw(Error);
			noise.dispose();
		});

		it("outputs white noise", () => {
			return OutputAudio(() => {
				const noise = new Noise("white");
				noise.toDestination();
				noise.start();
			});
		});

		it("outputs pink noise", () => {
			return OutputAudio(() => {
				const noise = new Noise("pink");
				noise.toDestination();
				noise.start();
			});
		});

		it("outputs brown noise", () => {
			return OutputAudio(() => {
				const noise = new Noise("brown");
				noise.toDestination();
				noise.start();
			});
		});

		it("can set the type after the noise is started", () => {
			return OutputAudio(() => {
				const noise = new Noise();
				noise.toDestination();
				noise.start();
				noise.type = "brown";
			});
		});
	});

	context("Disposal", () => {
		it("disposes active buffer source without scheduling a timeout or firing onstop", async () => {
			const ctx = new Context({ clockSource: "offline" });
			let noise: Noise | undefined;
			try {
				const onstopSpy = sinon.spy();
				const timeoutMap = (
					ctx as unknown as {
						_timeoutMap: Map<number, unknown>;
					}
				)._timeoutMap;
				const initialTimeouts = timeoutMap.size;

				noise = new Noise({
					context: ctx,
					onstop: onstopSpy,
				}).start();
				const activeSource = (
					noise as unknown as {
						_source: ToneBufferSource | null;
					}
				)._source;
				expect(activeSource).to.not.be.null;
				expect(activeSource?.disposed).to.be.false;

				noise.dispose();
				expect(noise.disposed).to.be.true;
				expect(activeSource?.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);

				noise.dispose();
				expect(noise.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);
				expect(onstopSpy.called).to.be.false;
			} finally {
				noise?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});

		it("disposes pending-stop and switched buffer sources and clears their timeouts on dispose", async () => {
			const ctx = new Context({ clockSource: "offline" });
			let noise: Noise | undefined;
			let switchedNoise: Noise | undefined;
			try {
				const timeoutMap = (
					ctx as unknown as {
						_timeoutMap: Map<number, unknown>;
					}
				)._timeoutMap;
				const initialTimeouts = timeoutMap.size;

				// Case 1: dispose() after a scheduled future stop(0.5)
				const onstopSpy = sinon.spy();
				noise = new Noise({
					context: ctx,
					onstop: onstopSpy,
				}).start(0);
				const pendingStopSource = (
					noise as unknown as {
						_source: ToneBufferSource | null;
					}
				)._source;
				noise.stop(0.5);
				expect(pendingStopSource).to.not.be.null;
				expect(pendingStopSource?.disposed).to.be.false;
				expect(timeoutMap.size).to.be.greaterThan(initialTimeouts);

				noise.dispose();
				expect(pendingStopSource?.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);
				expect(onstopSpy.called).to.be.false;

				// Case 2: dispose() after switching type while started
				switchedNoise = new Noise({ context: ctx }).start(0);
				const firstSource = (
					switchedNoise as unknown as {
						_source: ToneBufferSource | null;
					}
				)._source;
				switchedNoise.type = "pink";
				const secondSource = (
					switchedNoise as unknown as {
						_source: ToneBufferSource | null;
					}
				)._source;
				expect(firstSource).to.not.equal(secondSource);

				switchedNoise.dispose();
				expect(firstSource?.disposed).to.be.true;
				expect(secondSource?.disposed).to.be.true;
				expect(timeoutMap.size).to.equal(initialTimeouts);
			} finally {
				noise?.dispose();
				switchedNoise?.dispose();
				await ctx.close();
				ctx.dispose();
			}
		});
	});
});
