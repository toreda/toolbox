import type {ErrorTrackerSeverity} from './severity';

/**
 * One error occurrence given to `ErrorTracker.report`.
 *
 * @category Error Tracker
 */
export interface ErrorTrackerReport {
	/** The component reporting the error, e.g. `api` or `dam`. */
	component: string;
	/** Severity of this occurrence. */
	level: ErrorTrackerSeverity;
	message: string;
	/** The kind of error, e.g. `TaggerTimeout`. Default `Error`. */
	errorClass?: string;
	/**
	 * Replaces the default fingerprint input of (component, errorClass,
	 * normalized message). Use when domain knowledge groups errors better
	 * than the message does, e.g. by adapter id. Reports with equal
	 * overrides are the same error.
	 */
	fingerprint?: string | Record<string, string | number | boolean | null>;
	/**
	 * Context stored with the sample. Must not hold secrets or PII: the
	 * tracker does not redact.
	 */
	data?: Record<string, unknown>;
	correlationId?: string;
	taskId?: string;
	userId?: string;
}
