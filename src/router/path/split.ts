// last_review_pass: 2026-12-27T11:43:06Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

import {RouterDefaults} from '../defaults';
import {routerParamPrefix} from '../param/prefix';
import type {RouterPathSplitResult} from './split/result';

const PATH_SEPARATOR = '/';
/** Characters a literal pattern segment may hold: the URL unreserved set. */
const SEGMENT_PATTERN = /^[A-Za-z0-9._~-]+$/;
/**
 * Characters a request path segment may hold: the unreserved set, plus `:`
 * after the first character (ids such as `tmdb:movie:550`). A request
 * segment never starts with `:`, so it never looks like a parameter marker.
 */
const REQUEST_SEGMENT_PATTERN = /^[A-Za-z0-9._~-][A-Za-z0-9._~:-]*$/;
/** Characters a parameter name may hold, after the prefix. */
const PARAM_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/;

/**
 * Splits a path into segments and applies the declared limits. The root
 * path has no segments. A trailing separator or an empty segment is
 * malformed. A segment holding any character outside the allowed set is
 * rejected, so nothing is ever percent-decoded. A request path segment may
 * also hold `:` after its first character; a pattern's literal segment may
 * not.
 *
 * `allowParams` is true for a route pattern, where a segment may be a
 * `:name` parameter, and false for a request path, where it never is.
 *
 * Spec: `_specs/router-matching-main.md`.
 *
 * @category Router
 */
export function routerPathSplit(path: unknown, allowParams: boolean): RouterPathSplitResult {
	if (typeof path !== 'string' || !path.startsWith(PATH_SEPARATOR)) {
		return {ok: false, code: 'path-malformed'};
	}

	if (path.length > RouterDefaults.maxPathLength) {
		return {ok: false, code: 'path-too-long'};
	}

	if (path === PATH_SEPARATOR) {
		return {ok: true, segments: []};
	}

	const segments = path.slice(PATH_SEPARATOR.length).split(PATH_SEPARATOR);

	if (segments.length > RouterDefaults.maxSegments) {
		return {ok: false, code: 'path-too-many-segments'};
	}

	for (const segment of segments) {
		if (segment.length === 0) {
			return {ok: false, code: 'path-malformed'};
		}

		if (segment.length > RouterDefaults.maxSegmentLength) {
			return {ok: false, code: 'path-bad-segment'};
		}

		const isParam = allowParams && segment.startsWith(routerParamPrefix);
		const valid = isParam
			? PARAM_NAME_PATTERN.test(segment.slice(routerParamPrefix.length))
			: (allowParams ? SEGMENT_PATTERN : REQUEST_SEGMENT_PATTERN).test(segment);

		if (!valid) {
			return {ok: false, code: 'path-bad-segment'};
		}
	}

	return {ok: true, segments};
}
