import type {DatabaseSync} from 'node:sqlite';
import {ErrorTracker} from '../../src/error/tracker';
import type {ErrorTrackerReport} from '../../src/error/tracker/report';
import {sqliteBroken, sqliteDb, sqliteOpen} from '../_helpers/sqlite';

/** 2026-01-01T00:20:00Z in epoch ms. */
const NOW = 1767226800000;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

type Row = Record<string, string | number | null>;

function report(overrides: Partial<ErrorTrackerReport> = {}): ErrorTrackerReport {
	return {
		component: 'dam',
		level: 'error',
		message: 'AI tagging failed',
		errorClass: 'TaggerTimeout',
		...overrides
	};
}

describe('ErrorTracker', () => {
	let sqlite: DatabaseSync;
	let now: number;
	let tracker: ErrorTracker;

	function rows(table: string): Row[] {
		return sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all() as Row[];
	}

	/** Reports once and returns the id of the error it was counted under. */
	async function seed(overrides: Partial<ErrorTrackerReport> = {}): Promise<string> {
		const result = await tracker.report(report(overrides));
		if (!result.ok) {
			throw new Error(`seed failed: ${result.code}`);
		}

		return result.value.id;
	}

	beforeEach(() => {
		sqlite = sqliteOpen(
			'create_tbl_errors.sql',
			'create_tbl_error_occurrences.sql',
			'create_tbl_error_state_changes.sql'
		);
		now = NOW;
		tracker = new ErrorTracker({db: sqliteDb(sqlite), nowMs: () => now});
	});

	afterEach(() => {
		sqlite.close();
	});

	describe('constructor', () => {
		it('uses the documented defaults', () => {
			expect(tracker.maxOccurrences).toBe(50);
			expect(tracker.maxDataChars).toBe(4096);
		});

		it.each([0, -1, 2.5, Number.NaN])('falls back to the default for a sample cap of %p', (maxOccurrences) => {
			expect(new ErrorTracker({db: sqliteDb(sqlite), maxOccurrences}).maxOccurrences).toBe(50);
		});
	});

	describe('report', () => {
		it('creates the error on the first occurrence', async () => {
			const result = await tracker.report(report());

			expect(result).toMatchObject({ok: true, value: {created: true, reopened: false}});
			const stored = rows('errors');
			expect(stored).toHaveLength(1);
			expect(stored[0]).toMatchObject({
				component: 'dam',
				errorClass: 'TaggerTimeout',
				representativeMessage: 'AI tagging failed',
				severity: 'error',
				state: 'open',
				assignedUserId: null,
				firstSeenAt: NOW,
				lastSeenAt: NOW,
				occurrenceCount: 1,
				snoozeUntil: null,
				resolvedAt: null
			});
		});

		it('counts an identical occurrence under the same error', async () => {
			const first = await tracker.report(report());
			now += MINUTE;
			const second = await tracker.report(report());

			expect(second).toMatchObject({ok: true, value: {created: false, reopened: false}});
			expect(second.ok && first.ok && second.value.id).toBe(first.ok && first.value.id);
			const stored = rows('errors');
			expect(stored).toHaveLength(1);
			expect(stored[0]).toMatchObject({occurrenceCount: 2, firstSeenAt: NOW, lastSeenAt: NOW + MINUTE});
		});

		it('collapses messages that differ only in volatile parts', async () => {
			await tracker.report(report({message: 'Asset 1234 failed after 3 attempts at 2026-01-01T00:20:00Z'}));
			await tracker.report(report({message: 'Asset 98 failed after 12 attempts at 2026-03-09T11:02:55Z'}));

			expect(rows('errors')).toHaveLength(1);
			expect(rows('errors')[0]?.occurrenceCount).toBe(2);
		});

		it('keeps the message of the first occurrence as the representative', async () => {
			await tracker.report(report({message: 'Asset 1 failed'}));
			await tracker.report(report({message: 'Asset 2 failed'}));

			expect(rows('errors')[0]?.representativeMessage).toBe('Asset 1 failed');
		});

		it.each([
			['component', {component: 'cms'}],
			['errorClass', {errorClass: 'OtherError'}],
			['message', {message: 'Something else failed'}]
		] as const)('tracks a different %s as a different error', async (_name, overrides) => {
			await tracker.report(report());
			await tracker.report(report(overrides));

			expect(rows('errors')).toHaveLength(2);
		});

		it('uses Error as the class when none is given', async () => {
			await tracker.report(report({errorClass: undefined}));

			expect(rows('errors')[0]?.errorClass).toBe('Error');
		});

		it('groups by a fingerprint override instead of the message', async () => {
			await tracker.report(report({message: 'first wording', fingerprint: {adapterId: 'tagger-a'}}));
			await tracker.report(report({message: 'entirely different', fingerprint: {adapterId: 'tagger-a'}}));
			await tracker.report(report({message: 'first wording', fingerprint: {adapterId: 'tagger-b'}}));

			expect(rows('errors').map((row) => row.occurrenceCount)).toEqual([2, 1]);
		});

		describe('severity', () => {
			it.each([
				['warn', 'error', 'error'],
				['warn', 'critical', 'critical'],
				['error', 'critical', 'critical'],
				['error', 'warn', 'error'],
				['critical', 'warn', 'critical'],
				['critical', 'error', 'critical']
			] as const)('goes from %s to %s as %s', async (first, second, expected) => {
				await tracker.report(report({level: first}));
				await tracker.report(report({level: second}));

				expect(rows('errors')[0]?.severity).toBe(expected);
			});
		});

		describe('samples', () => {
			it('stores a sample with its context', async () => {
				const id = await seed({
					correlationId: 'corr-1',
					taskId: 'task-1',
					userId: 'user-1',
					data: {assetId: 'A1', attempt: 2}
				});

				expect(rows('error_occurrences')).toEqual([
					{
						id: 1,
						errorId: id,
						timestamp: NOW,
						correlationId: 'corr-1',
						taskId: 'task-1',
						userId: 'user-1',
						dataJsonRef: '{"assetId":"A1","attempt":2}'
					}
				]);
			});

			it('stores nulls when a report has no context', async () => {
				await seed();

				expect(rows('error_occurrences')[0]).toMatchObject({
					correlationId: null,
					taskId: null,
					userId: null,
					dataJsonRef: null
				});
			});

			it('keeps only the newest samples, dropping the oldest first', async () => {
				tracker = new ErrorTracker({db: sqliteDb(sqlite), nowMs: () => now, maxOccurrences: 3});

				for (let i = 1; i <= 5; i++) {
					await tracker.report(report({correlationId: `corr-${i}`}));
				}

				expect(rows('error_occurrences').map((row) => row.correlationId)).toEqual([
					'corr-3',
					'corr-4',
					'corr-5'
				]);
				expect(rows('errors')[0]?.occurrenceCount).toBe(5);
			});

			it('trims each error on its own', async () => {
				tracker = new ErrorTracker({db: sqliteDb(sqlite), nowMs: () => now, maxOccurrences: 2});

				for (let i = 0; i < 3; i++) {
					await tracker.report(report({component: 'dam'}));
					await tracker.report(report({component: 'cms'}));
				}

				expect(rows('error_occurrences')).toHaveLength(4);
			});

			it('replaces data over the size limit with a marker', async () => {
				tracker = new ErrorTracker({db: sqliteDb(sqlite), nowMs: () => now, maxDataChars: 20});

				await tracker.report(report({data: {big: 'x'.repeat(100)}}));

				expect(JSON.parse(String(rows('error_occurrences')[0]?.dataJsonRef))).toEqual({
					_dropped: 'too_large',
					chars: 110
				});
			});

			it('replaces data that cannot be serialized with a marker', async () => {
				const circular: Record<string, unknown> = {};
				circular.self = circular;

				const result = await tracker.report(report({data: circular}));

				expect(result.ok).toBe(true);
				expect(rows('error_occurrences')[0]?.dataJsonRef).toBe('{"_dropped":"not_serializable"}');
			});
		});

		describe('input', () => {
			it.each([
				['a missing component', {component: undefined}],
				['an empty component', {component: ''}],
				['an over-long component', {component: 'c'.repeat(65)}],
				['a non-string message', {message: 5}],
				['an unknown level', {level: 'fatal'}],
				['an empty class', {errorClass: ''}],
				['an over-long class', {errorClass: 'c'.repeat(129)}]
			])('rejects %s', async (_name, overrides) => {
				const result = await tracker.report(report(overrides as Partial<ErrorTrackerReport>));

				expect(result).toEqual({ok: false, code: 'bad_input'});
				expect(rows('errors')).toHaveLength(0);
			});

			it.each([null, undefined, 'text', 5])('rejects a report of %p', async (value) => {
				expect(await tracker.report(value as unknown as ErrorTrackerReport)).toEqual({
					ok: false,
					code: 'bad_input'
				});
			});

			it('clips an over-long message', async () => {
				await tracker.report(report({message: 'm'.repeat(5000)}));

				expect(String(rows('errors')[0]?.representativeMessage)).toHaveLength(ErrorTracker.MessageMaxLength);
			});

			it('stores text holding SQL as plain text', async () => {
				const message = `x'); DROP TABLE errors; --`;

				await tracker.report(report({message}));

				expect(rows('errors')[0]?.representativeMessage).toBe(message);
			});
		});

		describe('failure', () => {
			it('returns db_error and reports the failure when the database throws', async () => {
				const onFailure = jest.fn();
				const broken = new ErrorTracker({db: sqliteBroken(), onFailure});

				expect(await broken.report(report())).toEqual({ok: false, code: 'db_error'});
				expect(onFailure).toHaveBeenCalledTimes(1);
				expect(onFailure.mock.calls[0][0]).toContain('db is down');
			});

			it('does not throw when the failure handler throws', async () => {
				const broken = new ErrorTracker({
					db: sqliteBroken(),
					onFailure: () => {
						throw new Error('handler is down too');
					}
				});

				await expect(broken.report(report())).resolves.toEqual({ok: false, code: 'db_error'});
			});
		});
	});

	describe('state changes', () => {
		describe('ack', () => {
			it('marks the error acked and audits the change', async () => {
				const id = await seed();
				now += MINUTE;

				const result = await tracker.ack(id, 'user-1', 'looking into it');

				expect(result).toMatchObject({ok: true, value: {id, state: 'acked'}});
				expect(rows('error_state_changes')).toEqual([
					{
						id: 1,
						errorId: id,
						actorUserId: 'user-1',
						action: 'acked',
						timestamp: NOW + MINUTE,
						notes: 'looking into it'
					}
				]);
			});

			it('stays acked when the error fires again', async () => {
				const id = await seed();
				await tracker.ack(id, 'user-1');

				const again = await tracker.report(report());

				expect(again).toMatchObject({ok: true, value: {reopened: false}});
				expect(rows('errors')[0]).toMatchObject({state: 'acked', occurrenceCount: 2});
			});

			it('ends a snooze', async () => {
				const id = await seed();
				await tracker.snooze(id, 'user-1', HOUR);

				await tracker.ack(id, 'user-1');

				expect(rows('errors')[0]).toMatchObject({state: 'acked', snoozeUntil: null});
			});
		});

		describe('resolve', () => {
			it('marks the error resolved with the time', async () => {
				const id = await seed();
				now += MINUTE;

				const result = await tracker.resolve(id, 'user-1');

				expect(result).toMatchObject({ok: true, value: {state: 'resolved', resolvedAt: NOW + MINUTE}});
			});

			it('re-opens when the error fires again, and audits the re-open', async () => {
				const id = await seed();
				await tracker.resolve(id, 'user-1');
				now += HOUR;

				const again = await tracker.report(report());

				expect(again).toMatchObject({ok: true, value: {id, created: false, reopened: true}});
				expect(rows('errors')[0]).toMatchObject({state: 'open', resolvedAt: null, occurrenceCount: 2});
				expect(rows('error_state_changes').map((row) => [row.action, row.actorUserId, row.timestamp])).toEqual([
					['resolved', 'user-1', NOW],
					['reopened', null, NOW + HOUR]
				]);
			});

			it('goes open, acked, resolved, then open again on a new occurrence', async () => {
				const id = await seed();
				await tracker.ack(id, 'user-1');
				await tracker.resolve(id, 'user-1');
				await tracker.report(report());

				expect(rows('errors')[0]?.state).toBe('open');
			});
		});

		describe('snooze', () => {
			it('snoozes the error until the duration has passed', async () => {
				const id = await seed();

				const result = await tracker.snooze(id, 'user-1', HOUR, 'known issue');

				expect(result).toMatchObject({ok: true, value: {state: 'snoozed', snoozeUntil: NOW + HOUR}});
				expect(rows('error_state_changes')[0]).toMatchObject({action: 'snoozed', notes: 'known issue'});
			});

			it('stays snoozed when the error fires inside the window', async () => {
				const id = await seed();
				await tracker.snooze(id, 'user-1', HOUR);
				now += 30 * MINUTE;

				const again = await tracker.report(report());

				expect(again).toMatchObject({ok: true, value: {reopened: false}});
				expect(rows('errors')[0]).toMatchObject({state: 'snoozed', snoozeUntil: NOW + HOUR});
			});

			it('reads as open once the window has passed, without the row being rewritten', async () => {
				const id = await seed();
				await tracker.snooze(id, 'user-1', HOUR);
				now += HOUR;

				const read = await tracker.get(id);

				expect(read).toMatchObject({ok: true, value: {error: {state: 'open', snoozeUntil: null}}});
				expect(rows('errors')[0]?.state).toBe('snoozed');
			});

			it('is corrected to open by the next occurrence after the window', async () => {
				const id = await seed();
				await tracker.snooze(id, 'user-1', HOUR);
				now += 2 * HOUR;

				const again = await tracker.report(report());

				expect(again).toMatchObject({ok: true, value: {reopened: true}});
				expect(rows('errors')[0]).toMatchObject({state: 'open', snoozeUntil: null});
				expect(rows('error_state_changes').map((row) => row.action)).toEqual(['snoozed', 'reopened']);
			});

			it.each([
				['zero', 0],
				['negative', -HOUR],
				['under a minute', MINUTE - 1],
				['over 30 days', ErrorTracker.SnoozeMaxMs + 1],
				['a fraction', HOUR + 0.5],
				['not a number', Number.NaN]
			])('rejects a duration that is %s', async (_name, duration) => {
				const id = await seed();

				expect(await tracker.snooze(id, 'user-1', duration)).toEqual({ok: false, code: 'bad_input'});
				expect(rows('errors')[0]?.state).toBe('open');
			});

			it.each([ErrorTracker.SnoozeMinMs, ErrorTracker.SnoozeMaxMs])('accepts a duration of %i ms', async (duration) => {
				const id = await seed();

				expect((await tracker.snooze(id, 'user-1', duration)).ok).toBe(true);
			});
		});

		describe('assign', () => {
			it('assigns the error without changing its state', async () => {
				const id = await seed();

				const result = await tracker.assign(id, 'user-1', 'user-2');

				expect(result).toMatchObject({ok: true, value: {assignedUserId: 'user-2', state: 'open'}});
				expect(rows('error_state_changes')[0]).toMatchObject({action: 'assigned', actorUserId: 'user-1'});
			});

			it('clears the assignment with null', async () => {
				const id = await seed();
				await tracker.assign(id, 'user-1', 'user-2');

				const result = await tracker.assign(id, 'user-1', null);

				expect(result).toMatchObject({ok: true, value: {assignedUserId: null}});
			});

			it.each(['', 'u'.repeat(129), 5, undefined])('rejects an assignee of %p', async (assignee) => {
				const id = await seed();

				expect(await tracker.assign(id, 'user-1', assignee as unknown as string)).toEqual({
					ok: false,
					code: 'bad_input'
				});
			});
		});

		describe('every change', () => {
			const changes: [string, (t: ErrorTracker, id: string, actor: string, notes?: string) => Promise<{ok: boolean}>][] = [
				['ack', (t, id, actor, notes) => t.ack(id, actor, notes)],
				['snooze', (t, id, actor, notes) => t.snooze(id, actor, HOUR, notes)],
				['resolve', (t, id, actor, notes) => t.resolve(id, actor, notes)],
				['assign', (t, id, actor, notes) => t.assign(id, actor, 'user-2', notes)]
			];

			it.each(changes)('%s returns not_found for an unknown id and audits nothing', async (_name, change) => {
				expect(await change(tracker, 'no-such-id', 'user-1')).toEqual({ok: false, code: 'not_found'});
				expect(rows('error_state_changes')).toHaveLength(0);
			});

			it.each(changes)('%s rejects a missing actor', async (_name, change) => {
				const id = await seed();

				expect(await change(tracker, id, '')).toEqual({ok: false, code: 'bad_input'});
				expect(rows('error_state_changes')).toHaveLength(0);
			});

			it.each(changes)('%s rejects over-long notes', async (_name, change) => {
				const id = await seed();

				expect(await change(tracker, id, 'user-1', 'n'.repeat(1001))).toEqual({ok: false, code: 'bad_input'});
			});

			it.each(changes)('%s returns db_error when the database throws', async (_name, change) => {
				const onFailure = jest.fn();
				const broken = new ErrorTracker({db: sqliteBroken(), onFailure});

				expect(await change(broken, 'some-id', 'user-1')).toEqual({ok: false, code: 'db_error'});
				expect(onFailure).toHaveBeenCalledTimes(1);
			});
		});
	});

	describe('get', () => {
		it('returns the error with its samples and state history, newest first', async () => {
			const id = await seed({correlationId: 'corr-1'});
			now += MINUTE;
			await tracker.report(report({correlationId: 'corr-2'}));
			await tracker.ack(id, 'user-1');
			await tracker.assign(id, 'user-1', 'user-2');

			const result = await tracker.get(id);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.error).toMatchObject({id, occurrenceCount: 2, state: 'acked'});
				expect(result.value.occurrences.map((o) => o.correlationId)).toEqual(['corr-2', 'corr-1']);
				expect(result.value.stateChanges.map((c) => c.action)).toEqual(['assigned', 'acked']);
			}
		});

		it('returns not_found for an unknown id', async () => {
			expect(await tracker.get('no-such-id')).toEqual({ok: false, code: 'not_found'});
		});

		it.each(['', 'i'.repeat(129), 5, null])('rejects an id of %p', async (id) => {
			expect(await tracker.get(id as unknown as string)).toEqual({ok: false, code: 'bad_input'});
		});

		it('returns db_error when the database throws', async () => {
			const broken = new ErrorTracker({db: sqliteBroken()});

			expect(await broken.get('some-id')).toEqual({ok: false, code: 'db_error'});
		});
	});

	describe('list', () => {
		async function messages(filter?: Parameters<ErrorTracker['list']>[0]): Promise<string[]> {
			const result = await tracker.list(filter);
			if (!result.ok) {
				throw new Error(`list failed: ${result.code}`);
			}

			return result.value.errors.map((error) => error.representativeMessage);
		}

		it('returns an empty list when nothing was reported', async () => {
			expect(await tracker.list()).toEqual({ok: true, value: {errors: [], hasMore: false}});
		});

		it('lists errors most recently seen first', async () => {
			await seed({message: 'alpha failed'});
			now += MINUTE;
			await seed({message: 'beta failed'});
			now += MINUTE;
			await seed({message: 'alpha failed'});

			expect(await messages()).toEqual(['alpha failed', 'beta failed']);
		});

		it('filters by component', async () => {
			await seed({component: 'dam', message: 'in dam'});
			await seed({component: 'cms', message: 'in cms'});

			expect(await messages({component: 'cms'})).toEqual(['in cms']);
		});

		it('filters by severity', async () => {
			await seed({level: 'warn', message: 'a warning'});
			await seed({level: 'critical', message: 'a crisis'});

			expect(await messages({severity: 'critical'})).toEqual(['a crisis']);
		});

		it('filters by state', async () => {
			await seed({message: 'left open'});
			const acked = await seed({message: 'was acked'});
			await tracker.ack(acked, 'user-1');

			expect(await messages({state: 'acked'})).toEqual(['was acked']);
			expect(await messages({state: 'open'})).toEqual(['left open']);
		});

		it('treats a snooze that has run out as open when filtering by state', async () => {
			const id = await seed({message: 'was snoozed'});
			await tracker.snooze(id, 'user-1', HOUR);

			expect(await messages({state: 'snoozed'})).toEqual(['was snoozed']);
			expect(await messages({state: 'open'})).toEqual([]);

			now += HOUR;

			expect(await messages({state: 'snoozed'})).toEqual([]);
			expect(await messages({state: 'open'})).toEqual(['was snoozed']);
			const listed = await tracker.list({state: 'open'});
			expect(listed.ok && listed.value.errors[0]).toMatchObject({state: 'open', snoozeUntil: null});
		});

		it('filters by assignee', async () => {
			await seed({message: 'unassigned'});
			const id = await seed({message: 'assigned'});
			await tracker.assign(id, 'user-1', 'user-2');

			expect(await messages({assignedUserId: 'user-2'})).toEqual(['assigned']);
		});

		it('filters by when the error was last seen', async () => {
			await seed({message: 'early'});
			now += HOUR;
			await seed({message: 'middle'});
			now += HOUR;
			await seed({message: 'late'});

			expect(await messages({since: NOW + HOUR})).toEqual(['late', 'middle']);
			expect(await messages({until: NOW + HOUR})).toEqual(['middle', 'early']);
			expect(await messages({since: NOW + HOUR, until: NOW + HOUR})).toEqual(['middle']);
		});

		it('filters by text in the message, ignoring case', async () => {
			await seed({message: 'Tagger timed out'});
			await seed({message: 'Upload rejected'});

			expect(await messages({text: 'TIMED'})).toEqual(['Tagger timed out']);
		});

		it('matches LIKE wildcards in the text literally', async () => {
			await seed({message: 'disk at 100% full'});
			await seed({message: 'disk at 100 units'});
			await seed({message: 'file_name missing'});
			await seed({message: 'filename missing'});

			expect(await messages({text: '100%'})).toEqual(['disk at 100% full']);
			expect(await messages({text: 'file_name'})).toEqual(['file_name missing']);
		});

		it('combines filters with AND', async () => {
			await seed({component: 'dam', level: 'warn', message: 'dam warn'});
			await seed({component: 'dam', level: 'error', message: 'dam error'});
			await seed({component: 'cms', level: 'error', message: 'cms error'});

			expect(await messages({component: 'dam', severity: 'error'})).toEqual(['dam error']);
		});

		it('pages with limit and offset, and says when more match', async () => {
			for (let i = 1; i <= 5; i++) {
				now += MINUTE;
				await seed({message: `failure ${'x'.repeat(i)}`, errorClass: `Class${i}`});
			}

			const first = await tracker.list({limit: 2});
			const last = await tracker.list({limit: 2, offset: 4});

			expect(first.ok && first.value.errors.map((e) => e.errorClass)).toEqual(['Class5', 'Class4']);
			expect(first.ok && first.value.hasMore).toBe(true);
			expect(last.ok && last.value.errors.map((e) => e.errorClass)).toEqual(['Class1']);
			expect(last.ok && last.value.hasMore).toBe(false);
		});

		it('caps the limit', async () => {
			const bound: unknown[][] = [];
			const spied = new ErrorTracker({
				db: {
					prepare: (sql: string) => {
						const stmt = sqliteDb(sqlite).prepare(sql);

						return {
							bind: (...values: (string | number | null)[]) => {
								bound.push(values);

								return stmt.bind(...values);
							}
						};
					}
				}
			});

			await spied.list({limit: 100000});

			expect(bound[0]).toEqual([ErrorTracker.ListMaxLimit + 1, 0]);
		});

		it.each([
			['an unknown severity', {severity: 'fatal'}],
			['an unknown state', {state: 'closed'}],
			['an empty component', {component: ''}],
			['over-long text', {text: 't'.repeat(201)}],
			['a negative since', {since: -1}],
			['a non-number until', {until: 'now'}],
			['a zero limit', {limit: 0}],
			['a fractional limit', {limit: 1.5}],
			['a negative offset', {offset: -1}]
		])('rejects %s', async (_name, filter) => {
			expect(await tracker.list(filter as Parameters<ErrorTracker['list']>[0])).toEqual({
				ok: false,
				code: 'bad_input'
			});
		});

		it('returns db_error when the database throws', async () => {
			const broken = new ErrorTracker({db: sqliteBroken()});

			expect(await broken.list()).toEqual({ok: false, code: 'db_error'});
		});
	});
});
