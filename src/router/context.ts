import type {RouterParams} from './params';
import type {RouterVersion} from './version';

/**
 * What the dispatcher knows about a matched request, passed to every
 * handler as its third argument. Built once per request.
 *
 * Spec: `_specs/router-dispatch-main.md`.
 *
 * @category Router
 */
export interface RouterContext {
	/** Values of the matched route's `:name` segments. */
	readonly params: RouterParams;
	/** The matched route's pattern, exactly as it was registered. */
	readonly pattern: string;
	/** The request URL, parsed once, so no handler parses it again. */
	readonly url: URL;
	/** The request's version, for a route of a versioned group; null for any other route. */
	readonly version: RouterVersion | null;
}
