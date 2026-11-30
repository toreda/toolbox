/**
 * States an error can be in.
 *
 * - `open`: needs attention.
 * - `acked`: someone has seen it. Stays acked when it fires again.
 * - `snoozed`: quiet until `snoozeUntil`, then open again.
 * - `resolved`: fixed. Re-opens when it fires again.
 *
 * @category Error Tracker
 */
export const errorTrackerStates = ['open', 'acked', 'snoozed', 'resolved'] as const;

/** @category Error Tracker */
export type ErrorTrackerState = (typeof errorTrackerStates)[number];
