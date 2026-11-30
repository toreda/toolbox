import type {ErrorTrackerDb} from './db';

/**
 * Options for `ErrorTracker`. Only `db` is required.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerInit {
	db: ErrorTrackerDb;
	/** Samples kept per error. Default 50. */
	maxOccurrences?: number;
	/** Longest stored `data` JSON, in characters. Default 4096. */
	maxDataChars?: number;
	/** Clock, in epoch ms. Default `Date.now`. Injected so tests control time. */
	nowMs?: () => number;
	/** Called with a message when a database call fails. Default: nothing. */
	onFailure?: (message: string) => void;
}
