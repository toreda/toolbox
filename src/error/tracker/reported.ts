/**
 * What `ErrorTracker.report` did with an occurrence.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerReported {
	/** Id of the error the occurrence was counted under. */
	id: string;
	fingerprint: string;
	/** True when this was the first occurrence of the error. */
	created: boolean;
	/** True when the occurrence re-opened a resolved error or ended a snooze that had run out. */
	reopened: boolean;
}
