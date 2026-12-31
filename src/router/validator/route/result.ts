import type {RouterHandler} from '../../handler';
import type {RouterValidatorRouteErrorCode} from './error/code';

/**
 * Result of `RouterValidator.route`. Never a throw: a refused definition
 * reports its cause in `code`. `handler` is registered like any other route
 * handler.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export type RouterValidatorRouteResult<TEnv> =
	| {readonly ok: true; readonly handler: RouterHandler<TEnv>}
	| {readonly ok: false; readonly code: RouterValidatorRouteErrorCode};
