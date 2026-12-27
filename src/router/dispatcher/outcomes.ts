import type {RouterDispatchError} from '../dispatch/error';
import type {RouterMethod} from '../method';
import type {RouterPathErrorCode} from '../path/error/code';

/**
 * The caller's response for every request that does not reach a handler,
 * one handler per outcome. There are no defaults: the response format
 * belongs to the project.
 *
 * Spec: `_specs/router-dispatch-main.md`.
 *
 * @category Router
 */
export interface RouterDispatcherOutcomes<TEnv> {
	/** No route has this path under any method. */
	readonly notFound: (req: Request, env: TEnv) => Response | Promise<Response>;
	/** The path exists under other methods only, listed in `allowed`. */
	readonly methodNotAllowed: (
		req: Request,
		env: TEnv,
		allowed: readonly RouterMethod[]
	) => Response | Promise<Response>;
	/** The method is not one of `routerMethods`. */
	readonly methodUnsupported: (req: Request, env: TEnv) => Response | Promise<Response>;
	/** The URL did not parse, or its path failed a path rule. */
	readonly pathInvalid: (req: Request, env: TEnv, code: RouterPathErrorCode) => Response | Promise<Response>;
	/** A step threw or returned something it may not. */
	readonly error: (req: Request, env: TEnv, error: RouterDispatchError) => Response | Promise<Response>;
}
