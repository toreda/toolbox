/**
 * Spec: `_specs/router-dispatch-main.md` is the authoritative definition
 * of the behavior of this dispatcher. Functional divergence from it is a
 * defect in this file, not the spec. If this file fundamentally changes
 * shape or function, update the spec in the same change.
 */

// last_review_pass: 2026-12-27T11:43:06Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown
// last_fix_pass: 2026-12-27T11:50:29Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

import {Router} from '../router';
import type {RouterAddResult} from './add/result';
import type {RouterContext} from './context';
import {RouterDefaults} from './defaults';
import type {RouterDispatchError} from './dispatch/error';
import type {RouterDispatchErrorCode} from './dispatch/error/code';
import type {RouterDispatcherInit} from './dispatcher/init';
import type {RouterDispatcherOutcomes} from './dispatcher/outcomes';
import type {RouterGate} from './gate';
import {RouterGroup} from './group';
import type {RouterGroupResult} from './group/result';
import type {RouterGroupSinks} from './group/sinks';
import type {RouterHandler} from './handler';
import type {RouterMethod} from './method';
import type {RouterPreflight} from './preflight';
import {routerVersionParse} from './version/parse';
import type {RouterVersionRule} from './version/rule';
import {RouterVersionedGroup} from './versioned/group';
import type {RouterVersionedGroupInit} from './versioned/group/init';
import type {RouterVersionedGroupResult} from './versioned/group/result';

/** Status of the bodyless response sent when the error handler itself fails. */
const FALLBACK_STATUS = 500;

/** The two failure codes of a step that must return a `Response`. */
interface StepCodes {
	readonly threw: RouterDispatchErrorCode;
	readonly badReturn: RouterDispatchErrorCode;
}

const HANDLER_CODES: StepCodes = {threw: 'handler-threw', badReturn: 'handler-bad-return'};
const OUTCOME_CODES: StepCodes = {threw: 'outcome-threw', badReturn: 'outcome-bad-return'};

/**
 * What the dispatcher stores per route: its gates, in run order, and either
 * its one handler or, for a route of a versioned group, its version rule.
 */
type DispatchRoute<TEnv> =
	| {readonly kind: 'plain'; readonly handler: RouterHandler<TEnv>; readonly gates: readonly RouterGate<TEnv>[]}
	| {readonly kind: 'versioned'; readonly rule: RouterVersionRule<TEnv>; readonly gates: readonly RouterGate<TEnv>[]};

/** The parts of a route context known from the match alone. */
type MatchedContext = Omit<RouterContext, 'version'>;

const NO_GATES: readonly never[] = Object.freeze([]);

/**
 * Turns a `Request` into a `Response` using one `Router`. It matches the
 * request, runs the matched route's gates and then its handler, and hands
 * every other outcome to the caller's outcome handlers. It builds no
 * response body of its own: the response format belongs to the project.
 *
 * `fetch` never throws. A handler, gate, hook or outcome handler that
 * throws, or returns something it may not, goes to the caller's error
 * handler. If that fails too, the answer is a bodyless 500.
 *
 * @category Router
 */
export class RouterDispatcher<TEnv> {
	private readonly router = new Router<DispatchRoute<TEnv>>();
	private readonly outcomes: RouterDispatcherOutcomes<TEnv>;
	private readonly preflight: RouterPreflight<TEnv> | null;
	private readonly sinks: RouterGroupSinks<TEnv>;

	constructor(init: RouterDispatcherInit<TEnv>) {
		this.outcomes = init.outcomes;
		this.preflight = init.preflight ?? null;
		this.sinks = {
			add: (method, pattern, handler, gates) => this.add(method, pattern, handler, gates),
			addVersioned: (method, pattern, gates, rule) =>
				this.router.add(method, pattern, {kind: 'versioned', rule, gates: RouterDispatcher.copyGates(gates)})
		};
	}

