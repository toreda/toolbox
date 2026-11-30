import type {ErrorTrackerRecord} from './record';

/**
 * Result of `ErrorTracker.list`: errors, most recently seen first.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerList {
	errors: ErrorTrackerRecord[];
	/** True when more errors match than were returned. */
	hasMore: boolean;
}
