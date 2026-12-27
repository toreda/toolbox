import type {RouterContext} from './context';

/**
 * A check `RouterDispatcher` runs after a match and before the handler. A
 * `Response` stops the request and is sent as is; `undefined` lets it
 * continue to the next gate, then the handler. Anything else, or a throw,
 * fails closed through the dispatcher's error handler: it is never a pass.
 *
 * Spec: `_specs/router-dispatch-main.md`.
 *
 * @category Router
 */
export type RouterGate<TEnv> = (
	req: Request,
	env: TEnv,
	route: RouterContext
) => Response | undefined | Promise<Response | undefined>;
