import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import { extname, isAbsolute, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import puppeteer from "puppeteer";

export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 17112;
export const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

const DEFAULT_CHROME_PATH =
	"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const MIME_TYPES = {
	".css": "text/css; charset=utf-8",
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".map": "application/json; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".svg": "image/svg+xml",
	".txt": "text/plain; charset=utf-8",
	".wav": "audio/wav",
};

/**
 * Resolve the local Chrome executable without downloading any browser.
 */
export function resolveChromePath() {
	const candidate =
		process.env.CHROME_PATH ||
		process.env.PUPPETEER_EXECUTABLE_PATH ||
		DEFAULT_CHROME_PATH;
	if (!existsSync(candidate)) {
		throw new Error(
			`Chrome executable not found at "${candidate}". Set CHROME_PATH or PUPPETEER_EXECUTABLE_PATH.`
		);
	}
	return candidate;
}

/**
 * Start a static HTTP server bound strictly to 127.0.0.1:17112 (by default).
 */
export async function startStaticServer({
	rootDir = REPO_ROOT,
	host = DEFAULT_HOST,
	port = DEFAULT_PORT,
	extraRoutes = {},
} = {}) {
	if (host !== DEFAULT_HOST) {
		throw new Error(
			`Refusing to bind to non-loopback host "${host}". Must use "${DEFAULT_HOST}".`
		);
	}
	const resolvedRoot = resolve(rootDir);

	const server = http.createServer(async (req, res) => {
		try {
			const reqUrl = new URL(req.url || "/", `http://${host}:${port}`);
			const pathname = decodeURIComponent(reqUrl.pathname);

			if (pathname === "/favicon.ico") {
				res.writeHead(204);
				res.end();
				return;
			}

			if (Object.prototype.hasOwnProperty.call(extraRoutes, pathname)) {
				const route = extraRoutes[pathname];
				res.writeHead(200, {
					"Content-Type": route.contentType || "text/html; charset=utf-8",
					"Cache-Control": "no-store",
				});
				res.end(route.body);
				return;
			}

			if (pathname.includes("\0")) {
				res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
				res.end("Bad Request");
				return;
			}

			const strippedPath = pathname.replace(/^\/+/, "");
			const targetPath = resolve(
				resolvedRoot,
				normalize(strippedPath || "lab/harness.html")
			);
			const rel = relative(resolvedRoot, targetPath);
			if (
				rel === ".." ||
				rel.startsWith(`..${sep}`) ||
				isAbsolute(rel)
			) {
				res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
				res.end("Forbidden");
				return;
			}

			const fileStat = await stat(targetPath);
			if (!fileStat.isFile()) {
				res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
				res.end("Not Found");
				return;
			}

			const data = await readFile(targetPath);
			const mime =
				MIME_TYPES[extname(targetPath).toLowerCase()] ||
				"application/octet-stream";
			res.writeHead(200, {
				"Content-Type": mime,
				"Cache-Control": "no-store",
			});
			res.end(data);
		} catch (error) {
			const code = error && typeof error === "object" ? error.code : undefined;
			if (code === "ENOENT" || code === "ENOTDIR") {
				res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
				res.end("Not Found");
			} else {
				res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
				res.end("Internal Server Error");
			}
		}
	});

	await new Promise((resolveListen, rejectListen) => {
		const onError = (err) => {
			server.off("listening", onListening);
			rejectListen(err);
		};
		const onListening = () => {
			server.off("error", onError);
			resolveListen();
		};
		server.once("error", onError);
		server.once("listening", onListening);
		server.listen(port, host);
	});

	const close = async () => {
		if (typeof server.closeAllConnections === "function") {
			server.closeAllConnections();
		}
		await new Promise((resolveClose, rejectClose) => {
			server.close((err) => {
				if (err) {
					rejectClose(err);
				} else {
					resolveClose();
				}
			});
		});
	};

	return {
		server,
		host,
		port,
		origin: `http://${host}:${port}`,
		close,
	};
}

/**
 * Run a callback with a local static server and headless Chrome page loaded
 * with /build/Tone.js. Always closes browser and server in finally and on signals.
 */
export async function withBrowserPage(
	{
		rootDir = REPO_ROOT,
		host = DEFAULT_HOST,
		port = DEFAULT_PORT,
		htmlPath = "/lab/harness.html",
		extraRoutes = {},
	} = {},
	callback
) {
	const toneBundlePath = resolve(rootDir, "build", "Tone.js");
	if (!existsSync(toneBundlePath)) {
		throw new Error(
			`Missing ${toneBundlePath}. Run "npm run build" before executing lab suites.`
		);
	}

	const executablePath = resolveChromePath();
	const httpServer = await startStaticServer({
		rootDir,
		host,
		port,
		extraRoutes,
	});

	let browser = null;
	let page = null;
	let launchPromise = null;
	let aborted = false;
	let cleanupPromise = null;

	const cleanup = () => {
		if (cleanupPromise) {
			return cleanupPromise;
		}
		cleanupPromise = (async () => {
			const errors = [];
			if (page && !page.isClosed()) {
				try {
					await page.close();
				} catch (err) {
					errors.push(err);
				}
			}
			if (browser) {
				try {
					await browser.close();
				} catch (err) {
					errors.push(err);
				}
			}
			try {
				await httpServer.close();
			} catch (err) {
				errors.push(err);
			}
			if (errors.length > 0) {
				console.warn("Cleanup warning:", errors[0]);
			}
		})();
		return cleanupPromise;
	};

	const onSignal = (signal) => {
		aborted = true;
		Promise.resolve(launchPromise)
			.catch(() => null)
			.then((launchedBrowser) => {
				if (launchedBrowser && !browser) {
					browser = launchedBrowser;
				}
				return cleanup();
			})
			.finally(() => {
				process.exit(signal === "SIGINT" ? 130 : 143);
			});
	};

	process.once("SIGINT", onSignal);
	process.once("SIGTERM", onSignal);

	try {
		launchPromise = puppeteer.launch({
			executablePath,
			headless: true,
			handleSIGINT: false,
			handleSIGTERM: false,
			handleSIGHUP: false,
			args: [
				"--no-sandbox",
				"--disable-setuid-sandbox",
				"--autoplay-policy=no-user-gesture-required",
			],
		});
		browser = await launchPromise;
		if (aborted) {
			throw new Error("Browser launch aborted by termination signal");
		}
		page = await browser.newPage();

		const pageErrors = [];
		page.on("pageerror", (err) => {
			pageErrors.push(err instanceof Error ? err.message : String(err));
		});
		page.on("console", (msg) => {
			if (msg.type() === "error") {
				pageErrors.push(`console.error: ${msg.text()}`);
			}
		});
		page.on("response", (response) => {
			if (response.status() >= 400) {
				pageErrors.push(
					`HTTP ${response.status()} for ${response.url()}`
				);
			}
		});

		const url = `${httpServer.origin}${htmlPath}`;
		await page.goto(url, { waitUntil: "networkidle0" });
		await page.waitForFunction(() => typeof window.Tone !== "undefined", {
			timeout: 15000,
		});

		const result = await callback({
			browser,
			page,
			origin: httpServer.origin,
			url,
			pageErrors,
		});

		if (pageErrors.length > 0) {
			throw new Error(
				`Unhandled browser errors during lab run:\n${pageErrors.join("\n")}`
			);
		}
		return result;
	} finally {
		process.off("SIGINT", onSignal);
		process.off("SIGTERM", onSignal);
		await cleanup();
	}
}
