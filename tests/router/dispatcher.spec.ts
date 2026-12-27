/**
 * These tests verify the behavior defined in `_specs/router-dispatch-main.md`,
 * the authoritative reference. A test contradicting the spec is a wrong
 * test; update the spec in the same change if the function of the
 * dispatcher deliberately changes.
 */
import type {RouterContext} from '../../src/router/context';
import type {RouterDispatchError} from '../../src/router/dispatch/error';
import {RouterDispatcher} from '../../src/router/dispatcher';
import type {RouterDispatcherOutcomes} from '../../src/router/dispatcher/outcomes';
import type {RouterGate} from '../../src/router/gate';
import type {RouterHandler} from '../../src/router/handler';
import type {RouterPreflight} from '../../src/router/preflight';

interface TestEnv {
	readonly name: string;
}

describe('RouterDispatcher', () => {
	let env: TestEnv;
	let outcomes: {[K in keyof RouterDispatcherOutcomes<TestEnv>]: jest.Mock};
	let dispatcher: RouterDispatcher<TestEnv>;

	function request(method: string, path: string): Request {
		return new Request(`https://h.test${path}`, {method});
	}

	async function bodyOf(response: Response): Promise<string> {
		return response.text();
	}

	beforeAll(() => {
		env = {name: 'test-env'};
	});

	beforeEach(() => {
		outcomes = {
			notFound: jest.fn(() => new Response('not-found', {status: 404})),
			methodNotAllowed: jest.fn(() => new Response('method-not-allowed', {status: 405})),
			methodUnsupported: jest.fn(() => new Response('method-unsupported', {status: 405})),
			pathInvalid: jest.fn(() => new Response('path-invalid', {status: 404})),
			error: jest.fn(() => new Response('error', {status: 500}))
		};
		dispatcher = new RouterDispatcher<TestEnv>({outcomes});
	});

	describe('add', () => {
		it('registers a route and reports success', () => {
			expect(dispatcher.add('GET', '/a', async () => new Response('a'))).toEqual({ok: true});
		});

		it('reports the Router refusal codes without throwing', () => {
			dispatcher.add('GET', '/a', async () => new Response('a'));
			expect(dispatcher.add('GET', '/a', async () => new Response('b'))).toEqual({ok: false, code: 'route-duplicate'});
			expect(dispatcher.add('GET', '/a/', async () => new Response('c'))).toEqual({
				ok: false,
				code: 'route-pattern-malformed'
			});
		});
	});

	describe('add gates', () => {
		it.each([[null], [{}], ['gate'], [5]])('refuses a gate list that is not an array: %p', async (gates) => {
			const handler = async (): Promise<Response> => new Response('a');
			expect(dispatcher.add('GET', '/a', handler, gates as unknown as RouterGate<TestEnv>[])).toEqual({
				ok: false,
				code: 'route-gates-invalid'
			});

			const response = await dispatcher.fetch(request('GET', '/a'), env);
			expect(await bodyOf(response)).toBe('not-found');
		});
	});

	describe('fetch', () => {
		describe('found', () => {
			it('runs the handler with the request, env and route context', async () => {
				const handler = jest.fn<Promise<Response>, Parameters<RouterHandler<TestEnv>>>(
					async () => new Response('item')
				);
				dispatcher.add('GET', '/item/:itemId', handler);
				const req = request('GET', '/item/a1?x=1&x=2');

				const response = await dispatcher.fetch(req, env);

				expect(await bodyOf(response)).toBe('item');
				expect(handler).toHaveBeenCalledTimes(1);
				const [calledReq, calledEnv, route] = handler.mock.calls[0];
				expect(calledReq).toBe(req);
				expect(calledEnv).toBe(env);
				expect(route.pattern).toBe('/item/:itemId');
				expect(route.params.get('itemId')).toBe('a1');
				expect(route.url).toBeInstanceOf(URL);
				expect(route.url.pathname).toBe('/item/a1');
				expect(route.url.searchParams.getAll('x')).toEqual(['1', '2']);
			});

			it('gives a literal route empty params and its own pattern', async () => {
				let seen: RouterContext | null = null;
				dispatcher.add('POST', '/sign-in', async (_req, _env, route) => {
					seen = route;
					return new Response('ok');
				});

				await dispatcher.fetch(request('POST', '/sign-in'), env);

				expect(seen).not.toBeNull();
				expect(seen!.params.size).toBe(0);
				expect(seen!.pattern).toBe('/sign-in');
			});

			it('never matches the query string or fragment', async () => {
				dispatcher.add('GET', '/a', async () => new Response('a'));
				expect(await bodyOf(await dispatcher.fetch(request('GET', '/a?b=/c#d'), env))).toBe('a');
			});

			it('calls no outcome handler', async () => {
				dispatcher.add('GET', '/a', async () => new Response('a'));
				await dispatcher.fetch(request('GET', '/a'), env);
				for (const outcome of Object.values(outcomes)) {
					expect(outcome).not.toHaveBeenCalled();
				}
			});
		});

		describe('outcomes', () => {
			beforeEach(() => {
				dispatcher.add('GET', '/item/:itemId', async () => new Response('item'));
			});

			it('sends an unknown path to notFound', async () => {
				const req = request('GET', '/nope');
				const response = await dispatcher.fetch(req, env);
				expect(await bodyOf(response)).toBe('not-found');
				expect(outcomes.notFound).toHaveBeenCalledWith(req, env);
			});

			it('sends a wrong method to methodNotAllowed with the allowed methods', async () => {
				const req = request('POST', '/item/a1');
				const response = await dispatcher.fetch(req, env);
				expect(await bodyOf(response)).toBe('method-not-allowed');
				expect(outcomes.methodNotAllowed).toHaveBeenCalledWith(req, env, ['GET']);
			});

			it.each([['PROPFIND'], ['HEAD'], ['patch']])('sends the method %s to methodUnsupported', async (method) => {
				const req = request(method, '/item/a1');
				const response = await dispatcher.fetch(req, env);
				expect(await bodyOf(response)).toBe('method-unsupported');
				expect(outcomes.methodUnsupported).toHaveBeenCalledWith(req, env);
			});

			it.each([
				['/item/a%201', 'path-bad-segment'],
				['/item/a1/', 'path-malformed'],
				['/item//a1', 'path-malformed'],
				['/' + 'a/'.repeat(9) + 'a', 'path-too-many-segments']
			])('sends the invalid path %p to pathInvalid as %s', async (path, code) => {
				const req = request('GET', path);
				const response = await dispatcher.fetch(req, env);
				expect(await bodyOf(response)).toBe('path-invalid');
				expect(outcomes.pathInvalid).toHaveBeenCalledWith(req, env, code);
			});

			it('sends a URL that does not parse to pathInvalid as path-malformed', async () => {
				const req = {method: 'GET', url: 'not a url'} as Request;
				const response = await dispatcher.fetch(req, env);
				expect(await bodyOf(response)).toBe('path-invalid');
				expect(outcomes.pathInvalid).toHaveBeenCalledWith(req, env, 'path-malformed');
			});

			it('accepts an async outcome handler', async () => {
				outcomes.notFound.mockImplementation(async () => new Response('async-not-found'));
				expect(await bodyOf(await dispatcher.fetch(request('GET', '/nope'), env))).toBe('async-not-found');
			});
		});

		describe('preflight', () => {
			let preflight: jest.Mock<ReturnType<RouterPreflight<TestEnv>>, Parameters<RouterPreflight<TestEnv>>>;
			let handler: jest.Mock;

			beforeEach(() => {
				preflight = jest.fn<ReturnType<RouterPreflight<TestEnv>>, Parameters<RouterPreflight<TestEnv>>>((req) =>
					req.method === 'OPTIONS' ? new Response(null, {status: 204}) : undefined
				);
				handler = jest.fn(async () => new Response('item'));
				dispatcher = new RouterDispatcher<TestEnv>({outcomes, preflight});
				dispatcher.add('GET', '/item/:itemId', handler);
			});

			it('answers before matching when it returns a Response', async () => {
				const req = request('OPTIONS', '/item/a1');
				const response = await dispatcher.fetch(req, env);
				expect(response.status).toBe(204);
				expect(preflight).toHaveBeenCalledWith(req, env);
				expect(handler).not.toHaveBeenCalled();
				expect(outcomes.methodNotAllowed).not.toHaveBeenCalled();
			});

			it('answers for a path that is not registered', async () => {
				expect((await dispatcher.fetch(request('OPTIONS', '/nope'), env)).status).toBe(204);
				expect(outcomes.notFound).not.toHaveBeenCalled();
			});

			it('continues to matching when it returns undefined', async () => {
				expect(await bodyOf(await dispatcher.fetch(request('GET', '/item/a1'), env))).toBe('item');
				expect(preflight).toHaveBeenCalledTimes(1);
				expect(handler).toHaveBeenCalledTimes(1);
			});

			it('accepts an async hook', async () => {
				preflight.mockImplementation(async () => new Response('async-preflight'));
				expect(await bodyOf(await dispatcher.fetch(request('GET', '/item/a1'), env))).toBe('async-preflight');
			});

			it('is not reached when the URL does not parse', async () => {
				await dispatcher.fetch({method: 'OPTIONS', url: 'not a url'} as Request, env);
				expect(preflight).not.toHaveBeenCalled();
				expect(outcomes.pathInvalid).toHaveBeenCalled();
			});

			it('reports preflight-threw when it throws', async () => {
				const thrown = new Error('boom');
				preflight.mockImplementation(() => {
					throw thrown;
				});
				const req = request('GET', '/item/a1');

				expect(await bodyOf(await dispatcher.fetch(req, env))).toBe('error');
				expect(outcomes.error).toHaveBeenCalledWith(req, env, {code: 'preflight-threw', cause: thrown, context: null});
				expect(handler).not.toHaveBeenCalled();
			});

			it('reports preflight-threw when its promise rejects', async () => {
				preflight.mockImplementation(async () => {
					throw new Error('boom');
				});
				await dispatcher.fetch(request('GET', '/item/a1'), env);
				expect(outcomes.error.mock.calls[0][2]).toMatchObject({code: 'preflight-threw'});
			});

			it('reports preflight-bad-return for anything but a Response or undefined', async () => {
				preflight.mockImplementation((() => ({status: 204})) as unknown as RouterPreflight<TestEnv>);
				await dispatcher.fetch(request('GET', '/item/a1'), env);
				expect(outcomes.error.mock.calls[0][2]).toEqual({code: 'preflight-bad-return', cause: {status: 204}, context: null});
				expect(handler).not.toHaveBeenCalled();
			});

			it('treats null as a bad return, not a pass', async () => {
				preflight.mockImplementation((() => null) as unknown as RouterPreflight<TestEnv>);
				await dispatcher.fetch(request('GET', '/item/a1'), env);
				expect(outcomes.error.mock.calls[0][2]).toMatchObject({code: 'preflight-bad-return', cause: null});
				expect(handler).not.toHaveBeenCalled();
			});
		});

		describe('gates', () => {
			let calls: string[];
			let handler: jest.Mock;

			function pass(name: string): RouterGate<TestEnv> {
				return () => {
					calls.push(name);
					return undefined;
				};
			}

			function stop(name: string, status: number): RouterGate<TestEnv> {
				return () => {
					calls.push(name);
					return new Response(name, {status});
				};
			}

			function lastError(): RouterDispatchError {
				return outcomes.error.mock.calls[outcomes.error.mock.calls.length - 1][2];
			}

			beforeEach(() => {
				calls = [];
				handler = jest.fn(async () => {
					calls.push('handler');
					return new Response('handler');
				});
			});

			it('runs every passing gate in order, then the handler', async () => {
				dispatcher.add('GET', '/a', handler, [pass('one'), pass('two'), pass('three')]);
				expect(await bodyOf(await dispatcher.fetch(request('GET', '/a'), env))).toBe('handler');
				expect(calls).toEqual(['one', 'two', 'three', 'handler']);
			});

			it('gives each gate the request, env and the same context the handler gets', async () => {
				const gate = jest.fn<ReturnType<RouterGate<TestEnv>>, Parameters<RouterGate<TestEnv>>>(() => undefined);
				dispatcher.add('GET', '/item/:itemId', handler, [gate]);
				const req = request('GET', '/item/a1?q=1');

				await dispatcher.fetch(req, env);

				const [gateReq, gateEnv, gateRoute] = gate.mock.calls[0];
				expect(gateReq).toBe(req);
				expect(gateEnv).toBe(env);
				expect(gateRoute.pattern).toBe('/item/:itemId');
				expect(gateRoute.params.get('itemId')).toBe('a1');
				expect(gateRoute.url.searchParams.get('q')).toBe('1');
				expect(handler.mock.calls[0][2]).toBe(gateRoute);
			});

			it('stops at the first gate that returns a Response and sends it as is', async () => {
				dispatcher.add('GET', '/a', handler, [pass('one'), stop('two', 401), stop('three', 403)]);
				const response = await dispatcher.fetch(request('GET', '/a'), env);
				expect(response.status).toBe(401);
				expect(await bodyOf(response)).toBe('two');
				expect(calls).toEqual(['one', 'two']);
				expect(handler).not.toHaveBeenCalled();
				expect(outcomes.error).not.toHaveBeenCalled();
			});

			it('runs an async gate to completion before the next one starts', async () => {
				const slow: RouterGate<TestEnv> = async () => {
					await new Promise((resolve) => setTimeout(resolve, 5));
					calls.push('slow');
					return undefined;
				};
				dispatcher.add('GET', '/a', handler, [slow, pass('next')]);
				await dispatcher.fetch(request('GET', '/a'), env);
				expect(calls).toEqual(['slow', 'next', 'handler']);
			});

			it('stops on an async gate that resolves to a Response', async () => {
				dispatcher.add('GET', '/a', handler, [async () => new Response('async-stop', {status: 403})]);
				const response = await dispatcher.fetch(request('GET', '/a'), env);
				expect(response.status).toBe(403);
				expect(handler).not.toHaveBeenCalled();
			});

			it('fails closed as gate-threw with the context when a gate throws', async () => {
				const thrown = new Error('gate');
				dispatcher.add('GET', '/item/:itemId', handler, [
					() => {
						throw thrown;
					},
					pass('after')
				]);

				expect(await bodyOf(await dispatcher.fetch(request('GET', '/item/a1'), env))).toBe('error');
				expect(lastError().code).toBe('gate-threw');
				expect(lastError().cause).toBe(thrown);
				expect(lastError().context?.pattern).toBe('/item/:itemId');
				expect(calls).toEqual([]);
				expect(handler).not.toHaveBeenCalled();
			});

			it('fails closed as gate-threw when a gate promise rejects', async () => {
				dispatcher.add('GET', '/a', handler, [
					async () => {
						throw new Error('async gate');
					}
				]);
				await dispatcher.fetch(request('GET', '/a'), env);
				expect(lastError().code).toBe('gate-threw');
				expect(handler).not.toHaveBeenCalled();
			});

			it.each([[null], [false], [0], [''], [{status: 200}], ['pass']])(
				'fails closed as gate-bad-return when a gate returns %p',
				async (value) => {
					dispatcher.add('GET', '/a', handler, [(() => value) as unknown as RouterGate<TestEnv>, pass('after')]);
					expect(await bodyOf(await dispatcher.fetch(request('GET', '/a'), env))).toBe('error');
					expect(lastError()).toMatchObject({code: 'gate-bad-return', cause: value});
					expect(lastError().context?.pattern).toBe('/a');
					expect(calls).toEqual([]);
				}
			);

			it('answers a bodyless 500 when a gate throws and the error handler fails too', async () => {
				outcomes.error.mockImplementation(() => {
					throw new Error('second');
				});
				dispatcher.add('GET', '/a', handler, [
					() => {
						throw new Error('gate');
					}
				]);
				const response = await dispatcher.fetch(request('GET', '/a'), env);
				expect(response.status).toBe(500);
				expect(await bodyOf(response)).toBe('');
				expect(handler).not.toHaveBeenCalled();
			});

			it('keeps each route to its own gates, whatever the registration order', async () => {
				dispatcher.add('GET', '/open', handler);
				dispatcher.add('GET', '/closed', handler, [stop('closed-gate', 401)]);
				dispatcher.add('GET', '/later', handler);

				expect((await dispatcher.fetch(request('GET', '/closed'), env)).status).toBe(401);
				expect((await dispatcher.fetch(request('GET', '/open'), env)).status).toBe(200);
				expect((await dispatcher.fetch(request('GET', '/later'), env)).status).toBe(200);
				expect(calls).toEqual(['closed-gate', 'handler', 'handler']);
			});

			it('keeps the gates of one path separate per method', async () => {
				dispatcher.add('GET', '/a', handler);
				dispatcher.add('POST', '/a', handler, [stop('post-gate', 401)]);
				expect((await dispatcher.fetch(request('GET', '/a'), env)).status).toBe(200);
				expect((await dispatcher.fetch(request('POST', '/a'), env)).status).toBe(401);
			});

			it('copies the gate list, so changing the array after add changes nothing', async () => {
				const list: RouterGate<TestEnv>[] = [stop('original', 401)];
				dispatcher.add('GET', '/a', handler, list);
				list.length = 0;
				list.push(pass('swapped'));

				expect((await dispatcher.fetch(request('GET', '/a'), env)).status).toBe(401);
				expect(calls).toEqual(['original']);
			});

			it('runs no gate for a request that does not match', async () => {
				const gate = jest.fn(() => undefined);
				dispatcher.add('GET', '/a', handler, [gate]);
				await dispatcher.fetch(request('POST', '/a'), env);
				await dispatcher.fetch(request('GET', '/nope'), env);
				await dispatcher.fetch(request('GET', '/a%20'), env);
				expect(gate).not.toHaveBeenCalled();
			});

			it('runs no gate when the preflight hook answers', async () => {
				const gate = jest.fn(() => undefined);
				dispatcher = new RouterDispatcher<TestEnv>({outcomes, preflight: () => new Response(null, {status: 204})});
				dispatcher.add('GET', '/a', handler, [gate]);
				expect((await dispatcher.fetch(request('GET', '/a'), env)).status).toBe(204);
				expect(gate).not.toHaveBeenCalled();
			});

			it('treats an empty gate list like no gates', async () => {
				dispatcher.add('GET', '/a', handler, []);
				expect(await bodyOf(await dispatcher.fetch(request('GET', '/a'), env))).toBe('handler');
			});
		});

		describe('failures', () => {
			function lastError(): RouterDispatchError {
				return outcomes.error.mock.calls[outcomes.error.mock.calls.length - 1][2];
			}

			it('reports handler-threw with the route context when the handler throws synchronously', async () => {
				const thrown = new Error('sync');
				dispatcher.add('GET', '/item/:itemId', (() => {
					throw thrown;
				}) as unknown as RouterHandler<TestEnv>);
				const req = request('GET', '/item/a1');

				expect(await bodyOf(await dispatcher.fetch(req, env))).toBe('error');
				const error = lastError();
				expect(error.code).toBe('handler-threw');
				expect(error.cause).toBe(thrown);
				expect(error.context?.pattern).toBe('/item/:itemId');
				expect(error.context?.params.get('itemId')).toBe('a1');
				expect(outcomes.error.mock.calls[0][0]).toBe(req);
				expect(outcomes.error.mock.calls[0][1]).toBe(env);
			});

			it('reports handler-threw when the handler promise rejects', async () => {
				dispatcher.add('GET', '/a', async () => {
					throw new Error('async');
				});
				await dispatcher.fetch(request('GET', '/a'), env);
				expect(lastError().code).toBe('handler-threw');
			});

			it('reports handler-threw for a thrown non-Error value', async () => {
				dispatcher.add('GET', '/a', async () => {
					throw 'text';
				});
				await dispatcher.fetch(request('GET', '/a'), env);
				expect(lastError()).toMatchObject({code: 'handler-threw', cause: 'text'});
			});

			it.each([[{a: 1}], [null], [undefined], ['text']])(
				'reports handler-bad-return when the handler returns %p and never turns it into JSON',
				async (value) => {
					dispatcher.add('GET', '/a', (async () => value) as unknown as RouterHandler<TestEnv>);
					const response = await dispatcher.fetch(request('GET', '/a'), env);
					expect(await bodyOf(response)).toBe('error');
					expect(lastError()).toMatchObject({code: 'handler-bad-return', cause: value});
					expect(lastError().context?.pattern).toBe('/a');
				}
			);

			it('reports outcome-threw with no context when an outcome handler throws', async () => {
				const thrown = new Error('outcome');
				outcomes.notFound.mockImplementation(() => {
					throw thrown;
				});
				expect(await bodyOf(await dispatcher.fetch(request('GET', '/nope'), env))).toBe('error');
				expect(lastError()).toEqual({code: 'outcome-threw', cause: thrown, context: null});
			});

			it('reports outcome-bad-return when an outcome handler returns no Response', async () => {
				outcomes.methodUnsupported.mockImplementation(() => 'nope');
				await dispatcher.fetch(request('PROPFIND', '/a'), env);
				expect(lastError()).toEqual({code: 'outcome-bad-return', cause: 'nope', context: null});
			});

			it('accepts an async error handler', async () => {
				outcomes.error.mockImplementation(async () => new Response('async-error', {status: 503}));
				dispatcher.add('GET', '/a', async () => {
					throw new Error('x');
				});
				const response = await dispatcher.fetch(request('GET', '/a'), env);
				expect(response.status).toBe(503);
				expect(await bodyOf(response)).toBe('async-error');
			});

			describe('when the error handler fails too', () => {
				beforeEach(() => {
					dispatcher.add('GET', '/a', async () => {
						throw new Error('first');
					});
				});

				async function expectFallback(): Promise<void> {
					const response = await dispatcher.fetch(request('GET', '/a'), env);
					expect(response.status).toBe(500);
					expect(await bodyOf(response)).toBe('');
					expect(outcomes.error).toHaveBeenCalledTimes(1);
				}

				it('answers a bodyless 500 when it throws', async () => {
					outcomes.error.mockImplementation(() => {
						throw new Error('second');
					});
					await expectFallback();
				});

				it('answers a bodyless 500 when its promise rejects', async () => {
					outcomes.error.mockImplementation(async () => {
						throw new Error('second');
					});
					await expectFallback();
				});

				it('answers a bodyless 500 when it returns no Response', async () => {
					outcomes.error.mockImplementation(() => ({status: 500}));
					await expectFallback();
				});
			});

			it('never rejects, whatever fails', async () => {
				for (const key of Object.keys(outcomes) as (keyof typeof outcomes)[]) {
					outcomes[key].mockImplementation(() => {
						throw new Error(key);
					});
				}
				dispatcher.add('GET', '/a', async () => {
					throw new Error('handler');
				});

				for (const req of [
					request('GET', '/a'),
					request('GET', '/nope'),
					request('POST', '/a'),
					request('PROPFIND', '/a'),
					request('GET', '/a%20'),
					{method: 'GET', url: 'not a url'} as Request
				]) {
					await expect(dispatcher.fetch(req, env)).resolves.toBeInstanceOf(Response);
				}
			});
		});
	});
});
