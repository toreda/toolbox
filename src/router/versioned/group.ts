/**
 * Spec: `_specs/router-dispatch-main.md` (Versioned Groups) is the
 * authoritative definition of the behavior of versioned groups. Functional
 * divergence from it is a defect in this file, not the spec.
 */

// last_review_pass: 2026-12-27T12:03:22Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown
// last_fix_pass: 2026-12-27T12:09:49Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

import {RouterDefaults} from '../defaults';
import type {RouterGate} from '../gate';
import type {RouterGroupErrorCode} from '../group/error/code';
import type {RouterHandler} from '../handler';
import type {RouterMethod} from '../method';
import type {RouterPathErrorCode} from '../path/error/code';
import {routerPathSplit} from '../path/split';
import type {RouterVersion} from '../version';
import type {RouterVersionOutcomes} from '../version/outcomes';
import type {RouterVersionedHandler} from './handler';
import type {RouterVersionedGroupAddResult} from './group/add/result';
import type {RouterVersionedGroupInit} from './group/init';
import type {RouterVersionedGroupResult} from './group/result';
import type {RouterVersionedGroupSink} from './group/sink';

const ROOT_PATTERN = '/';
const SEPARATOR = '/';

/** The group code for each way the path of a prefix can be rejected. */
const PREFIX_ERROR_CODES: Readonly<Record<RouterPathErrorCode, RouterGroupErrorCode>> = {
	'path-malformed': 'group-prefix-malformed',
	'path-too-long': 'group-prefix-too-long',
	'path-too-many-segments': 'group-prefix-too-many-segments',
	'path-bad-segment': 'group-prefix-bad-segment'
};

/** Highest number a version may hold: `maxVersionDigits` nines. */
const MAX_VERSION_NUMBER = 10 ** RouterDefaults.maxVersionDigits - 1;

/**
 * A route group whose paths carry a version after the group:
 * `/<prefix>/v<major>.<minor>/<route>`. Each route is registered once, as
 * `/<prefix>/:version/<route>`, whatever the number of versions, and keeps
 * one handler per version that changed it. The dispatcher checks the
 * request's version against the versions the group serves, before any
 * gate, and runs the route's handler with the highest version at or below
 * the request's within its major.
 *
 * Created by `RouterDispatcher.versionedGroup` or `RouterGroup.versionedGroup`;
 * never with `new`. Nothing here throws: every refusal is a result value.
 *
 * @category Router
 */
export class RouterVersionedGroup<TEnv> {
	/** The name of the path parameter that holds the version. */
	public static readonly versionParam = 'version';

	/** The full prefix, parents included, before the version segment. */
	public readonly prefix: string;
	/** Every gate the group's routes run, parents' first, in run order. */
	public readonly gates: readonly RouterGate<TEnv>[];
	/** The versions the group serves: one entry per major, holding its highest minor. */
	public readonly served: readonly RouterVersion[];
	/** The version a request for `latest` runs; null when the group has none. */
	public readonly latest: RouterVersion | null;
	private readonly outcomes: RouterVersionOutcomes<TEnv>;
	private readonly sink: RouterVersionedGroupSink<TEnv>;
	/** The handlers of each registered route, highest version first, by method and full pattern. */
	private readonly routes = new Map<string, RouterVersionedHandler<TEnv>[]>();

	private constructor(
		sink: RouterVersionedGroupSink<TEnv>,
		prefix: string,
		gates: readonly RouterGate<TEnv>[],
		served: readonly RouterVersion[],
		latest: RouterVersion | null,
		outcomes: RouterVersionOutcomes<TEnv>
	) {
		this.sink = sink;
		this.prefix = prefix;
		this.gates = gates;
		this.served = served;
		this.latest = latest;
		this.outcomes = outcomes;
	}

	/**
	 * Creates a versioned group below a parent's prefix and gates. The
	 * prefix is required: it is checked alone, then joined to the parent's.
	 * Called by `RouterDispatcher.versionedGroup` and
	 * `RouterGroup.versionedGroup`.
	 *
	 * @constraint `init` must be an object. Any other value, `null` included,
	 * has no served list and is refused as `group-versions-invalid`.
	 * @constraint `init.gates` must be an array when given. Only `undefined`
	 * means no gates; any other value, `null` included, is refused as
	 * `group-gates-invalid`: it is never read as no gates.
	 * @constraint `init.latest`, when given, must be a version the group
	 * serves: a served major with a minor at or below that major's served
	 * minor. Any other value, `null` included, is refused as
	 * `group-latest-invalid`. Only `undefined` means the group has no
	 * `latest`.
	 */
	public static create<TEnv>(
		sink: RouterVersionedGroupSink<TEnv>,
		parentPrefix: string,
		parentGates: readonly RouterGate<TEnv>[],
		prefix: string,
		init: RouterVersionedGroupInit<TEnv>
	): RouterVersionedGroupResult<TEnv> {
		if (typeof init !== 'object' || init === null) {
			return {ok: false, code: 'group-versions-invalid'};
		}

		const gates = init.gates === undefined ? [] : init.gates;
		if (!Array.isArray(gates)) {
			return {ok: false, code: 'group-gates-invalid'};
		}

		const served = RouterVersionedGroup.checkServed(init.served);
		if (served === null) {
			return {ok: false, code: 'group-versions-invalid'};
		}

		const latest = RouterVersionedGroup.checkLatest(init.latest, served);
		if (latest === undefined) {
			return {ok: false, code: 'group-latest-invalid'};
		}

		const own = RouterVersionedGroup.checkPrefix(prefix);
		if (own !== null) {
			return {ok: false, code: own};
		}

		const joined = parentPrefix + prefix;
		const full = RouterVersionedGroup.checkPrefix(joined);
		if (full !== null) {
			return {ok: false, code: full};
		}

		const allGates = Object.freeze([...parentGates, ...gates]);
		return {ok: true, group: new RouterVersionedGroup<TEnv>(sink, joined, allGates, served, latest, init.outcomes)};
	}

