import {ApiResponder} from '../../src/api/responder';
import {ApiRouter} from '../../src/api/router';
import type {ApiRouterErrorEvent} from '../../src/api/router/error/event';
import type {ApiRouterInit} from '../../src/api/router/init';

const ORIGIN = 'https://api.test';

interface TestEnv {
	user: string | null;
}

function request(method: string, path: string): Request {
	return new Request(`${ORIGIN}${path}`, {method});
}

describe('ApiRouter', () => {
	let responder: ApiResponder;
	let onError: jest.Mock<void, [ApiRouterErrorEvent<TestEnv>]>;

	function make(overrides: Partial<ApiRouterInit<TestEnv>> = {}): ApiRouter<TestEnv> {
		return new ApiRouter<TestEnv>({
			base: '/v1',
			responder,
			authorize: (_req, env) => (env.user ? undefined : responder.unauthorized({errorCode: 'no_user'})),
			onError,
			...overrides
		});
	}

	function code(res: Response): string | null {
		return responder.errorCodeOf(res);
	}

	beforeEach(() => {
		responder = new ApiResponder();
		onError = jest.fn();
	});

	describe('registration', () => {
		it('prefixes every route with the base path', async () => {
			const router = make().get('/one', () => new Response('one'), {public: true});

			expect(await (await router.fetch(request('GET', '/v1/one'), {user: null})).text()).toBe('one');
			expect((await router.fetch(request('GET', '/one'), {user: null})).status).toBe(404);
		});

		it('registers routes without a base', async () => {
			const router = make({base: undefined}).get('/one', () => new Response('one'), {public: true});

			expect((await router.fetch(request('GET', '/one'), {user: null})).status).toBe(200);
		});

		it.each(['get', 'post', 'put', 'patch', 'delete'] as const)('registers a %s route', async (name) => {
			const router = make();
			router[name]('/thing', () => new Response(name), {public: true});

			const res = await router.fetch(request(name.toUpperCase(), '/v1/thing'), {user: null});

			expect(await res.text()).toBe(name);
		});

		it('throws when a route is registered twice', () => {
			const router = make().get('/one', () => new Response());

			expect(() => router.get('/one', () => new Response())).toThrow('route-duplicate');
		});

		it('throws when a pattern is malformed', () => {
			expect(() => make().get('/one/', () => new Response())).toThrow('route-pattern-malformed');
		});
	});

	describe('matching', () => {
		it('passes route parameters to the handler', async () => {
			const router = make().get('/item/:itemId', (_req, _env, params) => new Response(params.get('itemId')), {
				public: true
			});

			const res = await router.fetch(request('GET', '/v1/item/abc'), {user: null});

			expect(await res.text()).toBe('abc');
		});

		it('passes the env to the handler', async () => {
			const router = make().get('/who', (_req, env) => new Response(env.user));

			expect(await (await router.fetch(request('GET', '/v1/who'), {user: 'u1'})).text()).toBe('u1');
		});

		it('ignores the query string when matching', async () => {
			const router = make().get('/one', () => new Response('one'), {public: true});

			expect((await router.fetch(request('GET', '/v1/one?a=1'), {user: null})).status).toBe(200);
		});

		it('answers 404 not_found when no route matches', async () => {
			const res = await make().fetch(request('GET', '/v1/missing'), {user: 'u1'});

			expect(res.status).toBe(404);
			expect(code(res)).toBe('not_found');
		});

		it('answers 404 not_found for a path the router rejects', async () => {
			const router = make().get('/one', () => new Response('one'), {public: true});

			const res = await router.fetch(request('GET', '/v1/one/'), {user: null});

			expect(res.status).toBe(404);
			expect(code(res)).toBe('not_found');
		});

		it('answers 405 with the allowed methods when the path exists under another method', async () => {
			const router = make()
				.get('/one', () => new Response())
				.put('/one', () => new Response());

			const res = await router.fetch(request('POST', '/v1/one'), {user: 'u1'});

			expect(res.status).toBe(405);
			expect(code(res)).toBe('method_not_allowed');
			expect(res.headers.get('Allow')).toBe('GET, PUT');
		});

		it('answers 405 for a method the router does not support', async () => {
			const router = make().get('/one', () => new Response(), {public: true});

			const res = await router.fetch(request('HEAD', '/v1/one'), {user: null});

			expect(res.status).toBe(405);
			expect(code(res)).toBe('method_unsupported');
		});
	});

	describe('authorize', () => {
		it('refuses a non-public route with the response authorize returns', async () => {
			const handler = jest.fn(() => new Response());
			const router = make().get('/private', handler);

			const res = await router.fetch(request('GET', '/v1/private'), {user: null});

			expect(res.status).toBe(401);
			expect(code(res)).toBe('no_user');
			expect(handler).not.toHaveBeenCalled();
		});

		it('runs the handler when authorize returns undefined', async () => {
			const router = make().get('/private', () => new Response('in'));

			expect(await (await router.fetch(request('GET', '/v1/private'), {user: 'u1'})).text()).toBe('in');
		});

		it('skips authorize for a public route', async () => {
			const authorize = jest.fn(() => responder.unauthorized());
			const router = make({authorize}).get('/open', () => new Response('open'), {public: true});

			const res = await router.fetch(request('GET', '/v1/open'), {user: null});

			expect(await res.text()).toBe('open');
			expect(authorize).not.toHaveBeenCalled();
		});

		it('awaits an async authorize', async () => {
			const router = make({authorize: async () => responder.forbidden({errorCode: 'nope'})}).get(
				'/private',
				() => new Response()
			);

			expect((await router.fetch(request('GET', '/v1/private'), {user: 'u1'})).status).toBe(403);
		});

		it('answers 401 on non-public routes when no authorize was given', async () => {
			const handler = jest.fn(() => new Response());
			const router = make({authorize: undefined}).get('/private', handler);

			const res = await router.fetch(request('GET', '/v1/private'), {user: 'u1'});

			expect(res.status).toBe(401);
			expect(code(res)).toBe('unauthorized');
			expect(handler).not.toHaveBeenCalled();
		});

		it('answers 500 and reports when authorize throws', async () => {
			const handler = jest.fn(() => new Response());
			const router = make({
				authorize: () => {
					throw new Error('auth store down');
				}
			}).get('/private', handler);

			const res = await router.fetch(request('GET', '/v1/private'), {user: 'u1'});

			expect(res.status).toBe(500);
			expect(handler).not.toHaveBeenCalled();
			expect(onError).toHaveBeenCalledTimes(1);
		});

		it('does not check authorization for a path that matches no route', async () => {
			const authorize = jest.fn(() => responder.unauthorized());

			const res = await make({authorize}).fetch(request('GET', '/v1/missing'), {user: null});

			expect(res.status).toBe(404);
			expect(authorize).not.toHaveBeenCalled();
		});
	});

	describe('preflight', () => {
		it('answers OPTIONS with 204 by default, without matching a route', async () => {
			const res = await make().fetch(request('OPTIONS', '/v1/anything'), {user: null});

			expect(res.status).toBe(204);
		});

		it('answers OPTIONS with the configured preflight', async () => {
			const router = make({
				preflight: () => responder.noContent({headers: {'Access-Control-Allow-Origin': '*'}})
			});

			const res = await router.fetch(request('OPTIONS', '/v1/anything'), {user: null});

			expect(res.status).toBe(204);
			expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
		});

		it('falls back to a plain 204 when the preflight throws', async () => {
			const router = make({
				preflight: () => {
					throw new Error('bad preflight');
				}
			});

			expect((await router.fetch(request('OPTIONS', '/v1/anything'), {user: null})).status).toBe(204);
		});
	});

	describe('errors', () => {
		it('turns a thrown error into a 500 without leaking its message', async () => {
			const router = make().get(
				'/boom',
				() => {
					throw new Error('secret table name');
				},
				{public: true}
			);

			const res = await router.fetch(request('GET', '/v1/boom'), {user: null});

			expect(res.status).toBe(500);
			expect(code(res)).toBe('server_internal');
			expect(await res.text()).not.toContain('secret table name');
		});

		it('turns a rejected async handler into a 500', async () => {
			const router = make().get(
				'/boom',
				async () => {
					throw new Error('async failure');
				},
				{public: true}
			);

			expect((await router.fetch(request('GET', '/v1/boom'), {user: null})).status).toBe(500);
		});

		it('reports a thrown error with the route pattern, not the request path', async () => {
			const error = new Error('boom');
			const env: TestEnv = {user: null};
			const req = request('GET', '/v1/item/abc');
			const router = make().get(
				'/item/:itemId',
				() => {
					throw error;
				},
				{public: true}
			);

			await router.fetch(req, env);

			expect(onError).toHaveBeenCalledTimes(1);
			expect(onError.mock.calls[0][0]).toEqual({
				routeKey: 'GET /v1/item/:itemId',
				status: 500,
				errorCode: 'server_internal',
				error,
				req,
				env
			});
		});

		it('reports a 5xx response a handler returned, with its own code and no error', async () => {
			const router = make().get('/down', () => responder.serviceUnavailable({errorCode: 'store_down'}), {
				public: true
			});

			await router.fetch(request('GET', '/v1/down'), {user: null});

			expect(onError).toHaveBeenCalledTimes(1);
			const event = onError.mock.calls[0][0];
			expect(event).toMatchObject({routeKey: 'GET /v1/down', status: 503, errorCode: 'store_down'});
			expect('error' in event).toBe(false);
		});

		it('reports a 5xx response with no error code as http_<status>', async () => {
			const router = make().get('/bad', () => new Response(null, {status: 502}), {public: true});

			await router.fetch(request('GET', '/v1/bad'), {user: null});

			expect(onError.mock.calls[0][0].errorCode).toBe('http_502');
		});

		it.each([200, 400, 401, 404, 499])('does not report a %i response', async (status) => {
			const router = make().get('/x', () => new Response(null, {status}), {public: true});

			await router.fetch(request('GET', '/v1/x'), {user: null});

			expect(onError).not.toHaveBeenCalled();
		});

		it('does not report a 404 or 405 the router itself answered', async () => {
			const router = make().get('/one', () => new Response());

			await router.fetch(request('GET', '/v1/missing'), {user: 'u1'});
			await router.fetch(request('POST', '/v1/one'), {user: 'u1'});

			expect(onError).not.toHaveBeenCalled();
		});

		it('still answers when onError throws', async () => {
			onError.mockImplementation(() => {
				throw new Error('reporter down');
			});
			const router = make().get(
				'/boom',
				() => {
					throw new Error('boom');
				},
				{public: true}
			);

			const res = await router.fetch(request('GET', '/v1/boom'), {user: null});

			expect(res.status).toBe(500);
		});

		it('answers a 500 without an onError', async () => {
			const router = make({onError: undefined}).get(
				'/boom',
				() => {
					throw new Error('boom');
				},
				{public: true}
			);

			expect((await router.fetch(request('GET', '/v1/boom'), {user: null})).status).toBe(500);
		});
	});
});
