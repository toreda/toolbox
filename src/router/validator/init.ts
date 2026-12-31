import type {LogLike} from '@toreda/shared-types';
import type {RouterValidatorOutcomes} from './outcomes';

/**
 * Constructor input for `RouterValidator`.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export interface RouterValidatorInit<TEnv> {
	readonly outcomes: RouterValidatorOutcomes<TEnv>;
	/**
	 * The project's logger, created once during its API setup. Given to
	 * every schema and every check, and to every handler as `ctx.log`.
	 */
	readonly log: LogLike;
	/**
	 * Longest request body read, in bytes. A whole number above 0; any
	 * other value means `RouterValidatorDefaults.maxRequestBytes`.
	 */
	readonly maxRequestBytes?: number;
}
