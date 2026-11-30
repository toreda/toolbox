import type {RouterParams} from '../../router/params';

/**
 * A route handler on `ApiRouter`. `params` holds the values of the route's
 * `:name` segments.
 *
 * @category API
 */
export type ApiRouterHandler<EnvT> = (req: Request, env: EnvT, params: RouterParams) => Response | Promise<Response>;