	/**
	 * Registers a route with the gates that run before its handler, in run
	 * order. The list is copied, so changing the caller's array later changes
	 * nothing. Same rules and result as `Router.add`; never throws.
	 *
	 * @constraint `gates` must be an array when given. Any other value,
	 * `null` included, is refused as `route-gates-invalid` and registers
	 * nothing: it is never read as no gates.
	 */
	public add(
		method: RouterMethod,
		pattern: string,
		handler: RouterHandler<TEnv>,
		gates: readonly RouterGate<TEnv>[] = NO_GATES
	): RouterAddResult {
		if (!Array.isArray(gates)) {
			return {ok: false, code: 'route-gates-invalid'};
		}

		return this.router.add(method, pattern, {kind: 'plain', handler, gates: RouterDispatcher.copyGates(gates)});
	}

	/**
	 * Creates a top-level route group: a path prefix and the gates every
	 * route registered through it runs. `''` is a group with gates and no
	 * prefix. Refusals are result values; never throws.
	 */
	public group(prefix: string, gates: readonly RouterGate<TEnv>[] = NO_GATES): RouterGroupResult<TEnv> {
		return RouterGroup.create<TEnv>(this.sinks, '', NO_GATES, prefix, gates);
	}

	/**
	 * Creates a top-level versioned group: paths are
	 * `/<prefix>/v<major>.<minor>/<route>`. The request's version is checked
	 * after the match and before every gate. Refusals are result values;
	 * never throws.
	 */
	public versionedGroup(prefix: string, init: RouterVersionedGroupInit<TEnv>): RouterVersionedGroupResult<TEnv> {
		return RouterVersionedGroup.create<TEnv>(this.sinks.addVersioned, '', NO_GATES, prefix, init);
	}

	/**
	 * Answers one request. Steps, in order: parse the URL, run the preflight
	 * hook, match, then run the gates and handler of a found route, or the
	 * outcome handler for any other match.
	 */
	public async fetch(request: Request, env: TEnv): Promise<Response> {
		const url = RouterDispatcher.parseUrl(request);
		if (url === null) {
			return this.run(request, env, null, OUTCOME_CODES, () =>
				this.outcomes.pathInvalid(request, env, 'path-malformed')
			);
		}

		if (this.preflight !== null) {
			const preflight = this.preflight;
			let answer: unknown;
			try {
				answer = await preflight(request, env);
			} catch (cause) {
				return this.fail(request, env, {code: 'preflight-threw', cause, context: null});
			}

			if (answer instanceof Response) {
				return answer;
			}

			if (answer !== undefined) {
				return this.fail(request, env, {code: 'preflight-bad-return', cause: answer, context: null});
			}
		}

		const match = this.router.match(request.method, url.pathname);
		switch (match.kind) {
			case 'found': {
				const matched: MatchedContext = {params: match.params, pattern: match.pattern, url};
				const route = match.handler;
				if (route.kind === 'plain') {
					return this.serve(request, env, {...matched, version: null}, route.gates, route.handler);
				}

				return this.serveVersioned(request, env, matched, route.rule, route.gates);
			}
			case 'not-found':
				return this.run(request, env, null, OUTCOME_CODES, () => this.outcomes.notFound(request, env));
			case 'method-not-allowed':
				return this.run(request, env, null, OUTCOME_CODES, () =>
					this.outcomes.methodNotAllowed(request, env, match.allowed)
				);
			case 'method-unsupported':
				return this.run(request, env, null, OUTCOME_CODES, () => this.outcomes.methodUnsupported(request, env));
			case 'path-invalid':
				return this.run(request, env, null, OUTCOME_CODES, () =>
					this.outcomes.pathInvalid(request, env, match.code)
				);
		}
	}

	/** Runs a matched route's gates in order, then its handler if every gate passed. */
	private async serve(
		request: Request,
		env: TEnv,
		context: RouterContext,
		gates: readonly RouterGate<TEnv>[],
		handler: RouterHandler<TEnv>
	): Promise<Response> {
		const stopped = await this.runGates(request, env, context, gates);
		if (stopped !== null) {
			return stopped;
		}

		return this.run(request, env, context, HANDLER_CODES, () => handler(request, env, context));
	}

