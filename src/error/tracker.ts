import type {ErrorTrackerDb} from './tracker/db';
import type {ErrorTrackerDetail} from './tracker/detail';
import {errorTrackerFingerprint} from './tracker/fingerprint';
import type {ErrorTrackerInit} from './tracker/init';
import type {ErrorTrackerList} from './tracker/list';
import type {ErrorTrackerListFilter} from './tracker/list/filter';
import type {ErrorTrackerOccurrence} from './tracker/occurrence';
import type {ErrorTrackerOutcome} from './tracker/outcome';
import type {ErrorTrackerRecord} from './tracker/record';
import type {ErrorTrackerReport} from './tracker/report';
import type {ErrorTrackerReported} from './tracker/reported';
import {errorTrackerSeverities} from './tracker/severity';
import {type ErrorTrackerState, errorTrackerStates} from './tracker/state';
import type {ErrorTrackerStateAction} from './tracker/state/action';
import type {ErrorTrackerStateChange} from './tracker/state/change';

type Value = string | number | null;

const BAD_INPUT = {ok: false, code: 'bad_input'} as const;
const NOT_FOUND = {ok: false, code: 'not_found'} as const;
const DB_ERROR = {ok: false, code: 'db_error'} as const;

const COLUMNS =
	'id, fingerprint, component, errorClass, representativeMessage, severity, state, ' +
	'assignedUserId, firstSeenAt, lastSeenAt, occurrenceCount, snoozeUntil, resolvedAt';

/**
 * The state of a row as read: a snooze that has run out reads as open. The
 * expression takes one bound argument, the current time.
 */
const EFFECTIVE_STATE = `CASE WHEN state = 'snoozed' AND snoozeUntil <= ? THEN 'open' ELSE state END`;

function isString(value: unknown, max: number): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= max;
}

function isOptionalString(value: unknown, max: number): value is string | undefined {
	return value === undefined || isString(value, max);
}

function positiveInt(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback;
}