	/**
	 * Registers the handler a route runs from version `since` on. The first
	 * registration of a method and pattern adds the route to the router as
	 * `/<prefix>/:version<pattern>`; each later one, with another version,
	 * only adds a handler beside the earlier ones. The pattern must start
	 * with `/`; `/` registers `/<prefix>/:version` itself.
	 *
	 * @constraint `pattern` must be a string that starts with `/`; anything
	 * else is refused as `route-pattern-malformed`.
	 * @constraint `since` must hold a whole `major` and `minor`, each from 0
	 * to `RouterDefaults.maxVersionDigits` nines (999); anything else is
	 * refused as `route-version-invalid`. It must also be a version the group
	 * serves, a served major with a minor at or below that major's served
	 * minor; otherwise it is refused as `route-version-unserved`.
	 */
	public add(
		method: RouterMethod,
		pattern: string,
		since: RouterVersion,
		handler: RouterHandler<TEnv>
	): RouterVersionedGroupAddResult {
		if (!RouterVersionedGroup.isVersion(since)) {
			return {ok: false, code: 'route-version-invalid'};
		}

		const line = this.served.find((served) => served.major === since.major);
		if (line === undefined || since.minor > line.minor) {
			return {ok: false, code: 'route-version-unserved'};
		}

		const full = this.join(pattern);
		if (full === null) {
			return {ok: false, code: 'route-pattern-malformed'};
		}

		const entry: RouterVersionedHandler<TEnv> = Object.freeze({
			since: Object.freeze({major: since.major, minor: since.minor}),
			handler
		});
		const key = `${method} ${full}`;
		const existing = this.routes.get(key);
		if (existing !== undefined) {
			return RouterVersionedGroup.insert(existing, entry);
		}

		const handlers = [entry];
		const added = this.sink(method, full, this.gates, {served: this.served, latest: this.latest, outcomes: this.outcomes, handlers});
		if (added.ok) {
			this.routes.set(key, handlers);
		}

		return added;
	}

	/** Adds a handler to a route's list, keeping it highest version first. */
	private static insert<TEnv>(
		handlers: RouterVersionedHandler<TEnv>[],
		entry: RouterVersionedHandler<TEnv>
	): RouterVersionedGroupAddResult {
		let index = 0;
		for (; index < handlers.length; index++) {
			const order = RouterVersionedGroup.compare(entry.since, handlers[index].since);
			if (order === 0) {
				return {ok: false, code: 'route-version-duplicate'};
			}

			if (order > 0) {
				break;
			}
		}

		handlers.splice(index, 0, entry);
		return {ok: true};
	}

	/** Negative when `a` is below `b`, zero when equal, positive when above. */
	private static compare(a: RouterVersion, b: RouterVersion): number {
		return a.major !== b.major ? a.major - b.major : a.minor - b.minor;
	}

	/** The full pattern for a route pattern, or null when it does not start with `/`. */
	private join(pattern: string): string | null {
		if (typeof pattern !== 'string' || !pattern.startsWith(SEPARATOR)) {
			return null;
		}

		const base = `${this.prefix}${SEPARATOR}:${RouterVersionedGroup.versionParam}`;
		return pattern === ROOT_PATTERN ? base : base + pattern;
	}

	/** True for a version whose numbers are whole, at least 0, and in range. */
	private static isVersion(value: unknown): value is RouterVersion {
		if (typeof value !== 'object' || value === null) {
			return false;
		}

		const {major, minor} = value as Partial<RouterVersion>;
		return RouterVersionedGroup.isVersionNumber(major) && RouterVersionedGroup.isVersionNumber(minor);
	}

	/**
	 * A frozen copy of the group's `latest` version; null when none is given;
	 * undefined when the value is not a version the group serves.
	 */
	private static checkLatest(latest: unknown, served: readonly RouterVersion[]): RouterVersion | null | undefined {
		if (latest === undefined) {
			return null;
		}

		if (!RouterVersionedGroup.isVersion(latest)) {
			return undefined;
		}

		const line = served.find((version) => version.major === latest.major);
		if (line === undefined || latest.minor > line.minor) {
			return undefined;
		}

		return Object.freeze({major: latest.major, minor: latest.minor});
	}

	private static isVersionNumber(value: unknown): boolean {
		return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_VERSION_NUMBER;
	}

	/** A frozen copy of the served list, or null when it is empty, holds a bad version, or names a major twice. */
	private static checkServed(served: unknown): readonly RouterVersion[] | null {
		if (!Array.isArray(served) || served.length === 0) {
			return null;
		}

		const majors = new Set<number>();
		const copy: RouterVersion[] = [];
		for (const version of served) {
			if (!RouterVersionedGroup.isVersion(version) || majors.has(version.major)) {
				return null;
			}

			majors.add(version.major);
			copy.push(Object.freeze({major: version.major, minor: version.minor}));
		}

		return Object.freeze(copy);
	}

	/** The refusal code for a prefix, or null when it is a path with at least one segment. */
	private static checkPrefix(prefix: string): RouterGroupErrorCode | null {
		const split = routerPathSplit(prefix, true);
		if (!split.ok) {
			return PREFIX_ERROR_CODES[split.code];
		}

		return split.segments.length === 0 ? 'group-prefix-malformed' : null;
	}
}
