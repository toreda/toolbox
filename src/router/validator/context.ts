import type {LogLike} from '@toreda/shared-types';
import type {RouterContext} from '../context';

/**
 * Everything a validated route's handler is given beside the request. One
 * is built per request. A later addition is a new field here, never a new
 * handler argument.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export interface RouterValidatorContext<TEnv, TRequest = unknown> {
	/** The value the dispatcher was given for this request, unchanged. */
	readonly env: TEnv;
	/** The validator's logger: the one the project created at setup. */
	readonly log: LogLike;
	/** The dispatcher's context of the matched route, unchanged. */
	readonly route: RouterContext;
	/**
	 * The verified request body: the declared fields and nothing else. `null`
	 * when the route opted out of the request schema, and always `null` for
	 * the `requestInvalid` outcome handler.
	 */
	readonly input: TRequest;
}