function isTime(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Text or `null`, clipped. For optional columns that are stored as given. */
function optional(value: unknown, max: number): string | null {
	return typeof value === 'string' && value.length > 0 ? value.slice(0, max) : null;
}

/**
 * Error tracking: one record per unique error, with incident state.
 *
 * - **Ingest.** `report` computes a fingerprint and counts the occurrence
 *   under the error with that fingerprint, creating it on first sight. A
 *   burst of identical errors costs one row and a counter.
 * - **Samples.** Each occurrence is stored as a sample, and each error keeps
 *   only its newest samples.
 * - **State.** `ack`, `snooze`, `resolve` and `assign` change an error's
 *   state. Every change is audited. A resolved error re-opens when it fires
 *   again.
 * - **Query.** `list` filters errors; `get` returns one with its samples
 *   and state history.
 *
 * Tables are created by `__sql/create_tbl_errors.sql`,
 * `create_tbl_error_occurrences.sql` and `create_tbl_error_state_changes.sql`.
 * Statements use only anonymous `?` placeholders, bound in order, so any
 * SQLite driver can run them.
 *
 * No method throws. Reporting an error must never turn into a second error,
 * so a failed database call is passed to `onFailure` and returned as
 * `db_error`.
 *
 * Time-dependent state is computed when read: a snooze that has run out
 * reads as open without any job rewriting the row. The next occurrence
 * corrects the stored value.
 *
 * @category Error Tracker
 */
export class ErrorTracker {
	public static readonly ComponentMaxLength = 64;
	public static readonly ClassMaxLength = 128;
	public static readonly MessageMaxLength = 2000;
	public static readonly IdMaxLength = 128;
	public static readonly NotesMaxLength = 1000;
	public static readonly TextMaxLength = 200;
	public static readonly ListDefaultLimit = 50;
	public static readonly ListMaxLimit = 200;
	/** State changes returned by `get`. */
	public static readonly StateChangesLimit = 100;
	/** Shortest and longest snooze, in milliseconds: one minute and 30 days. */
	public static readonly SnoozeMinMs = 60 * 1000;
	public static readonly SnoozeMaxMs = 30 * 24 * 60 * 60 * 1000;

	/** Samples kept per error. */
	public readonly maxOccurrences: number;
	/** Longest stored `data` JSON, in characters. */
	public readonly maxDataChars: number;

	private readonly db: ErrorTrackerDb;
	private readonly nowMs: () => number;
	private readonly onFailure: (message: string) => void;

	constructor(init: ErrorTrackerInit) {
		this.db = init.db;
		this.maxOccurrences = positiveInt(init.maxOccurrences, 50);
		this.maxDataChars = positiveInt(init.maxDataChars, 4096);
		this.nowMs = typeof init.nowMs === 'function' ? init.nowMs : Date.now;
		this.onFailure = typeof init.onFailure === 'function' ? init.onFailure : (): void => undefined;
	}

	/**
	 * Counts one occurrence of an error.
	 *
	 * The first occurrence of a fingerprint creates the error. Later ones
	 * add to its count, move `lastSeenAt`, and raise its severity when they
	 * are more severe. An occurrence re-opens a resolved error, and ends a
	 * snooze that has run out. An acked error stays acked.
	 */
	public async report(report: ErrorTrackerReport): Promise<ErrorTrackerOutcome<ErrorTrackerReported>> {
		if (
			typeof report !== 'object' ||
			report === null ||
			!isString(report.component, ErrorTracker.ComponentMaxLength) ||
			typeof report.message !== 'string' ||
			!errorTrackerSeverities.includes(report.level) ||
			!isOptionalString(report.errorClass, ErrorTracker.ClassMaxLength)
		) {
			return BAD_INPUT;
		}

		const now = this.nowMs();
		const errorClass = report.errorClass ?? 'Error';
		const fingerprint = errorTrackerFingerprint({
			component: report.component,
			errorClass,
			message: report.message,
			fingerprint: report.fingerprint
		});

		try {
			// Read before the write only to learn what the write will change, for
			// the audit entry. The upsert below is correct without it.
			const before = await this.all<Pick<ErrorTrackerRecord, 'state' | 'snoozeUntil'>>(
				`SELECT state, snoozeUntil FROM errors WHERE fingerprint = ?`,
				[fingerprint]
			);
			const prior = before[0];
			const reopened =
				prior !== undefined &&
				(prior.state === 'resolved' ||
					(prior.state === 'snoozed' && prior.snoozeUntil !== null && prior.snoozeUntil <= now));

			// Every right-hand side below reads the row as it was before the update.
			const rows = await this.all<{id: string}>(
				`INSERT INTO errors (id, fingerprint, component, errorClass, representativeMessage, severity, state, firstSeenAt, lastSeenAt, occurrenceCount) ` +
					`VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, 1) ` +
					`ON CONFLICT (fingerprint) DO UPDATE SET ` +
					`occurrenceCount = occurrenceCount + 1, ` +
					`lastSeenAt = excluded.lastSeenAt, ` +
					`severity = CASE WHEN excluded.severity = 'critical' OR (excluded.severity = 'error' AND severity = 'warn') THEN excluded.severity ELSE severity END, ` +
					`state = CASE WHEN state = 'resolved' OR (state = 'snoozed' AND snoozeUntil <= excluded.lastSeenAt) THEN 'open' ELSE state END, ` +
					`resolvedAt = CASE WHEN state = 'resolved' THEN NULL ELSE resolvedAt END, ` +
					`snoozeUntil = CASE WHEN state = 'snoozed' AND snoozeUntil > excluded.lastSeenAt THEN snoozeUntil ELSE NULL END ` +
					`RETURNING id`,
				[
					crypto.randomUUID(),
					fingerprint,
					report.component,
					errorClass,
					report.message.slice(0, ErrorTracker.MessageMaxLength),
					report.level,
					now,
					now
				]
			);

			const id = rows[0]?.id;
			if (typeof id !== 'string') {
				this.fail('report', 'upsert returned no id');

				return DB_ERROR;
			}

			await this.run(
				`INSERT INTO error_occurrences (errorId, timestamp, correlationId, taskId, userId, dataJsonRef) VALUES (?, ?, ?, ?, ?, ?)`,
				[
					id,
					now,
					optional(report.correlationId, ErrorTracker.IdMaxLength),
					optional(report.taskId, ErrorTracker.IdMaxLength),
					optional(report.userId, ErrorTracker.IdMaxLength),
					this.dataJson(report.data)
				]
			);

			// Oldest samples go first once an error has more than it may keep.
			await this.run(
				`DELETE FROM error_occurrences WHERE errorId = ? AND id NOT IN ` +
					`(SELECT id FROM error_occurrences WHERE errorId = ? ORDER BY id DESC LIMIT ?)`,
				[id, id, this.maxOccurrences]
			);

			if (reopened) {
				await this.audit(id, null, 'reopened', now, null);
			}

			return {ok: true, value: {id, fingerprint, created: prior === undefined, reopened}};
		} catch (e: unknown) {
			this.fail('report', e);

			return DB_ERROR;
		}
	}

	/**
	 * Lists errors, most recently seen first.
	 */
	public async list(filter: ErrorTrackerListFilter = {}): Promise<ErrorTrackerOutcome<ErrorTrackerList>> {
		if (
			typeof filter !== 'object' ||
			filter === null ||
			!isOptionalString(filter.component, ErrorTracker.ComponentMaxLength) ||
			!isOptionalString(filter.assignedUserId, ErrorTracker.IdMaxLength) ||
			!isOptionalString(filter.text, ErrorTracker.TextMaxLength) ||
			(filter.severity !== undefined && !errorTrackerSeverities.includes(filter.severity)) ||
			(filter.state !== undefined && !errorTrackerStates.includes(filter.state)) ||
			(filter.since !== undefined && !isTime(filter.since)) ||
			(filter.until !== undefined && !isTime(filter.until)) ||
			(filter.limit !== undefined && !(Number.isInteger(filter.limit) && filter.limit > 0)) ||
			(filter.offset !== undefined && !(Number.isInteger(filter.offset) && filter.offset >= 0))
		) {
			return BAD_INPUT;
		}

		const now = this.nowMs();
		const where: string[] = [];
		const args: Value[] = [];

		if (filter.component !== undefined) {
			where.push('component = ?');
			args.push(filter.component);
		}

		if (filter.severity !== undefined) {
			where.push('severity = ?');
			args.push(filter.severity);
		}

		if (filter.state !== undefined) {
			where.push(`${EFFECTIVE_STATE} = ?`);
			args.push(now, filter.state);
		}

		if (filter.assignedUserId !== undefined) {
			where.push('assignedUserId = ?');
			args.push(filter.assignedUserId);
		}

		if (filter.since !== undefined) {
			where.push('lastSeenAt >= ?');
			args.push(filter.since);
		}

		if (filter.until !== undefined) {
			where.push('lastSeenAt <= ?');
			args.push(filter.until);
		}

		if (filter.text !== undefined) {
			// The text is matched literally: LIKE's own wildcards are escaped.
			where.push(`representativeMessage LIKE ? ESCAPE '\\'`);
			args.push(`%${filter.text.replace(/[\\%_]/g, (ch: string): string => `\\${ch}`)}%`);
		}

		const limit = Math.min(filter.limit ?? ErrorTracker.ListDefaultLimit, ErrorTracker.ListMaxLimit);

		try {
			// One row past the limit shows whether more errors match.
			const rows = await this.all<ErrorTrackerRecord>(
				`SELECT ${COLUMNS} FROM errors` +
					(where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '') +
					` ORDER BY lastSeenAt DESC, id ASC LIMIT ? OFFSET ?`,
				[...args, limit + 1, filter.offset ?? 0]
			);

			const hasMore = rows.length > limit;
			const errors = (hasMore ? rows.slice(0, limit) : rows).map((row) => ErrorTracker.asRead(row, now));

			return {ok: true, value: {errors, hasMore}};
		} catch (e: unknown) {
			this.fail('list', e);

			return DB_ERROR;
		}
	}

	/**
	 * Reads one error with its samples and its state history, newest first.
	 */
	public async get(id: string): Promise<ErrorTrackerOutcome<ErrorTrackerDetail>> {
		if (!isString(id, ErrorTracker.IdMaxLength)) {
			return BAD_INPUT;
		}

		try {
			const rows = await this.all<ErrorTrackerRecord>(`SELECT ${COLUMNS} FROM errors WHERE id = ?`, [id]);
			const row = rows[0];
			if (row === undefined) {
				return NOT_FOUND;
			}

			const occurrences = await this.all<ErrorTrackerOccurrence>(
				`SELECT id, errorId, timestamp, correlationId, taskId, userId, dataJsonRef ` +
					`FROM error_occurrences WHERE errorId = ? ORDER BY id DESC LIMIT ?`,
				[id, this.maxOccurrences]
			);
			const stateChanges = await this.all<ErrorTrackerStateChange>(
				`SELECT id, errorId, actorUserId, action, timestamp, notes ` +
					`FROM error_state_changes WHERE errorId = ? ORDER BY id DESC LIMIT ?`,
				[id, ErrorTracker.StateChangesLimit]
			);

			return {ok: true, value: {error: ErrorTracker.asRead(row, this.nowMs()), occurrences, stateChanges}};
		} catch (e: unknown) {
			this.fail('get', e);

			return DB_ERROR;
		}
	}

	/**
	 * Acknowledges an error: someone has seen it. Ends any snooze.
	 */
	public async ack(id: string, actorUserId: string, notes?: string): Promise<ErrorTrackerOutcome<ErrorTrackerRecord>> {
		return this.change(
			id,
			actorUserId,
			notes,
			'acked',
			`state = 'acked', snoozeUntil = NULL, resolvedAt = NULL`,
			[]
		);
	}

	/**
	 * Snoozes an error for `durationMs`. It reads as open again once the
	 * time has passed.
	 *
	 * @param durationMs	Between `SnoozeMinMs` and `SnoozeMaxMs`.
	 */
	public async snooze(
		id: string,
		actorUserId: string,
		durationMs: number,
		notes?: string
	): Promise<ErrorTrackerOutcome<ErrorTrackerRecord>> {
		if (
			!Number.isInteger(durationMs) ||
			durationMs < ErrorTracker.SnoozeMinMs ||
			durationMs > ErrorTracker.SnoozeMaxMs
		) {
			return BAD_INPUT;
		}

		return this.change(
			id,
			actorUserId,
			notes,
			'snoozed',
			`state = 'snoozed', snoozeUntil = ?, resolvedAt = NULL`,
			[this.nowMs() + durationMs]
		);
	}

	/**
	 * Marks an error resolved. It re-opens if it fires again.
	 */
	public async resolve(
		id: string,
		actorUserId: string,
		notes?: string
	): Promise<ErrorTrackerOutcome<ErrorTrackerRecord>> {
		return this.change(
			id,
			actorUserId,
			notes,
			'resolved',
			`state = 'resolved', resolvedAt = ?, snoozeUntil = NULL`,
			[this.nowMs()]
		);
	}

	/**
	 * Assigns an error to a user, or to nobody. Its state does not change.
	 *
	 * @param assigneeUserId	The user to assign, or `null` to clear the assignment.
	 */
	public async assign(
		id: string,
		actorUserId: string,
		assigneeUserId: string | null,
		notes?: string
	): Promise<ErrorTrackerOutcome<ErrorTrackerRecord>> {
		if (assigneeUserId !== null && !isString(assigneeUserId, ErrorTracker.IdMaxLength)) {
			return BAD_INPUT;
		}

		return this.change(id, actorUserId, notes, 'assigned', `assignedUserId = ?`, [assigneeUserId]);
	}

	/**
	 * Applies one state change and audits it.
	 *
	 * @param set		The `SET` clause. Fixed text from this class, never input.
	 * @param setArgs	Arguments bound to the placeholders in `set`.
	 */
	private async change(
		id: string,
		actorUserId: string,
		notes: string | undefined,
		action: ErrorTrackerStateAction,
		set: string,
		setArgs: Value[]
	): Promise<ErrorTrackerOutcome<ErrorTrackerRecord>> {
		if (
			!isString(id, ErrorTracker.IdMaxLength) ||
			!isString(actorUserId, ErrorTracker.IdMaxLength) ||
			!isOptionalString(notes, ErrorTracker.NotesMaxLength)
		) {
			return BAD_INPUT;
		}

		const now = this.nowMs();

		try {
			const rows = await this.all<ErrorTrackerRecord>(
				`UPDATE errors SET ${set} WHERE id = ? RETURNING ${COLUMNS}`,
				[...setArgs, id]
			);
			const row = rows[0];
			if (row === undefined) {
				return NOT_FOUND;
			}

			await this.audit(id, actorUserId, action, now, notes ?? null);

			return {ok: true, value: ErrorTracker.asRead(row, now)};
		} catch (e: unknown) {
			this.fail(action, e);

			return DB_ERROR;
		}
	}

	private async audit(
		errorId: string,
		actorUserId: string | null,
		action: ErrorTrackerStateAction,
		timestamp: number,
		notes: string | null
	): Promise<void> {
		await this.run(
			`INSERT INTO error_state_changes (errorId, actorUserId, action, timestamp, notes) VALUES (?, ?, ?, ?, ?)`,
			[errorId, actorUserId, action, timestamp, notes]
		);
	}

	/** A row as callers see it: a snooze that has run out reads as open. */
	private static asRead(row: ErrorTrackerRecord, now: number): ErrorTrackerRecord {
		if (row.state === 'snoozed' && row.snoozeUntil !== null && row.snoozeUntil <= now) {
			const state: ErrorTrackerState = 'open';

			return {...row, state, snoozeUntil: null};
		}

		return row;
	}

	/** The `data` of a report as JSON text, a size marker when too large, or `null`. */
	private dataJson(data: unknown): string | null {
		if (typeof data !== 'object' || data === null) {
			return null;
		}

		let json: string;
		try {
			json = JSON.stringify(data);
		} catch {
			return JSON.stringify({_dropped: 'not_serializable'});
		}

		if (typeof json !== 'string') {
			return null;
		}

		return json.length > this.maxDataChars ? JSON.stringify({_dropped: 'too_large', chars: json.length}) : json;
	}

	private async run(sql: string, args: Value[]): Promise<void> {
		await this.db
			.prepare(sql)
			.bind(...args)
			.run();
	}

	private async all<RowT>(sql: string, args: Value[]): Promise<RowT[]> {
		const result = await this.db
			.prepare(sql)
			.bind(...args)
			.all<RowT>();

		return Array.isArray(result?.results) ? result.results : [];
	}

	private fail(op: string, e: unknown): void {
		const msg = e instanceof Error ? e.message : String(e);

		try {
			this.onFailure(`ErrorTracker.${op} failed: ${msg}`);
		} catch {
			// A failing failure handler has nowhere left to report to.
		}
	}
}
