/**
 * Severities an error can have, least severe first.
 *
 * @category Error Tracker
 */
export const errorTrackerSeverities = ['warn', 'error', 'critical'] as const;

/** @category Error Tracker */
export type ErrorTrackerSeverity = (typeof errorTrackerSeverities)[number];
