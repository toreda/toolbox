/**
 * The database calls `ErrorTracker` makes: prepare a statement, bind its
 * arguments, then run it or read its rows. A Cloudflare D1 database
 * satisfies this as is. Any other SQLite-compatible store can be adapted
 * to it.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerDb {
	prepare(sql: string): {
		bind(...values: (string | number | null)[]): {
			run(): Promise<unknown>;
			all<RowT = Record<string, unknown>>(): Promise<{results?: RowT[]}>;
		};
	};
}
