import { expect } from "chai";

import { BasicTests } from "../../../test/helper/Basic.js";
import { connectTo } from "../../../test/helper/Connect.js";
import { Offline } from "../../../test/helper/Offline.js";
import { SignalConnectAndDisconnect } from "../../../test/helper/SignalTests.js";
import { Envelope, EnvelopeCurve } from "./Envelope.js";

describe("Envelope", () => {
	BasicTests(Envelope);
	SignalConnectAndDisconnect(Envelope);

	context("Envelope", () => {
		it("has an output connections", () => {
			const env = new Envelope();
			env.connect(connectTo());
			env.dispose();
		});

		it("can get and set values an Objects", () => {
			const env = new Envelope();
			const values = {
				attack: 0,
				decay: 0.5,
				release: "4n",
				sustain: 1,
			};
			env.set(values);
			expect(env.get()).to.contain.keys(Object.keys(values));
			env.dispose();
		});

		it("passes no signal before being triggered", async () => {
			const buffer = await Offline(() => {
				new Envelope().toDestination();
			});
			expect(buffer.isSilent()).to.equal(true);
		});

		it("passes signal once triggered", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope().toDestination();
				env.triggerAttack(0.05);
			}, 0.1);
			expect(buffer.getTimeOfFirstSound()).to.be.closeTo(0.05, 0.001);
		});

		it("can take parameters as both an object and as arguments", () => {
			const env0 = new Envelope({
				attack: 0,
				decay: 0.5,
				sustain: 1,
			});
			expect(env0.attack).to.equal(0);
			expect(env0.decay).to.equal(0.5);
			expect(env0.sustain).to.equal(1);
			env0.dispose();
			const env1 = new Envelope(0.1, 0.2, 0.3);
			expect(env1.attack).to.equal(0.1);
			expect(env1.decay).to.equal(0.2);
			expect(env1.sustain).to.equal(0.3);
			env1.dispose();
		});

		it("ensures that none of the values go below 0", () => {
			const env = new Envelope();
			expect(() => {
				env.attack = -1;
			}).to.throw(RangeError);

			expect(() => {
				env.decay = -1;
			}).to.throw(RangeError);

			expect(() => {
				env.sustain = 2;
			}).to.throw(RangeError);

			expect(() => {
				env.release = -1;
			}).to.throw(RangeError);
			env.dispose();
		});

		it("can set attack to exponential or linear", () => {
			const env = new Envelope(0.01, 0.01, 0.5, 0.3);
			env.attackCurve = "exponential";
			expect(env.attackCurve).to.equal("exponential");
			env.triggerAttack();
			env.dispose();
			// and can be linear
			const env2 = new Envelope(0.01, 0.01, 0.5, 0.3);
			env2.attackCurve = "linear";
			expect(env2.attackCurve).to.equal("linear");
			env2.triggerAttack();
			// and test a non-curve
			expect(() => {
				// @ts-ignore
				env2.attackCurve = "other";
			}).to.throw(Error);
			env2.dispose();
		});

		it("can set decay to exponential or linear", () => {
			const env = new Envelope(0.01, 0.01, 0.5, 0.3);
			env.decayCurve = "exponential";
			expect(env.decayCurve).to.equal("exponential");
			env.triggerAttack();
			env.dispose();
			// and can be linear
			const env2 = new Envelope(0.01, 0.01, 0.5, 0.3);
			env2.decayCurve = "linear";
			expect(env2.decayCurve).to.equal("linear");
			env2.triggerAttack();
			// and test a non-curve
			expect(() => {
				// @ts-ignore
				env2.decayCurve = "other";
			}).to.throw(Error);
			env2.dispose();
		});

		it("can set release to exponential or linear", () => {
			const env = new Envelope(0.01, 0.01, 0.5, 0.3);
			env.releaseCurve = "exponential";
			expect(env.releaseCurve).to.equal("exponential");
			env.triggerRelease();
			env.dispose();
			// and can be linear
			const env2 = new Envelope(0.01, 0.01, 0.5, 0.3);
			env2.releaseCurve = "linear";
			expect(env2.releaseCurve).to.equal("linear");
			env2.triggerRelease();
			// and test a non-curve
			expect(() => {
				// @ts-ignore
				env2.releaseCurve = "other";
			}).to.throw(Error);
			env2.dispose();
		});

		it("can set release to exponential or linear", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					release: 0,
				});
				env.toDestination();
				env.triggerAttackRelease(0.4, 0);
			}, 0.7);
			expect(buffer.getValueAtTime(0.3)).to.be.above(0);
			expect(buffer.getValueAtTime(0.401)).to.equal(0);
		});

		it("schedule a release at the moment when the attack portion is done", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.5,
					decay: 0.0,
					sustain: 1,
					release: 0.5,
				}).toDestination();
				env.triggerAttackRelease(0.5);
			}, 0.7);
			// make sure that it's got the rising edge
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.2, 0.01);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(0.4, 0.01);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(0.6, 0.01);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(0.8, 0.01);
			expect(buffer.getValueAtTime(0.5)).to.be.be.closeTo(1, 0.001);
		});

		it("correctly schedules an exponential attack", async () => {
			const e = {
				attack: 0.01,
				decay: 0.4,
				release: 0.1,
				sustain: 0.5,
			};
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.attackCurve = "exponential";
				env.toDestination();
				env.triggerAttack(0);
			}, 0.7);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.within(0, 1);
				},
				0,
				e.attack
			);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.within(e.sustain - 0.001, 1);
				},
				e.attack,
				e.attack + e.decay
			);
			buffer.forEachBetween((sample) => {
				expect(sample).to.be.closeTo(e.sustain, 0.01);
			}, e.attack + e.decay);
		});

		it("correctly schedules a linear release", async () => {
			const e = {
				attack: 0.01,
				decay: 0.4,
				release: 0.1,
				sustain: 0.5,
			};
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.attackCurve = "exponential";
				env.toDestination();
				env.triggerAttack(0);
			}, 0.7);
			buffer.forEachBetween(
				(sample, time) => {
					const target = 1 - (time - 0.2) * 10;
					expect(sample).to.be.closeTo(target, 0.01);
				},
				0.2,
				0.2
			);
		});

		it("correctly schedules a linear decay", async () => {
			const e = {
				attack: 0.1,
				decay: 0.5,
				release: 0.1,
				sustain: 0,
			};
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.decayCurve = "linear";
				env.toDestination();
				env.triggerAttack(0);
			}, 0.7);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(0.5, 0.01);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(0.8, 0.01);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(0.6, 0.01);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(0.4, 0.01);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0.2, 0.01);
			expect(buffer.getValueAtTime(0.6)).to.be.closeTo(0, 0.01);
		});

		it("correctly schedules an exponential decay", async () => {
			const e = {
				attack: 0.1,
				decay: 0.5,
				release: 0.1,
				sustain: 0,
			};
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.decayCurve = "exponential";
				env.toDestination();
				env.triggerAttack(0);
			}, 0.7);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(0.27, 0.01);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(0.07, 0.01);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(0.02, 0.01);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0.005, 0.01);
			expect(buffer.getValueAtTime(0.6)).to.be.closeTo(0, 0.01);
		});

		it("can schedule a very short attack", async () => {
			const e = {
				attack: 0.001,
				decay: 0.01,
				release: 0.1,
				sustain: 0.1,
			};
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.attackCurve = "exponential";
				env.toDestination();
				env.triggerAttack(0);
			}, 0.2);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.within(0, 1);
				},
				0,
				e.attack
			);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.within(e.sustain - 0.001, 1);
				},
				e.attack,
				e.attack + e.decay
			);
			buffer.forEachBetween((sample) => {
				expect(sample).to.be.closeTo(e.sustain, 0.01);
			}, e.attack + e.decay);
		});

		it("can schedule an attack of time 0", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope(0, 0.1);
				env.toDestination();
				env.triggerAttack(0.1);
			}, 0.2);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.001);
			expect(buffer.getValueAtTime(0.0999)).to.be.closeTo(0, 0.001);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.001);
		});

		it("correctly schedule a release", async () => {
			const e = {
				attack: 0.001,
				decay: 0.01,
				release: 0.3,
				sustain: 0.5,
			};
			const releaseTime = 0.2;
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.attackCurve = "exponential";
				env.toDestination();
				env.triggerAttackRelease(releaseTime);
			}, 0.6);
			const sustainStart = e.attack + e.decay;
			const sustainEnd = sustainStart + releaseTime;
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.below(e.sustain + 0.01);
				},
				sustainStart,
				sustainEnd
			);
			buffer.forEachBetween((sample) => {
				expect(sample).to.be.closeTo(0, 0.01);
			}, releaseTime + e.release);
		});

		it("can retrigger a short attack at the same time as previous release", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope(0.001, 0.1, 0.5);
				env.attackCurve = "linear";
				env.toDestination();
				env.triggerAttack(0);
				env.triggerRelease(0.4);
				env.triggerAttack(0.4);
			}, 0.6);
			expect(buffer.getValueAtTime(0.4)).be.closeTo(0.5, 0.01);
			expect(buffer.getValueAtTime(0.40025)).be.closeTo(0.75, 0.01);
			expect(buffer.getValueAtTime(0.4005)).be.closeTo(1, 0.01);
		});

		it("is silent before and after triggering", async () => {
			const e = {
				attack: 0.001,
				decay: 0.01,
				release: 0.3,
				sustain: 0.5,
			};
			const releaseTime = 0.2;
			const attackTime = 0.1;
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.attackCurve = "exponential";
				env.toDestination();
				env.triggerAttack(attackTime);
				env.triggerRelease(releaseTime);
			}, 0.6);
			expect(buffer.getValueAtTime(attackTime - 0.001)).to.equal(0);
			expect(
				buffer.getValueAtTime(
					e.attack + e.decay + releaseTime + e.release
				)
			).to.be.below(0.01);
		});

		it("is silent after decay if sustain is 0", async () => {
			const e = {
				attack: 0.01,
				decay: 0.04,
				sustain: 0,
			};
			const attackTime = 0.1;
			const buffer = await Offline(() => {
				const env = new Envelope(e.attack, e.decay, e.sustain);
				env.toDestination();
				env.triggerAttack(attackTime);
			}, 0.4);
			buffer.forEach((sample, time) => {
				expect(buffer.getValueAtTime(attackTime - 0.001)).to.equal(0);
				expect(
					buffer.getValueAtTime(attackTime + e.attack + e.decay)
				).to.be.below(0.01);
			});
		});

		it("correctly schedule an attack release envelope", async () => {
			const e = {
				attack: 0.08,
				decay: 0.2,
				release: 0.2,
				sustain: 0.1,
			};
			const releaseTime = 0.4;
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.toDestination();
				env.triggerAttack(0);
				env.triggerRelease(releaseTime);
			});
			buffer.forEach((sample, time) => {
				if (time < e.attack) {
					expect(sample).to.be.within(0, 1);
				} else if (time < e.attack + e.decay) {
					expect(sample).to.be.within(e.sustain, 1);
				} else if (time < releaseTime) {
					expect(sample).to.be.closeTo(e.sustain, 0.1);
				} else if (time < releaseTime + e.release) {
					expect(sample).to.be.within(0, e.sustain + 0.01);
				} else {
					expect(sample).to.be.below(0.0001);
				}
			});
		});

		it("can schedule a combined AttackRelease", async () => {
			const e = {
				attack: 0.1,
				decay: 0.2,
				release: 0.1,
				sustain: 0.35,
			};
			const releaseTime = 0.4;
			const duration = 0.4;
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.toDestination();
				env.triggerAttack(0);
				env.triggerRelease(releaseTime);
			}, 0.7);
			buffer.forEach((sample, time) => {
				if (time < e.attack) {
					expect(sample).to.be.within(0, 1);
				} else if (time < e.attack + e.decay) {
					expect(sample).to.be.within(e.sustain - 0.001, 1);
				} else if (time < duration) {
					expect(sample).to.be.closeTo(e.sustain, 0.1);
				} else if (time < duration + e.release) {
					expect(sample).to.be.within(0, e.sustain + 0.01);
				} else {
					expect(sample).to.be.below(0.0015);
				}
			});
		});

		it("can schedule a combined AttackRelease with velocity", async () => {
			const e = {
				attack: 0.1,
				decay: 0.2,
				release: 0.1,
				sustain: 0.35,
			};
			const releaseTime = 0.4;
			const duration = 0.4;
			const velocity = 0.4;
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.toDestination();
				env.triggerAttack(0, velocity);
				env.triggerRelease(releaseTime);
			}, 0.7);
			buffer.forEach((sample, time) => {
				if (time < e.attack) {
					expect(sample).to.be.within(0, velocity + 0.01);
				} else if (time < e.attack + e.decay) {
					expect(sample).to.be.within(
						e.sustain * velocity - 0.01,
						velocity + 0.01
					);
				} else if (time < duration) {
					expect(sample).to.be.closeTo(e.sustain * velocity, 0.1);
				} else if (time < duration + e.release) {
					expect(sample).to.be.within(0, e.sustain * velocity + 0.01);
				} else {
					expect(sample).to.be.below(0.01);
				}
			});
		});

		it("can schedule multiple envelopes", async () => {
			const e = {
				attack: 0.1,
				decay: 0.2,
				release: 0.1,
				sustain: 0.0,
			};
			const buffer = await Offline(() => {
				const env = new Envelope(
					e.attack,
					e.decay,
					e.sustain,
					e.release
				);
				env.toDestination();
				env.triggerAttack(0);
				env.triggerAttack(0.5);
			}, 0.85);
			// first trigger
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(0, 0.01);
			// second trigger
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.6)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.8)).to.be.closeTo(0, 0.01);
		});

		it("can schedule multiple attack/releases with no discontinuities", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope(0.1, 0.2, 0.2, 0.4).toDestination();
				env.triggerAttackRelease(0, 0.4);
				env.triggerAttackRelease(0.4, 0.11);
				env.triggerAttackRelease(0.45, 0.1);
				env.triggerAttackRelease(1.1, 0.09);
				env.triggerAttackRelease(1.5, 0.3);
				env.triggerAttackRelease(1.8, 0.29);
			}, 2);
			// test for discontinuities
			let lastSample = 0;
			buffer.forEach((sample, time) => {
				expect(sample).to.be.at.most(1);
				const diff = Math.abs(lastSample - sample);
				expect(diff).to.be.lessThan(0.001);
				lastSample = sample;
			});
		});

		it("can schedule multiple 'linear' attack/releases with no discontinuities", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope(0.1, 0.2, 0.2, 0.4).toDestination();
				env.attackCurve = "linear";
				env.releaseCurve = "linear";
				env.triggerAttackRelease(0, 0.4);
				env.triggerAttackRelease(0.4, 0.11);
				env.triggerAttackRelease(0.45, 0.1);
				env.triggerAttackRelease(1.1, 0.09);
				env.triggerAttackRelease(1.5, 0.3);
				env.triggerAttackRelease(1.8, 0.29);
			}, 2);
			// test for discontinuities
			let lastSample = 0;
			buffer.forEach((sample, time) => {
				expect(sample).to.be.at.most(1);
				const diff = Math.abs(lastSample - sample);
				expect(diff).to.be.lessThan(0.001);
				lastSample = sample;
			});
		});

		it("can schedule multiple 'exponential' attack/releases with no discontinuities", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope(0.1, 0.2, 0.2, 0.4).toDestination();
				env.attackCurve = "exponential";
				env.releaseCurve = "exponential";
				env.triggerAttackRelease(0, 0.4);
				env.triggerAttackRelease(0.4, 0.11);
				env.triggerAttackRelease(0.45, 0.1);
				env.triggerAttackRelease(1.1, 0.09);
				env.triggerAttackRelease(1.5, 0.3);
				env.triggerAttackRelease(1.8, 0.29);
			}, 2);
			// test for discontinuities
			let lastSample = 0;
			buffer.forEach((sample, time) => {
				expect(sample).to.be.at.most(1);
				const diff = Math.abs(lastSample - sample);
				expect(diff).to.be.lessThan(0.0035);
				lastSample = sample;
			});
		});

		it("can schedule multiple 'sine' attack/releases with no discontinuities", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope(0.1, 0.2, 0.2, 0.4).toDestination();
				env.attackCurve = "sine";
				env.releaseCurve = "sine";
				env.triggerAttackRelease(0, 0.4);
				env.triggerAttackRelease(0.4, 0.11);
				env.triggerAttackRelease(0.45, 0.1);
				env.triggerAttackRelease(1.1, 0.09);
				env.triggerAttackRelease(1.5, 0.3);
				env.triggerAttackRelease(1.8, 0.29);
			}, 2);
			// test for discontinuities
			let lastSample = 0;
			buffer.forEach((sample, time) => {
				expect(sample).to.be.at.most(1);
				const diff = Math.abs(lastSample - sample);
				expect(diff).to.be.lessThan(0.0035);
				lastSample = sample;
			});
		});

		it("can schedule multiple 'cosine' attack/releases with no discontinuities", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope(0.1, 0.2, 0.2, 0.4).toDestination();
				env.attackCurve = "cosine";
				env.releaseCurve = "cosine";
				env.triggerAttackRelease(0, 0.4);
				env.triggerAttackRelease(0.4, 0.11);
				env.triggerAttackRelease(0.45, 0.1);
				env.triggerAttackRelease(1.1, 0.09);
				env.triggerAttackRelease(1.5, 0.3);
				env.triggerAttackRelease(1.8, 0.29);
			}, 2);
			// test for discontinuities
			let lastSample = 0;
			buffer.forEach((sample, time) => {
				expect(sample).to.be.at.most(1);
				const diff = Math.abs(lastSample - sample);
				expect(diff).to.be.lessThan(0.002);
				lastSample = sample;
			});
		});

		it("reports its current envelope value (.value)", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope(1, 0.2, 1).toDestination();
				expect(env.value).to.be.closeTo(0, 0.01);
				env.triggerAttack();
				return (time) => {
					expect(env.value).to.be.closeTo(time, 0.01);
				};
			}, 0.5);
		});

		it("can cancel a schedule envelope", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope(0.1, 0.2, 1).toDestination();
				env.triggerAttack(0.2);
				env.cancel(0.2);
			}, 0.3);
			expect(buffer.isSilent()).to.be.true;
		});

		it("cancels an in-progress attack when triggerRelease is called with release of 0", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.2,
					decay: 0.05,
					sustain: 0.5,
					release: 0,
				}).toDestination();
				env.triggerAttack(0);
				env.triggerRelease(0.05);
			}, 0.3);
			expect(buffer.getValueAtTime(0.025)).to.be.closeTo(0.125, 0.01);
			expect(buffer.getValueAtTime(0.049)).to.be.closeTo(0.245, 0.01);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.051,
				0.3
			);
		});

		it("cancels a future scheduled attack when triggerRelease is called while value is 0", async () => {
			let futureAttackValue = -1;
			const futureAttackBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.1,
					decay: 0.1,
					sustain: 0.8,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0.1);
				env.triggerRelease(0.05);
				futureAttackValue = env.getValueAtTime(0.25);
			}, 0.4);
			expect(futureAttackBuffer.isSilent()).to.be.true;
			expect(futureAttackValue).to.equal(0);

			let sameTimeSineValue = -1;
			const sameTimeSineBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.1,
					attackCurve: "sine",
					decay: 0.1,
					sustain: 0.8,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0.1);
				env.triggerRelease(0.1);
				sameTimeSineValue = env.getValueAtTime(0.25);
			}, 0.4);
			expect(sameTimeSineBuffer.isSilent()).to.be.true;
			expect(sameTimeSineValue).to.equal(0);
		});

		it("preserves a release ramp ending at 0 while cancelling a future attack", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.03125,
					decay: 0,
					sustain: 1,
					release: 0.0625,
					releaseCurve: "linear",
				}).toDestination();
				env.triggerAttack(0);
				env.triggerRelease(0.0625);
				env.triggerAttack(0.2);
				env.triggerRelease(0.125);
			}, 0.3);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.09375)).to.be.closeTo(0.5, 0.01);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.equal(0);
				},
				0.13,
				0.3
			);
		});
	});

	context("Attack/Release Curves", () => {
		const envelopeCurves: EnvelopeCurve[] = [
			"linear",
			"exponential",
			"bounce",
			"cosine",
			"ripple",
			"sine",
			"step",
		];

		it("can get set all of the types as the attackCurve", () => {
			const env = new Envelope();
			envelopeCurves.forEach((type) => {
				env.attackCurve = type;
				expect(env.attackCurve).to.equal(type);
			});
			env.dispose();
		});

		it("can get set all of the types as the releaseCurve", () => {
			const env = new Envelope();
			envelopeCurves.forEach((type) => {
				env.releaseCurve = type;
				expect(env.releaseCurve).to.equal(type);
			});
			env.dispose();
		});

		it("outputs a signal when the attack/release curves are set to 'bounce'", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.3,
					attackCurve: "bounce",
					decay: 0,
					release: 0.3,
					releaseCurve: "bounce",
					sustain: 1,
				}).toDestination();
				env.triggerAttackRelease(0.3, 0.1);
			}, 0.8);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.above(0);
				},
				0.101,
				0.7
			);
		});

		it("outputs a signal when the attack/release curves are set to 'ripple'", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.3,
					attackCurve: "ripple",
					decay: 0,
					release: 0.3,
					releaseCurve: "ripple",
					sustain: 1,
				}).toDestination();
				env.triggerAttackRelease(0.3, 0.1);
			}, 0.8);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.above(0);
				},
				0.101,
				0.7
			);
		});

		it("outputs a signal when the attack/release curves are set to 'sine'", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.3,
					attackCurve: "sine",
					decay: 0,
					release: 0.3,
					releaseCurve: "sine",
					sustain: 1,
				}).toDestination();
				env.triggerAttackRelease(0.3, 0.1);
			}, 0.8);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.above(0);
				},
				0.101,
				0.7
			);
		});

		it("outputs a signal when the attack/release curves are set to 'cosine'", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.3,
					attackCurve: "cosine",
					decay: 0,
					release: 0.3,
					releaseCurve: "cosine",
					sustain: 1,
				}).toDestination();
				env.triggerAttackRelease(0.3, 0.1);
			}, 0.8);
			buffer.forEachBetween(
				(sample) => {
					expect(sample).to.be.above(0);
				},
				0.101,
				0.7
			);
		});

		it("outputs a signal when the attack/release curves are set to 'step'", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.3,
					attackCurve: "step",
					decay: 0,
					release: 0.3,
					releaseCurve: "step",
					sustain: 1,
				}).toDestination();
				env.triggerAttackRelease(0.3, 0.1);
			}, 0.8);
			buffer.forEach((sample, time) => {
				if (time > 0.3 && time < 0.5) {
					expect(sample).to.be.above(0);
				} else if (time < 0.1) {
					expect(sample).to.equal(0);
				}
			});
		});

		it("outputs a signal when the attack/release curves are set to an array", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.3,
					attackCurve: [0, 1, 0, 1],
					decay: 0,
					release: 0.3,
					releaseCurve: [1, 0, 1, 0],
					sustain: 1,
				}).toDestination();
				expect(env.attackCurve).to.deep.equal([0, 1, 0, 1]);
				env.triggerAttackRelease(0.3, 0.1);
			}, 0.8);
			buffer.forEach((sample, time) => {
				if (time > 0.4 && time < 0.5) {
					expect(sample).to.be.above(0);
				} else if (time < 0.1) {
					expect(sample).to.equal(0);
				}
			});
		});

		it("can scale a velocity with a custom curve", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.3,
					attackCurve: [0, 1, 0, 1],
					decay: 0,
					release: 0.3,
					releaseCurve: [1, 0, 1, 0],
					sustain: 1,
				}).toDestination();
				env.triggerAttackRelease(0.4, 0.1, 0.5);
			}, 0.8);
			buffer.forEach((sample) => {
				expect(sample).to.be.at.most(0.51);
			});
		});

		it("can render the envelope to a curve", async () => {
			const env = new Envelope();
			const curve = await env.asArray();
			expect(curve.some((v) => v > 0)).to.be.true;
			curve.forEach((v) => expect(v).to.be.within(0, 1));
			env.dispose();
		});

		it("can render the envelope to an array with a given length", async () => {
			const env = new Envelope();
			const curve = await env.asArray(256);
			expect(curve.length).to.equal(256);
			env.dispose();
		});

		it("can retrigger partial envelope with custom type", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.5,
					attackCurve: "cosine",
					decay: 0,
					release: 0.5,
					releaseCurve: "sine",
					sustain: 1,
				}).toDestination();
				env.triggerAttack(0);
				env.triggerRelease(0.2);
				env.triggerAttack(0.5);
			}, 1);
			expect(buffer.getValueAtTime(0)).to.equal(0);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.32, 0.01);
			expect(buffer.getValueAtTime(0.2)).to.be.closeTo(0.6, 0.01);
			expect(buffer.getValueAtTime(0.3)).to.be.closeTo(0.53, 0.01);
			expect(buffer.getValueAtTime(0.4)).to.be.closeTo(0.38, 0.01);
			expect(buffer.getValueAtTime(0.5)).to.be.closeTo(0.2, 0.01);
			expect(buffer.getValueAtTime(0.6)).to.be.closeTo(0.52, 0.01);
			expect(buffer.getValueAtTime(0.7)).to.be.closeTo(0.78, 0.01);
			expect(buffer.getValueAtTime(0.8)).to.be.closeTo(0.95, 0.01);
			expect(buffer.getValueAtTime(0.9)).to.be.closeTo(1, 0.01);
		});

		it("throws when setting an array curve with fewer than 2 points", () => {
			expect(() => {
				new Envelope({ attackCurve: [] });
			}).to.throw(Error);
			expect(() => {
				new Envelope({ attackCurve: [0.5] });
			}).to.throw(Error);
			const env = new Envelope();
			expect(() => {
				env.attackCurve = [];
			}).to.throw(Error);
			expect(() => {
				env.attackCurve = [1];
			}).to.throw(Error);
			expect(() => {
				env.releaseCurve = [];
			}).to.throw(Error);
			expect(() => {
				env.releaseCurve = [0.5];
			}).to.throw(Error);
			env.dispose();
		});

		it("can retrigger attack during the final segment of a custom array curve", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.2,
					attackCurve: [0, 0.2, 1],
					decay: 0,
					release: 0.2,
					releaseCurve: "linear",
					sustain: 1,
				}).toDestination();
				env.triggerAttack(0);
				env.triggerRelease(0.25);
				expect(() => {
					env.triggerAttack(0.33);
				}).to.not.throw();
			}, 0.5);
			expect(buffer.getValueAtTime(0.33)).to.be.closeTo(0.6, 0.01);
			expect(buffer.getValueAtTime(0.37)).to.be.closeTo(0.8, 0.01);
			expect(buffer.getValueAtTime(0.41)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.45)).to.be.closeTo(1, 0.01);
			let lastSample = 0;
			buffer.forEach((sample) => {
				expect(Number.isFinite(sample)).to.be.true;
				expect(Math.abs(sample - lastSample)).to.be.lessThan(0.001);
				lastSample = sample;
			});
		});

		it("ramps properly with a 2-point custom array attackCurve", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.1,
					attackCurve: [0, 1],
					decay: 0,
					release: 0.1,
					sustain: 1,
				}).toDestination();
				env.triggerAttack(0);
			}, 0.2);
			expect(buffer.getValueAtTime(0)).to.be.closeTo(0, 0.01);
			expect(buffer.getValueAtTime(0.05)).to.be.closeTo(0.5, 0.01);
			expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);
			expect(buffer.getValueAtTime(0.15)).to.be.closeTo(1, 0.01);
		});

		it("preserves prior attack, decay, and release ramps when triggerAttack resolves to zero attack time", async () => {
			const legatoBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.1,
					decay: 0,
					sustain: 1,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0);
				env.triggerAttack(0.1);
			}, 0.2);
			expect(legatoBuffer.getValueAtTime(0.05)).to.be.closeTo(0.5, 0.01);
			expect(legatoBuffer.getValueAtTime(0.09)).to.be.closeTo(0.9, 0.01);
			expect(legatoBuffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);

			const decayBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0,
					decay: 0.2,
					decayCurve: "linear",
					sustain: 0.2,
					release: 0.2,
				}).toDestination();
				env.triggerAttack(0);
				env.triggerAttack(0.1);
			}, 0.35);
			expect(decayBuffer.getValueAtTime(0.05)).to.be.closeTo(0.8, 0.01);
			expect(decayBuffer.getValueAtTime(0.095)).to.be.closeTo(0.62, 0.02);
			expect(decayBuffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);
			expect(decayBuffer.getValueAtTime(0.2)).to.be.closeTo(0.6, 0.01);

			const releaseBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0,
					decay: 0,
					sustain: 1,
					release: 0.2,
					releaseCurve: "linear",
				}).toDestination();
				env.triggerAttack(0);
				env.triggerRelease(0.05);
				env.triggerAttack(0.15);
			}, 0.25);
			expect(releaseBuffer.getValueAtTime(0.1)).to.be.closeTo(0.75, 0.01);
			expect(releaseBuffer.getValueAtTime(0.14)).to.be.closeTo(
				0.55,
				0.02
			);
			expect(releaseBuffer.getValueAtTime(0.15)).to.be.closeTo(1, 0.01);
		});

		it("preserves exponential decay after custom array attackCurve when segment step overshoots attack endTime", async () => {
			const buffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.23,
					attackCurve: [0, 0.2, 0.4, 0.8, 1],
					decay: 0.1,
					decayCurve: "exponential",
					sustain: 0.2,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0);
			}, 0.45);
			expect(buffer.getValueAtTime(0.23)).to.be.closeTo(1, 0.02);
			expect(buffer.getValueAtTime(0.27)).to.be.below(0.5);
			expect(buffer.getValueAtTime(0.35)).to.be.closeTo(0.2, 0.02);
			expect(buffer.getValueAtTime(0.42)).to.be.closeTo(0.2, 0.02);
		});

		it("avoids clicks when retriggering sine, cosine, and custom array attack curves at velocity < 1", async () => {
			// Sine curve retriggered at the same velocity (0.5) from sustain (0.4)
			const sineBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.1,
					attackCurve: "sine",
					decay: 0.05,
					decayCurve: "linear",
					sustain: 0.8,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0, 0.5);
				env.triggerAttack(0.2, 0.5);
			}, 0.35);
			let sineMaxDiff = 0;
			let lastSample = 0;
			sineBuffer.forEach((sample) => {
				sineMaxDiff = Math.max(
					sineMaxDiff,
					Math.abs(sample - lastSample)
				);
				lastSample = sample;
			});
			expect(sineMaxDiff).to.be.lessThan(0.003);
			expect(sineBuffer.getValueAtTime(0.2)).to.be.closeTo(0.4, 0.01);
			expect(sineBuffer.getValueAtTime(0.21)).to.be.closeTo(0.5, 0.01);
			expect(sineBuffer.getValueAtTime(0.26)).to.be.closeTo(0.4, 0.01);

			// Cosine curve retriggered at same (0.5) and higher (0.8) velocity
			const cosineBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.1,
					attackCurve: "cosine",
					decay: 0.05,
					decayCurve: "linear",
					sustain: 0.8,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0, 0.5);
				env.triggerAttack(0.2, 0.5);
				env.triggerAttack(0.3, 0.8);
			}, 0.45);
			let cosineMaxDiff = 0;
			lastSample = 0;
			cosineBuffer.forEach((sample) => {
				cosineMaxDiff = Math.max(
					cosineMaxDiff,
					Math.abs(sample - lastSample)
				);
				lastSample = sample;
			});
			expect(cosineMaxDiff).to.be.lessThan(0.003);
			expect(cosineBuffer.getValueAtTime(0.2)).to.be.closeTo(0.4, 0.01);
			expect(cosineBuffer.getValueAtTime(0.21)).to.be.closeTo(0.5, 0.01);
			expect(cosineBuffer.getValueAtTime(0.3)).to.be.closeTo(0.4, 0.01);
			expect(cosineBuffer.getValueAtTime(0.34)).to.be.closeTo(0.8, 0.01);

			// Custom array curve retriggered during release at velocity < 1
			const customBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.1,
					attackCurve: [0, 0.25, 1],
					decay: 0,
					sustain: 1,
					release: 0.2,
					releaseCurve: "linear",
				}).toDestination();
				env.triggerAttack(0, 0.5);
				env.triggerRelease(0.15);
				env.triggerAttack(0.23, 0.5);
			}, 0.3);
			let customMaxDiff = 0;
			lastSample = 0;
			customBuffer.forEach((sample) => {
				customMaxDiff = Math.max(
					customMaxDiff,
					Math.abs(sample - lastSample)
				);
				lastSample = sample;
			});
			expect(customMaxDiff).to.be.lessThan(0.002);
			expect(customBuffer.getValueAtTime(0.23)).to.be.closeTo(0.3, 0.01);
			expect(customBuffer.getValueAtTime(0.24)).to.be.closeTo(0.4, 0.01);
			expect(customBuffer.getValueAtTime(0.25)).to.be.closeTo(0.5, 0.01);

			// Unbracketed custom array curve falls back to a smooth linear ramp
			const fallbackBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.1,
					attackCurve: [0, 0.4, 0.2, 0.5],
					decay: 0,
					sustain: 1,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0, 1);
				env.triggerAttack(0.15, 0.8);
			}, 0.25);
			let fallbackMaxDiff = 0;
			lastSample = 0;
			fallbackBuffer.forEach((sample) => {
				fallbackMaxDiff = Math.max(
					fallbackMaxDiff,
					Math.abs(sample - lastSample)
				);
				lastSample = sample;
			});
			expect(fallbackMaxDiff).to.be.lessThan(0.002);
			expect(fallbackBuffer.getValueAtTime(0.15)).to.be.closeTo(
				0.5,
				0.01
			);
			expect(fallbackBuffer.getValueAtTime(0.165)).to.be.closeTo(
				0.65,
				0.01
			);
			expect(fallbackBuffer.getValueAtTime(0.18)).to.be.closeTo(
				0.8,
				0.01
			);
		});

		it("ramps smoothly on loud-to-soft legato retriggers from peak sustain", async () => {
			const curves: EnvelopeCurve[] = [
				"linear",
				"exponential",
				"sine",
				[0, 0.3, 1],
			];
			for (const attackCurve of curves) {
				const buffer = await Offline(() => {
					const env = new Envelope({
						attack: 0.05,
						attackCurve,
						decay: 0,
						sustain: 1,
						release: 0.1,
					}).toDestination();
					env.triggerAttack(0, 1);
					env.triggerAttack(0.1, 0.2);
				}, 0.2);
				let maxDiff = 0;
				let lastSample = 0;
				buffer.forEach((sample) => {
					maxDiff = Math.max(maxDiff, Math.abs(sample - lastSample));
					lastSample = sample;
				});
				const maxAllowedDiff =
					attackCurve === "exponential" ? 0.005 : 0.002;
				expect(maxDiff).to.be.lessThan(maxAllowedDiff);
				expect(buffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);
				if (attackCurve === "exponential") {
					expect(buffer.getValueAtTime(0.105)).to.be.within(0.3, 0.9);
				} else {
					expect(buffer.getValueAtTime(0.12)).to.be.closeTo(
						0.6,
						0.01
					);
				}
				expect(buffer.getValueAtTime(0.14)).to.be.closeTo(0.2, 0.01);
				expect(buffer.getValueAtTime(0.18)).to.be.closeTo(0.2, 0.01);
			}

			// Loud-to-soft retrigger at attack peak with decay enabled
			const decayBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.05,
					attackCurve: "linear",
					decay: 0.05,
					decayCurve: "linear",
					sustain: 0.5,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0, 1);
				env.triggerAttack(0.05, 0.4);
			}, 0.2);
			let decayMaxDiff = 0;
			let lastSample = 0;
			decayBuffer.forEach((sample) => {
				decayMaxDiff = Math.max(
					decayMaxDiff,
					Math.abs(sample - lastSample)
				);
				lastSample = sample;
			});
			expect(decayMaxDiff).to.be.lessThan(0.002);
			expect(decayBuffer.getValueAtTime(0.05)).to.be.closeTo(1, 0.01);
			expect(decayBuffer.getValueAtTime(0.08)).to.be.closeTo(0.4, 0.01);
			expect(decayBuffer.getValueAtTime(0.13)).to.be.closeTo(0.2, 0.01);
		});

		it("handles zero-velocity and equal-level retriggers without clicks", async () => {
			const curves: EnvelopeCurve[] = ["linear", "exponential", "sine"];
			for (const attackCurve of curves) {
				const buffer = await Offline(() => {
					const env = new Envelope({
						attack: 0.05,
						attackCurve,
						decay: 0.05,
						sustain: 1,
						release: 0.1,
					}).toDestination();
					env.triggerAttack(0, 0.8);
					env.triggerAttack(0.1, 0);
				}, 0.2);
				let maxDiff = 0;
				let lastSample = 0;
				buffer.forEach((sample) => {
					maxDiff = Math.max(maxDiff, Math.abs(sample - lastSample));
					lastSample = sample;
				});
				const maxAllowedDiff =
					attackCurve === "exponential" ? 0.005 : 0.002;
				expect(maxDiff).to.be.lessThan(maxAllowedDiff);
				expect(buffer.getValueAtTime(0.1)).to.be.closeTo(0.8, 0.01);
				expect(buffer.getValueAtTime(0.14)).to.be.closeTo(0, 0.01);
				expect(buffer.getValueAtTime(0.18)).to.be.closeTo(0, 0.001);
			}

			// Retrigger where currentValue equals velocity holds smoothly and starts decay
			const equalBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.05,
					attackCurve: "sine",
					decay: 0.05,
					decayCurve: "linear",
					sustain: 0.5,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0, 1);
				env.triggerAttack(0.15, 0.5);
			}, 0.25);
			let equalMaxDiff = 0;
			let lastSample = 0;
			equalBuffer.forEach((sample) => {
				equalMaxDiff = Math.max(
					equalMaxDiff,
					Math.abs(sample - lastSample)
				);
				lastSample = sample;
			});
			expect(equalMaxDiff).to.be.lessThan(0.002);
			expect(equalBuffer.getValueAtTime(0.15)).to.be.closeTo(0.5, 0.01);
			expect(equalBuffer.getValueAtTime(0.175)).to.be.closeTo(
				0.375,
				0.01
			);
			expect(equalBuffer.getValueAtTime(0.2)).to.be.closeTo(0.25, 0.01);
		});

		it("preserves unity-velocity retrigger and zero-attack behavior", async () => {
			const sineUnityBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0.1,
					attackCurve: "sine",
					decay: 0.1,
					decayCurve: "linear",
					sustain: 0.5,
					release: 0.2,
					releaseCurve: "linear",
				}).toDestination();
				env.triggerAttack(0);
				env.triggerRelease(0.25);
				env.triggerAttack(0.35, 1);
			}, 0.6);
			let maxDiff = 0;
			let lastSample = 0;
			sineUnityBuffer.forEach((sample) => {
				maxDiff = Math.max(maxDiff, Math.abs(sample - lastSample));
				lastSample = sample;
			});
			expect(maxDiff).to.be.lessThan(0.003);
			expect(sineUnityBuffer.getValueAtTime(0.1)).to.be.closeTo(1, 0.01);
			expect(sineUnityBuffer.getValueAtTime(0.2)).to.be.closeTo(
				0.5,
				0.01
			);
			expect(sineUnityBuffer.getValueAtTime(0.35)).to.be.closeTo(
				0.25,
				0.01
			);
			expect(sineUnityBuffer.getValueAtTime(0.425)).to.be.closeTo(
				1,
				0.01
			);
			expect(sineUnityBuffer.getValueAtTime(0.525)).to.be.closeTo(
				0.5,
				0.01
			);

			// Zero attack retriggers cleanly to a lower velocity without NaN
			const zeroAttackBuffer = await Offline(() => {
				const env = new Envelope({
					attack: 0,
					decay: 0,
					sustain: 1,
					release: 0.1,
				}).toDestination();
				env.triggerAttack(0, 1);
				env.triggerAttack(0.1, 0.2);
			}, 0.2);
			zeroAttackBuffer.forEach((sample) => {
				expect(Number.isFinite(sample)).to.be.true;
			});
			expect(zeroAttackBuffer.getValueAtTime(0.05)).to.be.closeTo(
				1,
				0.001
			);
			expect(zeroAttackBuffer.getValueAtTime(0.1)).to.be.closeTo(
				0.2,
				0.001
			);
		});
	});
});
