import type {ErrorTrackerSeverity} from './severity';
import type {ErrorTrackerState} from './state';

/**
 * One unique error: a row of the `errors` table. Times are epoch
 * milliseconds.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerRecord {
	id: string;
	fingerprint: string;
	component: string;
	errorClass: string;
	/** Message of the first occurrence. */
	representativeMessage: string;
	severity: ErrorTrackerSeverity;
	/** Current state. A snooze that has run out reads as `open`. */
	state: ErrorTrackerState;
	assignedUserId: string | null;
	firstSeenAt: number;
	lastSeenAt: number;
	occurrenceCount: number;
	snoozeUntil: number | null;
	resolvedAt: number | null;
}
