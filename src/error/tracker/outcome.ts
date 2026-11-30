/**
 * Result of an `ErrorTracker` call. Exactly one failure code per cause:
 *
 * - `bad_input`: an argument was missing, the wrong type, or out of range.
 * - `not_found`: no error has the given id.
 * - `db_error`: a database call failed. Details went to `onFailure`.
 *
 * @category Error Tracker
 */
export type ErrorTrackerOutcome<ValueT> =
	| {readonly ok: true; readonly value: ValueT}
	| {readonly ok: false; readonly code: 'bad_input' | 'not_found' | 'db_error'};
