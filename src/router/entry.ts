// last_review_pass: 2026-12-27T11:43:06Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

import type {RouterMethod} from './method';

/**
 * One registered route, as the router stores it.
 *
 * @category Router
 */
export interface RouterEntry<THandler> {
	readonly method: RouterMethod;
	/** The pattern exactly as it was passed to `add`. */
	readonly pattern: string;
	readonly segments: readonly string[];
	/** For each segment, its parameter name, or null for a literal segment. */
	readonly paramNames: readonly (string | null)[];
	readonly handler: THandler;
}
