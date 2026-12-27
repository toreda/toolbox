/**
 * Spec: `_specs/router-dispatch-main.md` is the authoritative definition
 * of the behavior of this dispatcher. Functional divergence from it is a
 * defect in this file, not the spec. If this file fundamentally changes
 * shape or function, update the spec in the same change.
 */
import {Router} from '../router';
import type {RouterAddResult} from './add/result';
import type {RouterContext} from './context';
import type {RouterDispatchError} from './dispatch/error';
import type {RouterDispatchErrorCode} from './dispatch/error/code';
import type {RouterDispatcherInit} from './dispatcher/init';
import type {RouterDispatcherOutcomes} from './dispatcher/outcomes';
import type {RouterGate} from './gate';
import {RouterGroup} from './group';
import type {RouterGroupResult} from './group/result';
import type {RouterHandler} from './handler';
import type {RouterMethod} from './method';
import type {RouterPreflight} from './preflight';

/** Status of the bodyless response sent when the error handler itself fails. */
const FALLBACK_STATUS = 500;

/** The two failure codes of a step that must return a `Response`. */
interface StepCodes {
	readonly threw: RouterDispatchErrorCode;
	readonly badReturn: RouterDispatchErrorCode;
}

const HANDLER_CODES: StepCodes = {threw: 'handler-threw', badReturn: 'handler-bad-return'};
const OUTCOME_CODES: StepCodes = {threw: 'outcome-threw', badReturn: 'outcome-bad-return'};

/** What the dispatcher stores per route: its handler and its gates, in run order. */
interface DispatchRoute<TEnv> {
	readonly handler: RouterHandler<TEnv>;
	readonly gates: readonly RouterGate<TEnv>[];
}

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

	constructor(init: RouterDispatcherInit<TEnv>) {
		this.outcomes = init.outcomes;
		this.preflight = init.preflight ?? null;
	}

	/**
	 * Registers a route with the gates that run before its handler, in run
	 * order. The list is copied, so changing the caller's array later changes
	 * nothing. Same rules and result as `Router.add`; never throws.
	 */
	public add(
		method: RouterMethod,
		pattern: string,
		handler: RouterHandler<TEnv>,
		gates: readonly RouterGate<TEnv>[] = NO_GATES
	): RouterAddResult {
		const copy = gates.length === 0 ? NO_GATES : Object.freeze(gates.slice());
		return this.router.add(method, pattern, {handler, gates: copy});
	}

	/**
	 * Creates a top-level route group: a path prefix and the gates every
	 * route registered through it runs. `''` is a group with gates and no
	 * prefix. Refusals are result values; never throws.
	 */
	public group(prefix: string, gates: readonly RouterGate<TEnv>[] = NO_GATES): RouterGroupResult<TEnv> {
		return RouterGroup.create<TEnv>(
			(method, pattern, handler, routeGates) => this.add(method, pattern, handler, routeGates),
			'',
			NO_GATES,
			prefix,
			gates
		);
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
				const context: RouterContext = {params: match.params, pattern: match.pattern, url};
				const route = match.handler;
				const stopped = await this.runGates(request, env, context, route.gates);
				if (stopped !== null) {
					return stopped;
				}

				return this.run(request, env, context, HANDLER_CODES, () => route.handler(request, env, context));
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
