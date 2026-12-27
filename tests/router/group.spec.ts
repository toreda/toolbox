/**
 * These tests verify the Route Groups section of
 * `_specs/router-dispatch-main.md`, the authoritative reference. A test
 * contradicting the spec is a wrong test; update the spec in the same
 * change if the function of route groups deliberately changes.
 */
import {RouterDefaults} from '../../src/router/defaults';
import {RouterDispatcher} from '../../src/router/dispatcher';
import type {RouterDispatcherOutcomes} from '../../src/router/dispatcher/outcomes';
import type {RouterGate} from '../../src/router/gate';
import {RouterGroup} from '../../src/router/group';
import type {RouterGroupResult} from '../../src/router/group/result';
import type {RouterHandler} from '../../src/router/handler';
import type {RouterMethod} from '../../src/router/method';

interface TestEnv {
	readonly name: string;
}

describe('RouterGroup', () => {
	let env: TestEnv;
	let outcomes: {[K in keyof RouterDispatcherOutcomes<TestEnv>]: jest.Mock};
	let dispatcher: RouterDispatcher<TestEnv>;
	let calls: string[];

	function request(method: string, path: string): Request {
		return new Request(`https://h.test${path}`, {method});
	}

	function handler(name: string): RouterHandler<TestEnv> {
		return async (_req, _env, route) => {
			calls.push(name);
			return new Response(`${name} ${route.pattern}`);
		};
	}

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

	/** The group from a result the test expects to succeed. */
	function ok(result: RouterGroupResult<TestEnv>): RouterGroup<TestEnv> {
		if (!result.ok) {
			throw new Error(`expected a group, got ${result.code}`);
		}

		return result.group;
	}

	async function body(method: string, path: string): Promise<string> {
		return (await dispatcher.fetch(request(method, path), env)).text();
	}

	beforeAll(() => {
		env = {name: 'test-env'};
	});

	beforeEach(() => {
		calls = [];
		outcomes = {
			notFound: jest.fn(() => new Response('not-found', {status: 404})),
			methodNotAllowed: jest.fn(() => new Response('method-not-allowed', {status: 405})),
			methodUnsupported: jest.fn(() => new Response('method-unsupported', {status: 405})),
			pathInvalid: jest.fn(() => new Response('path-invalid', {status: 404})),
			error: jest.fn(() => new Response('error', {status: 500}))
		};
		dispatcher = new RouterDispatcher<TestEnv>({outcomes});
	});

	describe('create', () => {
		it('creates a group with a prefix and no gates', () => {
			const group = ok(dispatcher.group('/social'));
			expect(group.prefix).toBe('/social');
			expect(group.gates).toEqual([]);
		});

		it('creates a group with gates and no prefix', () => {
			const gate = pass('g');
			const group = ok(dispatcher.group('', [gate]));
			expect(group.prefix).toBe('');
			expect(group.gates).toEqual([gate]);
		});

		it('accepts a prefix with a parameter', () => {
			expect(ok(dispatcher.group('/space/:spaceId')).prefix).toBe('/space/:spaceId');
		});

		it.each([
			['/', 'group-prefix-malformed'],
			['social', 'group-prefix-malformed'],
			['/social/', 'group-prefix-malformed'],
			['/a//b', 'group-prefix-malformed'],
			['/' + 'a'.repeat(RouterDefaults.maxPathLength), 'group-prefix-too-long'],
			['/a'.repeat(RouterDefaults.maxSegments + 1), 'group-prefix-too-many-segments'],
			['/a b', 'group-prefix-bad-segment'],
			['/a%20b', 'group-prefix-bad-segment'],
			['/:1bad', 'group-prefix-bad-segment'],
			['/' + 'a'.repeat(RouterDefaults.maxSegmentLength + 1), 'group-prefix-bad-segment']
		])('refuses the prefix %p as %s', (prefix, code) => {
			expect(dispatcher.group(prefix)).toEqual({ok: false, code});
		});

		it.each([[null], [undefined], [5]])('refuses the non-string prefix %p as malformed', (prefix) => {
			expect(dispatcher.group(prefix as unknown as string)).toEqual({ok: false, code: 'group-prefix-malformed'});
		});

		it.each([[null], [{}], ['gate']])('refuses a gate list that is not an array: %p', (gates) => {
			expect(dispatcher.group('/a', gates as unknown as RouterGate<TestEnv>[])).toEqual({
				ok: false,
				code: 'group-gates-invalid'
			});
		});

		it('copies the gate list, so changing the array afterwards changes nothing', async () => {
			const list: RouterGate<TestEnv>[] = [stop('original', 401)];
			const group = ok(dispatcher.group('/a', list));
			list.length = 0;
			group.add('GET', '/b', handler('h'));

			expect((await dispatcher.fetch(request('GET', '/a/b'), env)).status).toBe(401);
			expect(Object.isFrozen(group.gates)).toBe(true);
		});
	});

	describe('group (nesting)', () => {
		it('joins the child prefix after the parent prefix', () => {
			const child = ok(ok(dispatcher.group('/a')).group('/b'));
			expect(child.prefix).toBe('/a/b');
		});

		it('runs the parent gates before the child gates, at any depth', async () => {
			const top = ok(dispatcher.group('', [pass('passport')]));
			const social = ok(top.group('/social', [pass('registered')]));
			const deep = ok(social.group('/friends', [pass('deep')]));
			deep.add('GET', '/:friendId', handler('h'));

			expect(await body('GET', '/social/friends/f1')).toBe('h /social/friends/:friendId');
			expect(calls).toEqual(['passport', 'registered', 'deep', 'h']);
		});

		it('leaves the parent unchanged when a child is created', async () => {
			const top = ok(dispatcher.group('/a', [pass('parent')]));
			ok(top.group('/b', [stop('child', 401)]));
			top.add('GET', '/c', handler('h'));

			expect(top.prefix).toBe('/a');
			expect(top.gates).toHaveLength(1);
			expect(await body('GET', '/a/c')).toBe('h /a/c');
			expect(calls).toEqual(['parent', 'h']);
		});

		it('allows a child with no prefix that only adds gates', async () => {
			const child = ok(ok(dispatcher.group('/a')).group('', [pass('extra')]));
			expect(child.prefix).toBe('/a');
			child.add('GET', '/b', handler('h'));
			await body('GET', '/a/b');
			expect(calls).toEqual(['extra', 'h']);
		});

		it('checks the child prefix alone, so /a and b never join into /ab', () => {
			expect(ok(dispatcher.group('/a')).group('b')).toEqual({ok: false, code: 'group-prefix-malformed'});
		});

		it('refuses a child whose joined prefix passes a limit', () => {
			const half = '/a'.repeat(RouterDefaults.maxSegments / 2);
			const parent = ok(dispatcher.group(half));
			expect(parent.group(half).ok).toBe(true);
			expect(parent.group(half + '/a')).toEqual({ok: false, code: 'group-prefix-too-many-segments'});
		});

		it('refuses a child gate list that is not an array', () => {
			expect(ok(dispatcher.group('/a')).group('/b', null as unknown as RouterGate<TestEnv>[])).toEqual({
				ok: false,
				code: 'group-gates-invalid'
			});
		});
	});

	describe('add', () => {
		it('registers prefix + pattern and reports the full pattern', async () => {
			const group = ok(dispatcher.group('/social'));
			expect(group.add('GET', '/friends/:friendId', handler('h'))).toEqual({ok: true});
			expect(await body('GET', '/social/friends/f1')).toBe('h /social/friends/:friendId');
			expect(await body('GET', '/friends/f1')).toBe('not-found');
		});

		it('registers the prefix itself for the pattern /', async () => {
			ok(dispatcher.group('/social')).add('GET', '/', handler('root'));
			expect(await body('GET', '/social')).toBe('root /social');
		});

		it('registers / for the pattern / in a group with no prefix', async () => {
			ok(dispatcher.group('')).add('GET', '/', handler('root'));
			expect(await body('GET', '/')).toBe('root /');
		});

		it('attaches the group gates to every route it registers', async () => {
			const group = ok(dispatcher.group('/a', [stop('gate', 401)]));
			group.add('GET', '/one', handler('one'));
			group.add('POST', '/two', handler('two'));

			expect((await dispatcher.fetch(request('GET', '/a/one'), env)).status).toBe(401);
			expect((await dispatcher.fetch(request('POST', '/a/two'), env)).status).toBe(401);
			expect(calls).toEqual(['gate', 'gate']);
		});

		it('never lends its gates to a route registered elsewhere, before or after', async () => {
			dispatcher.add('GET', '/before', handler('before'));
			ok(dispatcher.group('/closed', [stop('gate', 401)])).add('GET', '/x', handler('closed'));
			ok(dispatcher.group('/open')).add('GET', '/x', handler('open'));
			dispatcher.add('GET', '/after', handler('after'));

			expect(await body('GET', '/before')).toBe('before /before');
			expect(await body('GET', '/open/x')).toBe('open /open/x');
			expect(await body('GET', '/after')).toBe('after /after');
			expect((await dispatcher.fetch(request('GET', '/closed/x'), env)).status).toBe(401);
		});

		it.each([['friends'], [''], [null]])('refuses the pattern %p that does not start with /', (pattern) => {
			const group = ok(dispatcher.group('/social'));
			expect(group.add('GET', pattern as unknown as string, handler('h'))).toEqual({
				ok: false,
				code: 'route-pattern-malformed'
			});
		});

		it('reports the Router refusal for the full path', () => {
			const group = ok(dispatcher.group('/social'));
			expect(group.add('GET', '/a/', handler('h'))).toEqual({ok: false, code: 'route-pattern-malformed'});
			expect(group.add('GET', '/a b', handler('h'))).toEqual({ok: false, code: 'route-pattern-bad-segment'});
			expect(group.add('TRACE' as RouterMethod, '/a', handler('h'))).toEqual({
				ok: false,
				code: 'route-method-unsupported'
			});
		});

		it('counts the prefix toward the segment limit', () => {
			const group = ok(dispatcher.group('/a'.repeat(RouterDefaults.maxSegments - 1)));
			expect(group.add('GET', '/b', handler('h'))).toEqual({ok: true});
			expect(group.add('GET', '/b/c', handler('h'))).toEqual({ok: false, code: 'route-pattern-too-many-segments'});
		});

		it('refuses a parameter name repeated across prefix and pattern', () => {
			const group = ok(dispatcher.group('/space/:id'));
			expect(group.add('GET', '/item/:id', handler('h'))).toEqual({ok: false, code: 'route-param-duplicate'});
		});

		it('refuses the same full route registered through two groups', () => {
			ok(dispatcher.group('/a')).add('GET', '/b/c', handler('first'));
			expect(ok(dispatcher.group('/a/b')).add('GET', '/c', handler('second'))).toEqual({
				ok: false,
				code: 'route-duplicate'
			});
		});

		it('refuses a route that duplicates one added to the dispatcher directly', () => {
			dispatcher.add('GET', '/a/b', handler('direct'));
			expect(ok(dispatcher.group('/a')).add('GET', '/b', handler('group'))).toEqual({
				ok: false,
				code: 'route-duplicate'
			});
		});

		it('counts every group route toward the one router limit', () => {
			const one = ok(dispatcher.group('/one'));
			const two = ok(dispatcher.group('/two'));
			for (let i = 0; i < RouterDefaults.maxRoutes; i++) {
				expect((i % 2 === 0 ? one : two).add('GET', `/r${i}`, handler('h'))).toEqual({ok: true});
			}

			expect(one.add('GET', '/more', handler('h'))).toEqual({ok: false, code: 'route-limit-reached'});
		});
	});

	describe('addMethods', () => {
		it('registers one route per method with the same handler and gates', async () => {
			const group = ok(dispatcher.group('/app', [pass('gate')]));
			expect(group.addMethods(['GET', 'POST'], '/load', handler('load'))).toEqual({ok: true});

			expect(await body('GET', '/app/load')).toBe('load /app/load');
			expect(await body('POST', '/app/load')).toBe('load /app/load');
			expect(calls).toEqual(['gate', 'load', 'gate', 'load']);
			expect(await body('PUT', '/app/load')).toBe('method-not-allowed');
			expect(outcomes.methodNotAllowed.mock.calls[0][2]).toEqual(['GET', 'POST']);
		});

		it('works with the root pattern', async () => {
			ok(dispatcher.group('/social')).addMethods(['GET', 'DELETE'], '/', handler('root'));
			expect(await body('DELETE', '/social')).toBe('root /social');
		});

		it.each([[null], [undefined], ['GET'], [{}]])('refuses a method list that is not an array: %p', (methods) => {
			const group = ok(dispatcher.group('/a'));
			expect(group.addMethods(methods as unknown as RouterMethod[], '/b', handler('h'))).toEqual({
				ok: false,
				method: null,
				code: 'route-methods-invalid'
			});
		});

		it('refuses an empty method list', () => {
			expect(ok(dispatcher.group('/a')).addMethods([], '/b', handler('h'))).toEqual({
				ok: false,
				method: null,
				code: 'route-methods-empty'
			});
		});

		it('stops at the first refusal, reports its method, and keeps the methods before it', async () => {
			const group = ok(dispatcher.group('/a'));
			group.add('POST', '/b', handler('existing'));

			expect(group.addMethods(['GET', 'POST', 'PUT'], '/b', handler('many'))).toEqual({
				ok: false,
				method: 'POST',
				code: 'route-duplicate'
			});
			expect(await body('GET', '/a/b')).toBe('many /a/b');
			expect(await body('POST', '/a/b')).toBe('existing /a/b');
			expect(await body('PUT', '/a/b')).toBe('method-not-allowed');
		});

		it('refuses a method listed twice on its second registration', () => {
			expect(ok(dispatcher.group('/a')).addMethods(['GET', 'GET'], '/b', handler('h'))).toEqual({
				ok: false,
				method: 'GET',
				code: 'route-duplicate'
			});
		});

		it('reports an unsupported method in the list', () => {
			expect(
				ok(dispatcher.group('/a')).addMethods(['GET', 'HEAD' as RouterMethod], '/b', handler('h'))
			).toEqual({ok: false, method: 'HEAD', code: 'route-method-unsupported'});
		});

		it('reports a bad pattern against the first method', () => {
			expect(ok(dispatcher.group('/a')).addMethods(['GET', 'POST'], 'b', handler('h'))).toEqual({
				ok: false,
				method: 'GET',
				code: 'route-pattern-malformed'
			});
		});
	});
});
