import type {RouterContext} from '../context';
import type {RouterDispatchErrorCode} from './error/code';

/**
 * A failure inside `RouterDispatcher.fetch`, passed to the caller's error
 * handler. The dispatcher never throws: every failure becomes one of these.
 *
 * Spec: `_specs/router-dispatch-main.md`.
 *
 * @category Router
 */
export interface RouterDispatchError {
	readonly code: RouterDispatchErrorCode;
	/** The thrown value, or the value returned in place of a `Response`. */
	readonly cause: unknown;
	/** The matched route, or null when the failure did not come from a gate or handler. */
	readonly context: RouterContext | null;
}
