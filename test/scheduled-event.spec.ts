import { GuildScheduledEventStatus } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findRecurringScheduledEvent, manageScheduledEvent } from "../src/scheduled-event.ts";
import { silentTestLogger } from "./fakes.ts";

const startAt = Date.parse("2026-11-20T00:00:00Z");
const endAt = Date.parse("2026-11-21T00:00:00Z");

afterEach(() => {
	vi.useRealTimers();
});

describe("scheduled event lifecycle", () => {
	it("resolves the active occurrence or the next occurrence in a recurrence", () => {
		const recurrenceId = "1578319950643200000";
		const active = {
			id: "active",
			recurrenceId: "series",
			status: GuildScheduledEventStatus.Active,
			scheduledStartAt: new Date(startAt),
			scheduledEndAt: new Date(endAt)
		};
		const upcoming = {
			id: "upcoming",
			recurrence_id: "series",
			status: GuildScheduledEventStatus.Scheduled,
			scheduledStartAt: new Date(endAt),
			scheduledEndAt: new Date(endAt + 86_400_000)
		};
		const linkedByRecurrenceStart = {
			id: "discord-event-id",
			status: GuildScheduledEventStatus.Scheduled,
			scheduledStartAt: new Date("2026-12-04T08:00:00.000Z"),
			scheduledEndAt: new Date("2026-12-07T07:59:00.000Z"),
			recurrenceRule: { startAt: new Date("2026-12-04T08:00:00.000Z") }
		};

		expect(findRecurringScheduledEvent([upcoming, active], "series", startAt)?.id).toBe("active");
		expect(findRecurringScheduledEvent([upcoming], "series", startAt)?.id).toBe("upcoming");
		expect(findRecurringScheduledEvent([upcoming], "other", startAt)).toBeNull();
		expect(findRecurringScheduledEvent([{ ...upcoming, scheduledEndAt: new Date(startAt) }], "series", startAt)).toBeNull();
		expect(findRecurringScheduledEvent([linkedByRecurrenceStart], recurrenceId, startAt)?.id).toBe("discord-event-id");
	});

	it("starts and completes the event at the inclusive start and end times", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(startAt - 1);
		const setStatus = vi.fn(async (_status: GuildScheduledEventStatus.Active | GuildScheduledEventStatus.Completed) => {});
		const stop = await manageScheduledEvent({
			startAt,
			endAt,
			status: GuildScheduledEventStatus.Scheduled,
			setStatus,
			logger: silentTestLogger
		});

		await vi.advanceTimersByTimeAsync(1);
		expect(setStatus).toHaveBeenNthCalledWith(1, GuildScheduledEventStatus.Active);
		await vi.advanceTimersByTimeAsync(endAt - startAt);
		expect(setStatus).toHaveBeenNthCalledWith(2, GuildScheduledEventStatus.Completed);
		stop();
	});

	it("synchronizes the next recurrence after completing an occurrence", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(startAt);
		const setStatus = vi.fn(async (_status: GuildScheduledEventStatus.Active | GuildScheduledEventStatus.Completed) => {});
		const onCompleted = vi.fn(async () => {});
		const stop = await manageScheduledEvent({
			startAt,
			endAt,
			status: GuildScheduledEventStatus.Active,
			setStatus,
			onCompleted,
			logger: silentTestLogger
		});

		await vi.advanceTimersByTimeAsync(endAt - startAt);
		expect(setStatus).toHaveBeenCalledWith(GuildScheduledEventStatus.Completed);
		expect(onCompleted).toHaveBeenCalledOnce();
		stop();
	});

	it("starts and then completes an event that has already ended", async () => {
		const setStatus = vi.fn(async (_status: GuildScheduledEventStatus.Active | GuildScheduledEventStatus.Completed) => {});
		await manageScheduledEvent({
			startAt,
			endAt,
			status: GuildScheduledEventStatus.Scheduled,
			setStatus,
			now: () => endAt,
			logger: silentTestLogger
		});

		expect(setStatus.mock.calls).toEqual([
			[GuildScheduledEventStatus.Active],
			[GuildScheduledEventStatus.Completed]
		]);
	});

	it("does not change canceled events", async () => {
		const setStatus = vi.fn(async (_status: GuildScheduledEventStatus.Active | GuildScheduledEventStatus.Completed) => {});
		await manageScheduledEvent({
			startAt,
			endAt,
			status: GuildScheduledEventStatus.Canceled,
			setStatus,
			now: () => startAt,
			logger: silentTestLogger
		});

		expect(setStatus).not.toHaveBeenCalled();
	});
});
