import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

type Value = string | number | null;

/**
 * The prepare / bind / run / all shape the toolbox's database-backed
 * classes use, over a real in-memory SQLite database.
 */
export interface SqliteDb {
	prepare(sql: string): {
		bind(...values: Value[]): {
			run(): Promise<unknown>;
			all<RowT = Record<string, unknown>>(): Promise<{results?: RowT[]}>;
		};
	};
}

/** Opens an in-memory SQLite database and runs the named `__sql` files on it. */
export function sqliteOpen(...sqlFiles: string[]): DatabaseSync {
	const db = new DatabaseSync(':memory:');
	for (const file of sqlFiles) {
		db.exec(readFileSync(join(__dirname, '../../__sql', file), 'utf8'));
	}

	return db;
}

/** Adapts a SQLite database to the shape the classes under test expect. */
export function sqliteDb(db: DatabaseSync): SqliteDb {
	return {
		prepare(sql: string) {
			const stmt = db.prepare(sql);

			return {
				bind(...values: Value[]) {
					return {
						run: async (): Promise<unknown> => stmt.run(...values),
						all: async <RowT>(): Promise<{results?: RowT[]}> => ({
							results: stmt.all(...values) as RowT[]
						})
					};
				}
			};
		}
	};
}

/** A database whose every call fails. */
export function sqliteBroken(): SqliteDb {
	return {
		prepare(): never {
			throw new Error('db is down');
		}
	};
}
