/**
 * Result of `apiJsonBody`. One failure code per cause:
 *
 * - `body_too_large`: the body is longer than the limit.
 * - `body_not_json`: the body could not be read or is not valid JSON.
 * - `body_not_object`: the body is JSON but not an object.
 *
 * @category API
 */
export type ApiJsonBodyResult =
	| {readonly ok: true; readonly value: Record<string, unknown>}
	| {readonly ok: false; readonly code: 'body_too_large' | 'body_not_json' | 'body_not_object'};
