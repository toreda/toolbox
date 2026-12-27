import type {RouterVersion} from '../version';

/**
 * The caller's response for each way a request's version can be refused
 * by a versioned group. There are no defaults: the response format belongs
 * to the project.
 *
 * Spec: `_specs/router-dispatch-main.md` (Versioned Groups).
 *
 * @category Router
 */
export interface RouterVersionOutcomes<TEnv> {
	/** The version segment is not `v<major>.<minor>`. `segment` is the segment as sent. */
	readonly malformed: (req: Request, env: TEnv, segment: string) => Response | Promise<Response>;
	/** The group does not serve the request's major. */
	readonly majorUnsupported: (req: Request, env: TEnv, version: RouterVersion) => Response | Promise<Response>;
	/** The request's minor is above the group's own minor for that major. */
	readonly minorUnsupported: (req: Request, env: TEnv, version: RouterVersion) => Response | Promise<Response>;
}
