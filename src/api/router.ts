import {Router} from '../router';
import type {RouterMethod} from '../router/method';
import type {RouterParams} from '../router/params';
import type {ApiResponder} from './responder';
import type {ApiRouterErrorEvent} from './router/error/event';
import type {ApiRouterHandler} from './router/handler';
import type {ApiRouterInit} from './router/init';
import type {ApiRouterRouteOptions} from './router/route/options';

/** What the router stores for each route. */
interface ApiRoute<EnvT> {
	readonly handler: ApiRouterHandler<EnvT>;
	/** Method and full pattern, e.g. `GET /v1/item/:itemId`. */
	readonly key: string;
	readonly public: boolean;
}

/**
 * Request handling for an API, built on `Router`. `Router` only matches a
 * method and a path; this adds what every route of an API needs:
 *
 * - An OPTIONS request is answered by `preflight`, before any route is matched.
 * - A route passes `authorize` before its handler runs, unless it was
 *   registered as public. With no `authorize`, non-public routes answer 401.
 * - A path no route matches, or one `Router` rejects, gets a 404
 *   (`not_found`). A path that exists under other methods gets a 405
 *   (`method_not_allowed`) with an `Allow` header.
 * - An error thrown by a handler becomes a 500 (`server_internal`). The
 *   error's message never reaches the caller.
 * - Every 5xx response is reported to `onError`.
 *
 * `EnvT` is whatever the caller passes to `fetch` for its handlers.
 *
 * @category API
 */
export class ApiRouter<EnvT> {
	private readonly router = new Router<ApiRoute<EnvT>>();
	private readonly base: string;
	private readonly responder: ApiResponder;
	private readonly authorize: ApiRouterInit<EnvT>['authorize'];
	private readonly preflight: ApiRouterInit<EnvT>['preflight'];
	private readonly onError: ApiRouterInit<EnvT>['onError'];

	constructor(init: ApiRouterInit<EnvT>) {
		this.base = typeof init.base === 'string' ? init.base : '';
		this.responder = init.responder;
		this.authorize = init.authorize;
		this.preflight = init.preflight;
		this.onError = init.onError;
	}

	/**
	 * Registers a route. Throws when the route is refused: a route must never
	 * be silently missing, so a bad registration stops the caller at startup.
	 *
	 * @param method
	 * @param pattern		Path below the base, with literal or `:name` segments,
	 *						e.g. `/item/:itemId`.
	 * @param handler
	 * @param options
	 */
	public add(
		method: RouterMethod,
		pattern: string,
		handler: ApiRouterHandler<EnvT>,
		options?: ApiRouterRouteOptions
	): this {
		const full = `${this.base}${pattern}`;
		const key = `${method} ${full}`;
		const result = this.router.add(method, full, {handler, key, public: options?.public === true});

		if (!result.ok) {
			throw new Error(`ApiRouter: route '${key}' was refused: ${result.code}`);
		}

		return this;
	}

	public get(pattern: string, handler: ApiRouterHandler<EnvT>, options?: ApiRouterRouteOptions): this {
		return this.add('GET', pattern, handler, options);
	}

	public post(pattern: string, handler: ApiRouterHandler<EnvT>, options?: ApiRouterRouteOptions): this {
		return this.add('POST', pattern, handler, options);
	}

	public put(pattern: string, handler: ApiRouterHandler<EnvT>, options?: ApiRouterRouteOptions): this {
		return this.add('PUT', pattern, handler, options);
	}

	public patch(pattern: string, handler: ApiRouterHandler<EnvT>, options?: ApiRouterRouteOptions): this {
		return this.add('PATCH', pattern, handler, options);
	}

	public delete(pattern: string, handler: ApiRouterHandler<EnvT>, options?: ApiRouterRouteOptions): this {
		return this.add('DELETE', pattern, handler, options);
	}

	/**
	 * Answers a request. Never throws.
	 */
	public async fetch(req: Request, env: EnvT): Promise<Response> {
		if (req.method === 'OPTIONS') {
			try {
				return this.preflight ? this.preflight(req, env) : this.responder.noContent();
			} catch {
				return this.responder.noContent();
			}
		}

		let pathname: string;
		try {
			pathname = new URL(req.url).pathname;
		} catch {
			return this.responder.notFound({errorCode: 'not_found'});
		}

		const match = this.router.match(req.method, pathname);

		switch (match.kind) {
			case 'found':
				return this.run(match.handler, req, env, match.params);
			case 'method-not-allowed':
				return this.responder.methodNotAllowed({
					errorCode: 'method_not_allowed',
					headers: {Allow: match.allowed.join(', ')}
				});
			case 'method-unsupported':
				return this.responder.methodNotAllowed({errorCode: 'method_unsupported'});
			default:
				// `not-found` and `path-invalid`. A path the router rejects is
				// reported the same way as one that matches nothing.
				return this.responder.notFound({errorCode: 'not_found'});
		}
	}

	private async run(route: ApiRoute<EnvT>, req: Request, env: EnvT, params: RouterParams): Promise<Response> {
		let res: Response;
		let thrown: {error: unknown} | null = null;

		try {
			res = (await this.refuse(route, req, env)) ?? (await route.handler(req, env, params));
		} catch (e: unknown) {
			thrown = {error: e};
			res = this.responder.serverInternal({errorCode: 'server_internal'});
		}

		if (res.status >= 500) {
			const event: ApiRouterErrorEvent<EnvT> = {
				routeKey: route.key,
				status: res.status,
				errorCode: this.responder.errorCodeOf(res) ?? `http_${res.status}`,
				req,
				env
			};

			if (thrown) {
				event.error = thrown.error;
			}

			this.report(event);
		}

		return res;
	}

	/** The response that refuses the request, or `undefined` to run the handler. */
	private async refuse(route: ApiRoute<EnvT>, req: Request, env: EnvT): Promise<Response | undefined> {
		if (route.public) {
			return undefined;
		}

		if (!this.authorize) {
			return this.responder.unauthorized({errorCode: 'unauthorized'});
		}

		return this.authorize(req, env);
	}

	private report(event: ApiRouterErrorEvent<EnvT>): void {
		if (!this.onError) {
			return;
		}

		try {
			this.onError(event);
		} catch {
			// Reporting an error must never replace the response being sent.
		}
	}
}
