import type {ErrorTrackerOccurrence} from './occurrence';
import type {ErrorTrackerRecord} from './record';
import type {ErrorTrackerStateChange} from './state/change';

/**
 * An error with its recent samples and its state history, newest first.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerDetail {
	error: ErrorTrackerRecord;
	occurrences: ErrorTrackerOccurrence[];
	stateChanges: ErrorTrackerStateChange[];
}
