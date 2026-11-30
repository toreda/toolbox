/**
 * State changes recorded in `error_state_changes`.
 *
 * @category Error Tracker
 */
export const errorTrackerStateActions = ['acked', 'snoozed', 'resolved', 'assigned', 'reopened'] as const;

/** @category Error Tracker */
export type ErrorTrackerStateAction = (typeof errorTrackerStateActions)[number];
