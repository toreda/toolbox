import type {ApiResponder} from '../responder';
import type {ApiRouterErrorEvent} from './error/event';

/**
 * Options for `ApiRouter`.
 *
 * @category API
 */
export interface ApiRouterInit<EnvT> {
	/** Path prefix for every route, e.g. `/v1`. Default: none. */
	base?: string;
	/** Builds every response the router itself returns. */
	responder: ApiResponder;
	/**
	 * Runs before the handler of every route not registered as public.
	 * Returns a response to refuse the request, `undefined` to proceed.
	 *
	 * Without it, every non-public route answers 401, so a router that was
	 * given no check never serves a protected route.
	 */
	authorize?: (req: Request, env: EnvT) => Response | undefined | Promise<Response | undefined>;
	/**
	 * Answers an OPTIONS request. Default: 204 with no CORS headers.
	 */
	preflight?: (req: Request, env: EnvT) => Response;
	/**
	 * Called each time a route answers with a 5xx status. For logging and
	 * recording. Whatever it throws is discarded.
	 */
	onError?: (event: ApiRouterErrorEvent<EnvT>) => void;
}
