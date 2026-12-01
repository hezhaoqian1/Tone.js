import { expect } from "chai";

import { Ticker } from "./Ticker.js";

describe("Ticker", () => {
	function empty(): void {
		// do nothing
	}

	it("can be created and disposed", () => {
		const ticker = new Ticker(empty, "offline", 1);
		ticker.dispose();
	});

	it("can adjust the type", () => {
		const ticker = new Ticker(empty, "worker", 0.1);
		expect(ticker.type).to.equal("worker");
		ticker.type = "timeout";
		expect(ticker.type).to.equal("timeout");
		ticker.type = "offline";
		expect(ticker.type).to.equal("offline");
		ticker.dispose();
	});

	it("can get/set the updateInterval", () => {
		const ticker = new Ticker(empty, "worker", 0.1);
		expect(ticker.updateInterval).to.equal(0.1);
		ticker.updateInterval = 0.5;
		expect(ticker.updateInterval).to.equal(0.5);
		ticker.dispose();
	});

	context("timeout", () => {
		it("provides a callback when set to timeout", (done) => {
			const ticker = new Ticker(
				() => {
					ticker.dispose();
					done();
				},
				"timeout",
				0.01
			);
		});

		it("can adjust the interval when set to timeout", (done) => {
			const ticker = new Ticker(
				() => {
					ticker.dispose();
					done();
				},
				"timeout",
				0.01
			);
			ticker.updateInterval = 0.1;
		});
	});

	context("worker", () => {
		it("provides a callback when set to worker", (done) => {
			const ticker = new Ticker(
				() => {
					ticker.dispose();
					done();
				},
				"worker",
				0.01
			);
		});

		it("falls back to timeout if the constructor throws an error", (done) => {
			const URL = window.URL;
			// @ts-ignore
			window.URL = null;
			const ticker = new Ticker(
				() => {
					expect(ticker.type).to.equal("timeout");
					ticker.dispose();
					window.URL = URL;
					done();
				},
				"worker",
				0.01
			);
		});

		it("can adjust the interval when set to worker", (done) => {
			const ticker = new Ticker(
				() => {
					ticker.dispose();
					done();
				},
				"worker",
				0.01
			);
			ticker.updateInterval = 0.1;
		});

		it("revokes worker blob URL on type switch and dispose without double-revoking", () => {
			const created: string[] = [];
			const revoked: string[] = [];
			const origCreate = URL.createObjectURL.bind(URL);
			const origRevoke = URL.revokeObjectURL.bind(URL);
			URL.createObjectURL = (obj) => {
				const url = origCreate(obj);
				created.push(url);
				return url;
			};
			URL.revokeObjectURL = (url) => {
				revoked.push(url);
				return origRevoke(url);
			};
			try {
				const ticker = new Ticker(empty, "worker", 0.1);
				expect(created.length).to.equal(1);
				expect(revoked.length).to.equal(0);
				ticker.type = "timeout";
				expect(revoked).to.deep.equal([created[0]]);
				ticker.type = "worker";
				expect(created.length).to.equal(2);
				ticker.dispose();
				// Double-dispose must be a safe no-op without revoking again
				ticker.dispose();
				expect(revoked).to.deep.equal([created[0], created[1]]);
			} finally {
				URL.createObjectURL = origCreate;
				URL.revokeObjectURL = origRevoke;
			}
		});

		it("falls back to timeout on async worker error and revokes the blob URL", async () => {
			const OrigWorker = window.Worker;
			const created: string[] = [];
			const revoked: string[] = [];
			const origCreate = URL.createObjectURL.bind(URL);
			const origRevoke = URL.revokeObjectURL.bind(URL);

			URL.createObjectURL = (obj) => {
				const url = origCreate(obj);
				created.push(url);
				return url;
			};
			URL.revokeObjectURL = (url) => {
				revoked.push(url);
				return origRevoke(url);
			};

			class FailingWorker {
				static latest: FailingWorker;
				onmessage: ((ev: MessageEvent) => void) | null = null;
				onerror: ((ev: ErrorEvent) => void) | null = null;
				terminated = false;
				constructor() {
					FailingWorker.latest = this;
				}
				postMessage(): void {
					// no-op
				}
				terminate(): void {
					this.terminated = true;
				}
			}

			(window as unknown as { Worker: unknown }).Worker = FailingWorker;
			let ticker: Ticker | undefined;
			try {
				let ticked = false;
				let resolveTick!: () => void;
				const tickPromise = new Promise<void>((resolve) => {
					resolveTick = resolve;
				});
				ticker = new Ticker(
					() => {
						ticked = true;
						resolveTick();
					},
					"worker",
					0.01
				);
				expect(ticker.type).to.equal("worker");
				const worker1 = FailingWorker.latest;
				expect(worker1.onerror).to.be.a("function");
				let prevented = false;
				worker1.onerror?.({
					preventDefault: () => {
						prevented = true;
					},
				} as unknown as ErrorEvent);
				expect(prevented).to.equal(true);
				expect(worker1.terminated).to.equal(true);
				expect(revoked).to.deep.equal([created[0]]);
				expect(ticker.type).to.equal("timeout");
				await tickPromise;
				expect(ticked).to.equal(true);

				// Stale onmessage / onerror from replaced or disposed worker must not fire
				const origOnMessage = worker1.onmessage;
				let staleCalls = 0;
				const ticker2 = new Ticker(
					() => {
						staleCalls++;
					},
					"worker",
					0.1
				);
				const worker2 = FailingWorker.latest;
				const capturedOnMessage = worker2.onmessage;
				const capturedOnError = worker2.onerror;
				ticker2.dispose();
				capturedOnMessage?.({} as MessageEvent);
				capturedOnError?.({
					preventDefault: empty,
				} as unknown as ErrorEvent);
				expect(origOnMessage).to.equal(null);
				expect(staleCalls).to.equal(0);
				expect(ticker2.type).to.equal("worker");
			} finally {
				ticker?.dispose();
				(window as unknown as { Worker: unknown }).Worker = OrigWorker;
				URL.createObjectURL = origCreate;
				URL.revokeObjectURL = origRevoke;
			}
		});

		it("rejects non-finite updateInterval, clamps 32-bit timer overflow, and blocks post-dispose clock resurrection", () => {
			expect(() => new Ticker(empty, "offline", NaN)).to.throw(
				RangeError
			);
			expect(() => new Ticker(empty, "offline", Infinity)).to.throw(
				RangeError
			);

			const ticker = new Ticker(empty, "offline", 0.1);
			expect(() => {
				ticker.updateInterval = NaN;
			}).to.throw(RangeError);
			expect(() => {
				ticker.updateInterval = -Infinity;
			}).to.throw(RangeError);
			expect(ticker.updateInterval).to.equal(0.1);

			ticker.updateInterval = 1e9;
			expect(ticker.updateInterval).to.equal(2147483.647);

			// Switching type after dispose must not allocate a worker or blob URL
			const created: string[] = [];
			const origCreate = URL.createObjectURL.bind(URL);
			URL.createObjectURL = (obj) => {
				const url = origCreate(obj);
				created.push(url);
				return url;
			};
			try {
				ticker.dispose();
				ticker.type = "worker";
				ticker.type = "timeout";
				expect(ticker.type).to.equal("offline");
				expect(created.length).to.equal(0);
			} finally {
				URL.createObjectURL = origCreate;
			}
		});
	});
});
