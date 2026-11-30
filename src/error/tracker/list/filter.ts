import type {ErrorTrackerSeverity} from '../severity';
import type {ErrorTrackerState} from '../state';

/**
 * Filters for `ErrorTracker.list`. Every filter is optional and they
 * combine with AND.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerListFilter {
	component?: string;
	severity?: ErrorTrackerSeverity;
	/** Matches the state as read, so `open` includes snoozes that have run out. */
	state?: ErrorTrackerState;
	assignedUserId?: string;
	/** Only errors last seen at or after this time, in epoch ms. */
	since?: number;
	/** Only errors last seen at or before this time, in epoch ms. */
	until?: number;
	/** Text the representative message must contain. Case insensitive for ASCII. */
	text?: string;
	/** Most errors to return. Default 50, at most 200. */
	limit?: number;
	/** Errors to skip, for paging. Default 0. */
	offset?: number;
}
