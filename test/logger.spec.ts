import { Chalk } from "chalk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../src/logger.ts";

describe("logger", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("colors log levels and timestamps while preserving child scopes and arguments", () => {
		const output = vi.spyOn(console, "info").mockImplementation(() => {});
		const chalk = new Chalk({ level: 1 });
		const logger = createLogger("info", "root", chalk).child("discord");
		const details = { connected: true };

		logger.info("Connected", details);

		const [line, actualDetails] = output.mock.calls[0] as [string, typeof details];
		expect(line).toContain("\u001b[");
		expect(line.replace(/\u001b\[\d+m/g, "")).toContain("[INFO] [root:discord] Connected");
		expect(actualDetails).toBe(details);
	});

	it("keeps output uncolored when no Chalk instance is provided", () => {
		const output = vi.spyOn(console, "warn").mockImplementation(() => {});

		createLogger("warn").warn("Careful");

		const [line] = output.mock.calls[0] as [string];
		expect(line).toMatch(/^\d{4}-\d{2}-\d{2}T.* \[WARN\] Careful$/);
		expect(line).not.toContain("\u001b[");
	});
});