	/**
	 * The version check of a versioned route, before any gate: read the
	 * version segment (`latest` is the group's latest released version;
	 * anything else is parsed), check its major and minor against the versions the
	 * group serves, then pick the handler with the highest version at or
	 * below the request's within its major. No such handler is `notFound`.
	 */
	private async serveVersioned(
		request: Request,
		env: TEnv,
		matched: MatchedContext,
		rule: RouterVersionRule<TEnv>,
		gates: readonly RouterGate<TEnv>[]
	): Promise<Response> {
		const segment = matched.params.get(RouterVersionedGroup.versionParam) ?? '';
		// `latest` stands for the group's latest released version. A group
		// with none has no such segment, so it is malformed like any other word.
		const version = segment === RouterDefaults.latestSegment ? rule.latest : routerVersionParse(segment);
		if (version === null) {
			return this.run(request, env, null, OUTCOME_CODES, () => rule.outcomes.malformed(request, env, segment));
		}

		const line = rule.served.find((served) => served.major === version.major);
		if (line === undefined) {
			return this.run(request, env, null, OUTCOME_CODES, () =>
				rule.outcomes.majorUnsupported(request, env, version)
			);
		}

		if (version.minor > line.minor) {
			return this.run(request, env, null, OUTCOME_CODES, () =>
				rule.outcomes.minorUnsupported(request, env, version)
			);
		}

		const chosen = rule.handlers.find(
			(entry) => entry.since.major === version.major && entry.since.minor <= version.minor
		);
		if (chosen === undefined) {
			return this.run(request, env, null, OUTCOME_CODES, () => this.outcomes.notFound(request, env));
		}

		return this.serve(request, env, {...matched, version}, gates, chosen.handler);
	}

	/**
	 * Runs gates in order. The first `Response` stops the request and is
	 * returned. Null when every gate passed. A gate that throws or returns
	 * anything but a `Response` or `undefined` fails closed.
	 */
	private async runGates(
		request: Request,
		env: TEnv,
		context: RouterContext,
		gates: readonly RouterGate<TEnv>[]
	): Promise<Response | null> {
		for (const gate of gates) {
			let answer: unknown;
			try {
				answer = await gate(request, env, context);
			} catch (cause) {
				return this.fail(request, env, {code: 'gate-threw', cause, context});
			}

			if (answer instanceof Response) {
				return answer;
			}

			if (answer !== undefined) {
				return this.fail(request, env, {code: 'gate-bad-return', cause: answer, context});
			}
		}

		return null;
	}

	/** Runs a step that must return a `Response`, sending any failure to the error handler. */
	private async run(
		request: Request,
		env: TEnv,
		context: RouterContext | null,
		codes: StepCodes,
		step: () => Response | Promise<Response>
	): Promise<Response> {
		let result: unknown;
		try {
			result = await step();
		} catch (cause) {
			return this.fail(request, env, {code: codes.threw, cause, context});
		}

		if (result instanceof Response) {
			return result;
		}

		return this.fail(request, env, {code: codes.badReturn, cause: result, context});
	}

	/** Asks the caller's error handler for a response. A bodyless 500 if it fails too. */
	private async fail(request: Request, env: TEnv, error: RouterDispatchError): Promise<Response> {
		let response: unknown;
		try {
			response = await this.outcomes.error(request, env, error);
		} catch {
			return RouterDispatcher.fallback();
		}

		return response instanceof Response ? response : RouterDispatcher.fallback();
	}

	/** A frozen copy of a gate list, so changing the caller's array later changes nothing. */
	private static copyGates<TEnv>(gates: readonly RouterGate<TEnv>[]): readonly RouterGate<TEnv>[] {
		return gates.length === 0 ? NO_GATES : Object.freeze(gates.slice());
	}

	private static fallback(): Response {
		return new Response(null, {status: FALLBACK_STATUS});
	}

	/** The parsed request URL, or null when there is none or it does not parse. */
	private static parseUrl(request: Request): URL | null {
		try {
			return new URL(request.url);
		} catch {
			return null;
		}
	}
}
