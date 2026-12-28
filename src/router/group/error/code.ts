/**
 * Why a route group was refused. One code per cause. A group's prefix is
 * checked alone and again joined to its parent's prefix, against the same
 * path rules as a route pattern.
 *
 * - `group-prefix-malformed`: not `''` and not a path with at least one
 *   segment (`/` alone, no leading `/`, an empty segment, a trailing `/`).
 * - `group-prefix-too-long`: past `RouterDefaults.maxPathLength`.
 * - `group-prefix-too-many-segments`: past `RouterDefaults.maxSegments`.
 * - `group-prefix-bad-segment`: a segment too long or holding a character
 *   outside the allowed set, or an invalid parameter name.
 * - `group-gates-invalid`: the gate list is not an array. Refused rather
 *   than read as no gates, so a group never silently drops its gates.
 * - `group-versions-invalid`: a versioned group's served list is empty,
 *   holds something other than a version with whole numbers in range, or
 *   names a major twice.
 *
 * @category Router
 */
export type RouterGroupErrorCode =
	| 'group-prefix-malformed'
	| 'group-prefix-too-long'
	| 'group-prefix-too-many-segments'
	| 'group-prefix-bad-segment'
	| 'group-gates-invalid'
	| 'group-versions-invalid'
	| 'group-latest-invalid';
