import { GuildScheduledEventStatus, SnowflakeUtil } from "discord.js";
import type { Logger } from "./logger.ts";

const MAX_TIMEOUT_MS = 2_147_483_647;

export interface ScheduledEventManagerOptions {
	startAt: number;
	endAt: number;
	status: GuildScheduledEventStatus;
	setStatus: (status: GuildScheduledEventStatus.Active | GuildScheduledEventStatus.Completed) => Promise<void>;
	onCompleted?: () => Promise<void>;
	logger: Logger;
	now?: () => number;
}

export interface RecurringScheduledEvent {
	id: string;
	status: GuildScheduledEventStatus;
	scheduledStartAt: Date | null;
	scheduledEndAt: Date | null;
	recurrenceId?: string | null;
	recurrence_id?: string | null;
	recurrenceRule?: { startAt: Date } | null;
}

/** Finds the active or next upcoming occurrence belonging to a configured recurring event. */
export function findRecurringScheduledEvent<T extends RecurringScheduledEvent>(
	events: Iterable<T>,
	recurrenceId: string,
	now = Date.now()
): T | null {
	const recurrenceStartAt =
		/^\d{17,20}$/.test(recurrenceId) ? SnowflakeUtil.timestampFrom(recurrenceId) : null;
	const matching = Array.from(events).filter((event) => {
		const linkedRecurrenceId = event.recurrenceId ?? event.recurrence_id;
		return (
			event.id === recurrenceId ||
			linkedRecurrenceId === recurrenceId ||
			(recurrenceStartAt !== null && event.recurrenceRule?.startAt.getTime() === recurrenceStartAt)
		);
	});

	const valid = matching.filter(
		(event) => event.scheduledStartAt instanceof Date && event.scheduledEndAt instanceof Date &&
			Number.isFinite(event.scheduledStartAt.getTime()) && Number.isFinite(event.scheduledEndAt.getTime()) &&
			event.scheduledStartAt.getTime() < event.scheduledEndAt.getTime()
	);
	const active = valid
		.filter((event) => event.status === GuildScheduledEventStatus.Active)
		.sort((left, right) => left.scheduledStartAt!.getTime() - right.scheduledStartAt!.getTime());
	if (active.length > 0) return active[0]!;

	const scheduled = valid
		.filter(
			(event) =>
				event.status === GuildScheduledEventStatus.Scheduled &&
				event.scheduledEndAt!.getTime() > now
		)
		.sort((left, right) => left.scheduledStartAt!.getTime() - right.scheduledStartAt!.getTime());
	return scheduled[0] ?? null;
}

/** Applies due scheduled-event status changes and keeps timers for future transitions. */
export async function manageScheduledEvent(options: ScheduledEventManagerOptions): Promise<() => void> {
	const { startAt, endAt, logger } = options;
	if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt >= endAt) {
		logger.warn("Scheduled event has invalid start or end times");
		return () => {};
	}

	const now = options.now ?? Date.now;
	let status = options.status;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let stopped = false;

	const stop = (): void => {
		stopped = true;
		if (timer) clearTimeout(timer);
		timer = undefined;
	};

	const setStatus = async (nextStatus: GuildScheduledEventStatus.Active | GuildScheduledEventStatus.Completed) => {
		if (status === nextStatus) return;
		await options.setStatus(nextStatus);
		status = nextStatus;
		logger.info(`Scheduled event status changed to ${nextStatus === GuildScheduledEventStatus.Active ? "active" : "completed"}`);
		if (nextStatus === GuildScheduledEventStatus.Completed) await options.onCompleted?.();
	};

	const reconcile = async (): Promise<void> => {
		if (stopped || status === GuildScheduledEventStatus.Canceled || status === GuildScheduledEventStatus.Completed) return;
		const currentTime = now();
		if (status === GuildScheduledEventStatus.Scheduled && currentTime >= startAt) {
			await setStatus(GuildScheduledEventStatus.Active);
		}
		if (status === GuildScheduledEventStatus.Active && currentTime >= endAt) {
			await setStatus(GuildScheduledEventStatus.Completed);
		}

		if (status !== GuildScheduledEventStatus.Scheduled && status !== GuildScheduledEventStatus.Active) return;
		const nextAt = status === GuildScheduledEventStatus.Scheduled ? startAt : endAt;
		const delay = Math.min(Math.max(0, nextAt - now()), MAX_TIMEOUT_MS);
		timer = setTimeout(() => {
			timer = undefined;
			void reconcile().catch((error: unknown) => {
				logger.error(`Unable to update scheduled event status: ${error instanceof Error ? error.message : String(error)}`);
			});
		}, delay);
	};

	await reconcile();
	return stop;
}
