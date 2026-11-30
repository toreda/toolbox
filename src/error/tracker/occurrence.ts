/**
 * One sampled occurrence of an error: a row of `error_occurrences`.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerOccurrence {
	id: number;
	errorId: string;
	/** Epoch milliseconds. */
	timestamp: number;
	correlationId: string | null;
	taskId: string | null;
	userId: string | null;
	/** The occurrence's `data` as JSON text, or a marker when it was dropped. */
	dataJsonRef: string | null;
}
