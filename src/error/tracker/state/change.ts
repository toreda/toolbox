import type {ErrorTrackerStateAction} from './action';

/**
 * One audited state change: a row of `error_state_changes`.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerStateChange {
	id: number;
	errorId: string;
	/** The user who made the change. `null` when the tracker made it itself. */
	actorUserId: string | null;
	action: ErrorTrackerStateAction;
	/** Epoch milliseconds. */
	timestamp: number;
	notes: string | null;
}
