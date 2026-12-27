import type {RouterContext} from './context';

/**
 * A route handler run by `RouterDispatcher`. The request stays a standard
 * `Request`; everything the router adds is in `route`. It must return a
 * `Response`: any other value, or a throw, goes to the dispatcher's error
 * handler.
 *
 * Spec: `_specs/router-dispatch-main.md`.
 *
 * @category Router
 */
export type RouterHandler<TEnv> = (req: Request, env: TEnv, route: RouterContext) => Promise<Response>;
