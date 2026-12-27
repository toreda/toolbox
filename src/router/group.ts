/**
 * Spec: `_specs/router-dispatch-main.md` (Route Groups) is the
 * authoritative definition of the behavior of route groups. Functional
 * divergence from it is a defect in this file, not the spec.
 */

// last_review_pass: 2026-12-27T11:43:06Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown
// last_fix_pass: 2026-12-27T11:50:29Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

import type {RouterAddResult} from './add/result';
import type {RouterGate} from './gate';
import type {RouterGroupAddMethodsResult} from './group/add/methods/result';
import type {RouterGroupErrorCode} from './group/error/code';
import type {RouterGroupResult} from './group/result';
import type {RouterGroupSinks} from './group/sinks';
import type {RouterHandler} from './handler';
import type {RouterMethod} from './method';
import type {RouterPathErrorCode} from './path/error/code';
import {routerPathSplit} from './path/split';
import {RouterVersionedGroup} from './versioned/group';
import type {RouterVersionedGroupInit} from './versioned/group/init';
import type {RouterVersionedGroupResult} from './versioned/group/result';

const NO_PREFIX = '';
const ROOT_PATTERN = '/';
const SEPARATOR = '/';

/** The group code for each way the path of a prefix can be rejected. */
const PREFIX_ERROR_CODES: Readonly<Record<RouterPathErrorCode, RouterGroupErrorCode>> = {
	'path-malformed': 'group-prefix-malformed',
	'path-too-long': 'group-prefix-too-long',
	'path-too-many-segments': 'group-prefix-too-many-segments',
	'path-bad-segment': 'group-prefix-bad-segment'
};

/**
 * A path prefix and a gate list shared by the routes registered through it.
 * Every route is registered on the dispatcher's single `Router` with its
 * full path (`prefix + pattern`) and the group's gates, so a route's gates
 * depend only on the group it was registered through.
 *
 * Created by `RouterDispatcher.group` or a parent's `group`; never with
 * `new`. Nothing here throws: every refusal is a result value.
 *
 * @category Router
 */
export class RouterGroup<TEnv> {
	/** The full prefix, parents included. `''` for none. */
	public readonly prefix: string;
	/** Every gate the group's routes run, parents' first, in run order. */
	public readonly gates: readonly RouterGate<TEnv>[];
	private readonly sinks: RouterGroupSinks<TEnv>;

	private constructor(sinks: RouterGroupSinks<TEnv>, prefix: string, gates: readonly RouterGate<TEnv>[]) {
		this.sinks = sinks;
		this.prefix = prefix;
		this.gates = gates;
	}

	/**
	 * Creates a group below a parent's prefix and gates. The prefix is
	 * checked alone, then joined to the parent's. The gate list is copied.
	 * Called by `RouterDispatcher.group`; use `group` on an existing group
	 * to nest.
	 */
	public static create<TEnv>(
		sinks: RouterGroupSinks<TEnv>,
		parentPrefix: string,
		parentGates: readonly RouterGate<TEnv>[],
		prefix: string,
		gates: readonly RouterGate<TEnv>[]
	): RouterGroupResult<TEnv> {
		if (!Array.isArray(gates)) {
			return {ok: false, code: 'group-gates-invalid'};
		}

		const own = RouterGroup.checkPrefix(prefix);
		if (own !== null) {
			return {ok: false, code: own};
		}

		const joined = parentPrefix + prefix;
		const full = RouterGroup.checkPrefix(joined);
		if (full !== null) {
			return {ok: false, code: full};
		}

		const allGates = Object.freeze([...parentGates, ...gates]);
		return {ok: true, group: new RouterGroup<TEnv>(sinks, joined, allGates)};
	}

	/** Creates a child group: its prefix follows this one, its gates run after these. */
	public group(prefix: string, gates: readonly RouterGate<TEnv>[] = []): RouterGroupResult<TEnv> {
		return RouterGroup.create(this.sinks, this.prefix, this.gates, prefix, gates);
	}

	/**
	 * Creates a versioned child group: `prefix` follows this group's prefix
	 * and names the group, the version segment follows it, and its gates
	 * run after these. The version check still runs before every gate.
	 */
	public versionedGroup(prefix: string, init: RouterVersionedGroupInit<TEnv>): RouterVersionedGroupResult<TEnv> {
		return RouterVersionedGroup.create(this.sinks.addVersioned, this.prefix, this.gates, prefix, init);
	}

	/**
	 * Registers `prefix + pattern` with the group's gates. The pattern must
	 * start with `/`; the pattern `/` registers the prefix itself. Same
	 * rules and result as `Router.add`, applied to the full path.
	 */
	public add(method: RouterMethod, pattern: string, handler: RouterHandler<TEnv>): RouterAddResult {
		const full = this.join(pattern);
		if (full === null) {
			return {ok: false, code: 'route-pattern-malformed'};
		}

		return this.sinks.add(method, full, handler, this.gates);
	}

	/**
	 * Registers one route per method, in list order, all with the same
	 * pattern and handler. Stops at the first refusal and reports its method;
	 * methods before it stay registered. There is no "any method" route.
	 *
	 * @constraint `methods` must be an array with at least one method. A
	 * value that is not an array is refused as `route-methods-invalid` and an
	 * empty array as `route-methods-empty`; neither registers anything.
	 */
	public addMethods(
		methods: readonly RouterMethod[],
		pattern: string,
		handler: RouterHandler<TEnv>
	): RouterGroupAddMethodsResult {
		if (!Array.isArray(methods)) {
			return {ok: false, method: null, code: 'route-methods-invalid'};
		}

		if (methods.length === 0) {
			return {ok: false, method: null, code: 'route-methods-empty'};
		}

		for (const method of methods) {
			const added = this.add(method, pattern, handler);
			if (!added.ok) {
				return {ok: false, method, code: added.code};
			}
		}

		return {ok: true};
	}

	/** The full path for a pattern, or null when the pattern does not start with `/`. */
	private join(pattern: string): string | null {
		if (typeof pattern !== 'string' || !pattern.startsWith(SEPARATOR)) {
			return null;
		}

		if (pattern === ROOT_PATTERN && this.prefix !== NO_PREFIX) {
			return this.prefix;
		}

		return this.prefix + pattern;
	}

	/** The refusal code for a prefix, or null when it is `''` or a path with at least one segment. */
	private static checkPrefix(prefix: string): RouterGroupErrorCode | null {
		if (prefix === NO_PREFIX) {
			return null;
		}

		const split = routerPathSplit(prefix, true);
		if (!split.ok) {
			return PREFIX_ERROR_CODES[split.code];
		}

		return split.segments.length === 0 ? 'group-prefix-malformed' : null;
	}
}
