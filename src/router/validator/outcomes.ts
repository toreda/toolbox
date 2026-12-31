import type {RouterValidatorContext} from './context';
import type {RouterValidatorFailure} from './failure';

/**
 * The responses for a refused request or response, supplied by the caller.
 * `RouterValidator` builds no response body, so there are no defaults.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export interface RouterValidatorOutcomes<TEnv> {
	/** The request did not match its schema. The route's handler has not run. `ctx.input` is null. */
	readonly requestInvalid: (
		req: Request,
		ctx: RouterValidatorContext<TEnv, null>,
		failure: RouterValidatorFailure
	) => Response | Promise<Response>;
	/** The handler's 2xx response did not match its schema. That response is dropped. */
	readonly responseInvalid: (
		req: Request,
		ctx: RouterValidatorContext<TEnv>,
		failure: RouterValidatorFailure
	) => Response | Promise<Response>;
}
