import type {RouterMethod} from './method';

/**
 * One registered route, as the router stores it.
 *
 * @category Router
 */
export interface RouterEntry<THandler> {
	readonly method: RouterMethod;
	readonly segments: readonly string[];
	/** For each segment, its parameter name, or null for a literal segment. */
	readonly paramNames: readonly (string | null)[];
	readonly handler: THandler;
}
