/**
 * Declared limits for registered routes and for request paths. A path or
 * pattern past a limit is rejected before any route is compared.
 *
 * Spec: `_specs/router-matching-main.md`.
 *
 * @category Router
 */
export const RouterDefaults = {
	/** Longest path or pattern accepted, in characters. */
	maxPathLength: 256,
	/** Most segments a path or pattern may have. */
	maxSegments: 8,
	/** Longest single segment accepted, in characters. */
	maxSegmentLength: 64,
	/** Most routes one router holds. */
	maxRoutes: 128,
	/** Most digits in each number of a route version (`v<major>.<minor>`), used by `RouterDispatcher`. */
	maxVersionDigits: 3,
	/**
	 * The version segment that stands for a versioned group's latest released
	 * version: `/<group>/latest/<route>`. Lowercase only.
	 */
	latestSegment: 'latest'
} as const;
