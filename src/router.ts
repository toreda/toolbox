/**
 * Spec: `_specs/router-matching-main.md` is the authoritative definition
 * of the behavior of this router. Functional divergence from it is a
 * defect in this file, not the spec. If this file fundamentally changes
 * shape or function, update the spec in the same change.
 */

// last_review_pass: 2026-12-27T11:43:06Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown
// last_fix_pass: 2026-12-27T11:50:29Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

import type {RouterAddErrorCode} from './router/add/error/code';
import type {RouterAddResult} from './router/add/result';
import {RouterDefaults} from './router/defaults';
import type {RouterEntry} from './router/entry';
import type {RouterMatch} from './router/match';
import {type RouterMethod, routerMethods} from './router/method';
import {routerParamPrefix} from './router/param/prefix';
import type {RouterParams} from './router/params';
import type {RouterPathErrorCode} from './router/path/error/code';
import {routerPathSplit} from './router/path/split';

const EMPTY_PARAMS: RouterParams = new Map<string, string>();

/** The registration code for each way the path of a pattern can be rejected. */
const PATTERN_ERROR_CODES: Readonly<Record<RouterPathErrorCode, RouterAddErrorCode>> = {
	'path-malformed': 'route-pattern-malformed',
	'path-too-long': 'route-pattern-too-long',
	'path-too-many-segments': 'route-pattern-too-many-segments',
	'path-bad-segment': 'route-pattern-bad-segment'
};

function isRouterMethod(method: unknown): method is RouterMethod {
	return typeof method === 'string' && (routerMethods as readonly string[]).includes(method);
}

/**
 * Thin, dependency-free request router. It matches a method and a path to
 * a handler and nothing else: it reads no body, no headers and no query
 * string, and builds no response. The caller decides what each match
 * result becomes. `THandler` is whatever the caller stores per route.
 *
 * Every path is treated as hostile input. It is checked against the
 * declared limits (`RouterDefaults`) before it is compared with any route.
 * Neither `add` nor `match` ever throws.
 *
 * @category Router
 */
export class Router<THandler> {
	/** Routes with no parameters, by method and path, for a direct lookup. */
	private readonly literalRoutes = new Map<string, RouterEntry<THandler>>();
	/** Every route, grouped by segment count. */
	private readonly routesBySegmentCount = new Map<number, RouterEntry<THandler>[]>();
	private routeCount = 0;

	/**
	 * Registers a route. A pattern is a path whose segments are literals or
	 * `:name` parameters, such as `/item/:itemId/detail`.
	 */
	public add(method: RouterMethod, pattern: string, handler: THandler): RouterAddResult {
		if (!isRouterMethod(method)) {
			return {ok: false, code: 'route-method-unsupported'};
		}

		if (this.routeCount >= RouterDefaults.maxRoutes) {
			return {ok: false, code: 'route-limit-reached'};
		}

		const split = routerPathSplit(pattern, true);
		if (!split.ok) {
			return {ok: false, code: PATTERN_ERROR_CODES[split.code]};
		}

		const paramNames: (string | null)[] = [];
		const seenNames = new Set<string>();
		for (const segment of split.segments) {
			if (!segment.startsWith(routerParamPrefix)) {
				paramNames.push(null);
				continue;
			}

			const name = segment.slice(routerParamPrefix.length);
			if (seenNames.has(name)) {
				return {ok: false, code: 'route-param-duplicate'};
			}

			seenNames.add(name);
			paramNames.push(name);
		}

		const group = this.routesBySegmentCount.get(split.segments.length) ?? [];
		for (const existing of group) {
			if (existing.method === method && Router.sameShape(existing, split.segments, paramNames)) {
				return {ok: false, code: 'route-duplicate'};
			}
		}

		const entry: RouterEntry<THandler> = {method, pattern, segments: split.segments, paramNames, handler};
		group.push(entry);
		this.routesBySegmentCount.set(split.segments.length, group);

		if (seenNames.size === 0) {
			this.literalRoutes.set(Router.literalKey(method, pattern), entry);
		}

		this.routeCount++;

		return {ok: true};
	}

	/**
	 * Finds the route for a request method and URL pathname. A literal route
	 * wins over a parameter route. Among parameter routes the first
	 * registered wins.
	 */
	public match(method: string, pathname: string): RouterMatch<THandler> {
		const split = routerPathSplit(pathname, false);
		if (!split.ok) {
			return {kind: 'path-invalid', code: split.code};
		}

		if (!isRouterMethod(method)) {
			return {kind: 'method-unsupported'};
		}

		const literal = this.literalRoutes.get(Router.literalKey(method, pathname));
		if (literal) {
			return {kind: 'found', handler: literal.handler, pattern: literal.pattern, params: EMPTY_PARAMS};
		}

		const group = this.routesBySegmentCount.get(split.segments.length);
		if (!group) {
			return {kind: 'not-found'};
		}

		const allowed: RouterMethod[] = [];
		for (const entry of group) {
			if (!Router.matchesPath(entry, split.segments)) {
				continue;
			}

			if (entry.method === method) {
				return {
					kind: 'found',
					handler: entry.handler,
					pattern: entry.pattern,
					params: Router.readParams(entry, split.segments)
				};
			}

			if (!allowed.includes(entry.method)) {
				allowed.push(entry.method);
			}
		}

		return allowed.length > 0 ? {kind: 'method-not-allowed', allowed} : {kind: 'not-found'};
	}

	private static literalKey(method: RouterMethod, path: string): string {
		return `${method} ${path}`;
	}

	/** True when two routes would match exactly the same set of paths. */
	private static sameShape<T>(
		entry: RouterEntry<T>,
		segments: readonly string[],
		paramNames: readonly (string | null)[]
	): boolean {
		for (let i = 0; i < segments.length; i++) {
			const bothParams = entry.paramNames[i] !== null && paramNames[i] !== null;
			if (!bothParams && entry.segments[i] !== segments[i]) {
				return false;
			}
		}

		return true;
	}

	private static matchesPath<T>(entry: RouterEntry<T>, segments: readonly string[]): boolean {
		for (let i = 0; i < segments.length; i++) {
			if (entry.paramNames[i] === null && entry.segments[i] !== segments[i]) {
				return false;
			}
		}

		return true;
	}

	private static readParams<T>(entry: RouterEntry<T>, segments: readonly string[]): RouterParams {
		const params = new Map<string, string>();
		for (let i = 0; i < segments.length; i++) {
			const name = entry.paramNames[i];
			const value = segments[i];
			if (typeof name === 'string' && typeof value === 'string') {
				params.set(name, value);
			}
		}

		return params;
	}
}
