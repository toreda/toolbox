/**
 * These tests verify the Versioned Groups section of
 * `_specs/router-dispatch-main.md`, the authoritative reference. A test
 * contradicting the spec is a wrong test; update the spec in the same
 * change if the function of versioned groups deliberately changes.
 */
import type {RouterContext} from '../../../src/router/context';
import {RouterDefaults} from '../../../src/router/defaults';
import {RouterDispatcher} from '../../../src/router/dispatcher';
import type {RouterDispatcherOutcomes} from '../../../src/router/dispatcher/outcomes';
import type {RouterGate} from '../../../src/router/gate';
import type {RouterGroup} from '../../../src/router/group';
import type {RouterGroupResult} from '../../../src/router/group/result';
import type {RouterHandler} from '../../../src/router/handler';
import type {RouterVersion} from '../../../src/router/version';
import type {RouterVersionOutcomes} from '../../../src/router/version/outcomes';
import type {RouterVersionedGroup} from '../../../src/router/versioned/group';
import type {RouterVersionedGroupResult} from '../../../src/router/versioned/group/result';

interface TestEnv {
	readonly name: string;
}

describe('RouterVersionedGroup', () => {
	let env: TestEnv;
	let outcomes: {[K in keyof RouterDispatcherOutcomes<TestEnv>]: jest.Mock};
	let versionOutcomes: {[K in keyof RouterVersionOutcomes<TestEnv>]: jest.Mock};
	let dispatcher: RouterDispatcher<TestEnv>;
	let calls: string[];
	let seen: RouterContext | null;

	function v(major: number, minor: number): RouterVersion {
		return {major, minor};
	}

	function request(method: string, path: string): Request {
		return new Request(`https://h.test${path}`, {method});
	}

	function handler(name: string): RouterHandler<TestEnv> {
		return async (_req, _env, route) => {
			calls.push(name);
			seen = route;
			return new Response(name);
		};
	}

	function pass(name: string): RouterGate<TestEnv> {
		return () => {
			calls.push(name);
			return undefined;
		};
	}

	function okGroup(result: RouterGroupResult<TestEnv>): RouterGroup<TestEnv> {
		if (!result.ok) {
			throw new Error(`expected a group, got ${result.code}`);
		}

		return result.group;
	}

	function ok(result: RouterVersionedGroupResult<TestEnv>): RouterVersionedGroup<TestEnv> {
		if (!result.ok) {
			throw new Error(`expected a versioned group, got ${result.code}`);
		}

		return result.group;
	}

	function catalog(served: RouterVersion[] = [v(1, 2)], gates?: RouterGate<TestEnv>[]): RouterVersionedGroup<TestEnv> {
		return ok(dispatcher.versionedGroup('/catalog', {served, outcomes: versionOutcomes, gates}));
	}

	async function body(method: string, path: string): Promise<string> {
		return (await dispatcher.fetch(request(method, path), env)).text();
	}

	beforeAll(() => {
		env = {name: 'test-env'};
	});

	beforeEach(() => {
		calls = [];
		seen = null;
		outcomes = {
			notFound: jest.fn(() => new Response('not-found', {status: 404})),
			methodNotAllowed: jest.fn(() => new Response('method-not-allowed', {status: 405})),
			methodUnsupported: jest.fn(() => new Response('method-unsupported', {status: 405})),
			pathInvalid: jest.fn(() => new Response('path-invalid', {status: 404})),
			error: jest.fn(() => new Response('error', {status: 500}))
		};
		versionOutcomes = {
			malformed: jest.fn(() => new Response('version-malformed', {status: 404})),
			majorUnsupported: jest.fn(() => new Response('major-unsupported', {status: 426})),
			minorUnsupported: jest.fn(() => new Response('minor-unsupported', {status: 404}))
		};
		dispatcher = new RouterDispatcher<TestEnv>({outcomes});
	});

	describe('create', () => {
		it('creates a group with its prefix and a frozen copy of the served versions', () => {
			const served = [v(1, 2)];
			const group = catalog(served);
			served.push(v(2, 0));

			expect(group.prefix).toBe('/catalog');
			expect(group.served).toEqual([{major: 1, minor: 2}]);
			expect(Object.isFrozen(group.served)).toBe(true);
		});

		it('accepts several majors and major 0', () => {
			expect(catalog([v(0, 3), v(1, 0), v(2, 5)]).served).toHaveLength(3);
		});

		it.each([
			['an empty list', []],
			['a major twice', [v(1, 0), v(1, 2)]],
			['a negative number', [v(-1, 0)]],
			['a fraction', [v(1, 0.5)]],
			['a number past the digit limit', [v(10 ** RouterDefaults.maxVersionDigits, 0)]],
			['a missing minor', [{major: 1} as RouterVersion]],
			['a string number', [{major: '1', minor: 0} as unknown as RouterVersion]],
			['null', [null as unknown as RouterVersion]]
		])('refuses a served list with %s', (_label, served) => {
			expect(dispatcher.versionedGroup('/catalog', {served, outcomes: versionOutcomes})).toEqual({
				ok: false,
				code: 'group-versions-invalid'
			});
		});

		it('refuses a served value that is not an array', () => {
			expect(
				dispatcher.versionedGroup('/catalog', {served: null as unknown as RouterVersion[], outcomes: versionOutcomes})
			).toEqual({ok: false, code: 'group-versions-invalid'});
		});

		it.each([
			['', 'group-prefix-malformed'],
			['/', 'group-prefix-malformed'],
			['catalog', 'group-prefix-malformed'],
			['/catalog/', 'group-prefix-malformed'],
			['/cat alog', 'group-prefix-bad-segment'],
			['/a'.repeat(RouterDefaults.maxSegments + 1), 'group-prefix-too-many-segments']
		])('refuses the prefix %p as %s', (prefix, code) => {
			expect(dispatcher.versionedGroup(prefix, {served: [v(1, 0)], outcomes: versionOutcomes})).toEqual({
				ok: false,
				code
			});
		});

		it('refuses a gate list that is not an array', () => {
			expect(
				dispatcher.versionedGroup('/catalog', {
					served: [v(1, 0)],
					outcomes: versionOutcomes,
					gates: {} as unknown as RouterGate<TestEnv>[]
				})
			).toEqual({ok: false, code: 'group-gates-invalid'});
		});

		it('refuses a null gate list rather than reading it as no gates', () => {
			expect(
				dispatcher.versionedGroup('/catalog', {
					served: [v(1, 0)],
					outcomes: versionOutcomes,
					gates: null as unknown as RouterGate<TestEnv>[]
				})
			).toEqual({ok: false, code: 'group-gates-invalid'});
		});

		it('reads an undefined gate list as no gates', () => {
			const group = ok(
				dispatcher.versionedGroup('/catalog', {served: [v(1, 0)], outcomes: versionOutcomes, gates: undefined})
			);
			expect(group.gates).toHaveLength(0);
		});

		it.each([[null], [undefined], ['init'], [1]])('refuses the init %p without throwing', (init) => {
			expect(
				dispatcher.versionedGroup('/catalog', init as unknown as Parameters<typeof dispatcher.versionedGroup>[1])
			).toEqual({ok: false, code: 'group-versions-invalid'});
		});

		it('nests inside a plain group after its prefix and gates', () => {
			const gate = pass('passport');
			const parent = okGroup(dispatcher.group('/shard', [gate]));
			const group = ok(parent.versionedGroup('/crash', {served: [v(1, 0)], outcomes: versionOutcomes}));
			expect(group.prefix).toBe('/shard/crash');
			expect(group.gates).toEqual([gate]);
		});

		it('refuses a prefix that passes alone but passes a limit once joined to the parent', () => {
			const parent = okGroup(dispatcher.group('/a'.repeat(RouterDefaults.maxSegments - 1)));
			expect(parent.versionedGroup('/b', {served: [v(1, 0)], outcomes: versionOutcomes}).ok).toBe(true);
			expect(parent.versionedGroup('/b/c', {served: [v(1, 0)], outcomes: versionOutcomes})).toEqual({
				ok: false,
				code: 'group-prefix-too-many-segments'
			});
		});

		it('checks the prefix alone inside a plain group', () => {
			const parent = okGroup(dispatcher.group('/shard'));
			expect(parent.versionedGroup('crash', {served: [v(1, 0)], outcomes: versionOutcomes})).toEqual({
				ok: false,
				code: 'group-prefix-malformed'
			});
			expect(parent.versionedGroup('', {served: [v(1, 0)], outcomes: versionOutcomes})).toEqual({
				ok: false,
				code: 'group-prefix-malformed'
			});
		});
	});

	describe('add', () => {
		it('registers /<prefix>/:version<pattern> and reports that pattern', async () => {
			const group = catalog();
			expect(group.add('GET', '/:titleId/details', v(1, 0), handler('details'))).toEqual({ok: true});

			expect(await body('GET', '/catalog/v1.0/t1/details')).toBe('details');
			expect(seen?.pattern).toBe('/catalog/:version/:titleId/details');
			expect(seen?.params.get('titleId')).toBe('t1');
			expect(seen?.params.get('version')).toBe('v1.0');
		});

		it('registers /<prefix>/:version for the pattern /', async () => {
			catalog().add('GET', '/', v(1, 0), handler('root'));
			expect(await body('GET', '/catalog/v1.0')).toBe('root');
		});

		it.each([['search'], [''], [null]])('refuses the pattern %p that does not start with /', (pattern) => {
			expect(catalog().add('GET', pattern as unknown as string, v(1, 0), handler('h'))).toEqual({
				ok: false,
				code: 'route-pattern-malformed'
			});
		});

		it.each([
			['a major the group does not serve', v(2, 0)],
			['a minor above the served minor', v(1, 3)]
		])('refuses %s as route-version-unserved', (_label, since) => {
			expect(catalog().add('GET', '/search', since, handler('h'))).toEqual({ok: false, code: 'route-version-unserved'});
		});

		it.each([
			['null', null],
			['a negative minor', {major: 1, minor: -1}],
			['a fraction', {major: 1, minor: 0.5}],
			['a missing major', {minor: 0}],
			['a string', 'v1.0']
		])('refuses %s as route-version-invalid', (_label, since) => {
			expect(catalog().add('GET', '/search', since as unknown as RouterVersion, handler('h'))).toEqual({
				ok: false,
				code: 'route-version-invalid'
			});
		});

		it('refuses the same method, pattern and version twice', () => {
			const group = catalog();
			group.add('GET', '/search', v(1, 1), handler('first'));
			expect(group.add('GET', '/search', v(1, 1), handler('second'))).toEqual({
				ok: false,
				code: 'route-version-duplicate'
			});
		});

		it('keeps one router entry per route, whatever the number of versions', () => {
			const group = catalog([v(1, 5)]);
			for (let minor = 0; minor <= 5; minor++) {
				expect(group.add('GET', '/search', v(1, minor), handler(`v1.${minor}`))).toEqual({ok: true});
			}

			for (let i = 1; i < RouterDefaults.maxRoutes; i++) {
				expect(dispatcher.add('GET', `/r${i}`, handler('h'))).toEqual({ok: true});
			}

			expect(dispatcher.add('GET', '/one-more', handler('h'))).toEqual({ok: false, code: 'route-limit-reached'});
			expect(group.add('GET', '/search', v(1, 5), handler('dup'))).toEqual({ok: false, code: 'route-version-duplicate'});
		});

		it('keeps the same pattern under two methods apart', async () => {
			const group = catalog();
			group.add('GET', '/item', v(1, 0), handler('get'));
			expect(group.add('POST', '/item', v(1, 0), handler('post'))).toEqual({ok: true});
			expect(await body('POST', '/catalog/v1.0/item')).toBe('post');
			expect(await body('GET', '/catalog/v1.0/item')).toBe('get');
		});

		it('refuses a :version parameter in the pattern or the prefix', () => {
			expect(catalog().add('GET', '/:version/x', v(1, 0), handler('h'))).toEqual({
				ok: false,
				code: 'route-param-duplicate'
			});
			const group = ok(dispatcher.versionedGroup('/space/:version', {served: [v(1, 0)], outcomes: versionOutcomes}));
			expect(group.add('GET', '/x', v(1, 0), handler('h'))).toEqual({ok: false, code: 'route-param-duplicate'});
		});

		it('refuses a versioned route that matches the same paths as a plain route', () => {
			dispatcher.add('GET', '/catalog/:a/:b', handler('plain'));
			expect(catalog().add('GET', '/:titleId', v(1, 0), handler('versioned'))).toEqual({
				ok: false,
				code: 'route-duplicate'
			});
		});

		it('keeps a refused first registration out of the group, so a later add retries the router', () => {
			dispatcher.add('GET', '/catalog/:a/search', handler('plain'));
			const group = catalog();
			expect(group.add('GET', '/search', v(1, 0), handler('first'))).toEqual({ok: false, code: 'route-duplicate'});
			expect(group.add('GET', '/search', v(1, 1), handler('second'))).toEqual({ok: false, code: 'route-duplicate'});
		});

		it('counts the version segment toward the segment limit', () => {
			const group = ok(
				dispatcher.versionedGroup('/a'.repeat(RouterDefaults.maxSegments - 2), {served: [v(1, 0)], outcomes: versionOutcomes})
			);
			expect(group.add('GET', '/b', v(1, 0), handler('h'))).toEqual({ok: true});
			expect(group.add('GET', '/b/c', v(1, 0), handler('h'))).toEqual({
				ok: false,
				code: 'route-pattern-too-many-segments'
			});
		});
	});

	describe('fetch', () => {
		describe('resolution', () => {
			let group: RouterVersionedGroup<TestEnv>;

			beforeEach(() => {
				group = catalog([v(1, 3), v(2, 1)]);
				group.add('GET', '/search', v(1, 0), handler('search-1.0'));
				group.add('GET', '/search', v(1, 2), handler('search-1.2'));
				group.add('GET', '/search', v(2, 0), handler('search-2.0'));
				group.add('GET', '/trending', v(1, 2), handler('trending-1.2'));
			});

			it.each([
				['/catalog/v1.0/search', 'search-1.0'],
				['/catalog/v1.1/search', 'search-1.0'],
				['/catalog/v1.2/search', 'search-1.2'],
				['/catalog/v1.3/search', 'search-1.2'],
				['/catalog/v2.0/search', 'search-2.0'],
				['/catalog/v2.1/search', 'search-2.0'],
				['/catalog/v1.2/trending', 'trending-1.2'],
				['/catalog/v1.3/trending', 'trending-1.2']
			])('runs the highest handler at or below the request version for %s', async (path, expected) => {
				expect(await body('GET', path)).toBe(expected);
			});

			it('finds the same handlers whatever the registration order of versions', async () => {
				dispatcher = new RouterDispatcher<TestEnv>({outcomes});
				const shuffled = catalog([v(1, 3)]);
				shuffled.add('GET', '/x', v(1, 2), handler('x-1.2'));
				shuffled.add('GET', '/x', v(1, 0), handler('x-1.0'));
				shuffled.add('GET', '/x', v(1, 3), handler('x-1.3'));
				shuffled.add('GET', '/x', v(1, 1), handler('x-1.1'));

				for (const minor of [0, 1, 2, 3]) {
					expect(await body('GET', `/catalog/v1.${minor}/x`)).toBe(`x-1.${minor}`);
				}
			});

			it.each([['/catalog/v1.0/trending'], ['/catalog/v1.1/trending'], ['/catalog/v2.0/trending']])(
				'sends a route missing at the request version to notFound: %s',
				async (path) => {
					expect(await body('GET', path)).toBe('not-found');
					expect(outcomes.notFound).toHaveBeenCalledTimes(1);
				}
			);

			it('never serves a handler of another major', async () => {
				dispatcher = new RouterDispatcher<TestEnv>({outcomes});
				const only1 = catalog([v(1, 0), v(2, 0)]);
				only1.add('GET', '/old', v(1, 0), handler('old'));
				expect(await body('GET', '/catalog/v2.0/old')).toBe('not-found');
			});

			it('puts the request version in the context, and the registered pattern', async () => {
				await body('GET', '/catalog/v1.3/search');
				expect(seen?.version).toEqual({major: 1, minor: 3});
				expect(seen?.pattern).toBe('/catalog/:version/search');
			});

			it('leaves the version null for a plain route', async () => {
				dispatcher.add('GET', '/plain', handler('plain'));
				await body('GET', '/plain');
				expect(seen?.version).toBeNull();
			});

			it('serves an unversioned group beside a versioned one', async () => {
				okGroup(dispatcher.group('/b')).add('POST', '/beacon', handler('beacon'));
				expect(await body('POST', '/b/beacon')).toBe('beacon');
				expect(await body('GET', '/catalog/v1.0/search')).toBe('search-1.0');
			});

			it('reports a wrong method on a versioned path as method-not-allowed', async () => {
				expect(await body('POST', '/catalog/v1.0/search')).toBe('method-not-allowed');
				expect(outcomes.methodNotAllowed.mock.calls[0][2]).toEqual(['GET']);
			});
		});

		describe('the version check', () => {
			let gate: jest.Mock;
			let parentGate: jest.Mock;

			beforeEach(() => {
				gate = jest.fn(() => undefined);
				parentGate = jest.fn(() => undefined);
				const parent = okGroup(dispatcher.group('', [parentGate]));
				const group = ok(
					parent.versionedGroup('/catalog', {served: [v(1, 2)], outcomes: versionOutcomes, gates: [gate]})
				);
				group.add('GET', '/search', v(1, 0), handler('search'));
				group.add('GET', '/new', v(1, 2), handler('new'));
			});

			it.each([['V1.0'], ['v1'], ['v01.0'], ['v1.00'], ['v1.0.0'], ['1.0'], ['v1000.0'], ['latest']])(
				'sends the malformed version %p to malformed with the segment as sent',
				async (segment) => {
					const req = request('GET', `/catalog/${segment}/search`);
					expect(await (await dispatcher.fetch(req, env)).text()).toBe('version-malformed');
					expect(versionOutcomes.malformed).toHaveBeenCalledWith(req, env, segment);
				}
			);

			it('sends a major the group does not serve to majorUnsupported', async () => {
				const req = request('GET', '/catalog/v2.0/search');
				expect(await (await dispatcher.fetch(req, env)).text()).toBe('major-unsupported');
				expect(versionOutcomes.majorUnsupported).toHaveBeenCalledWith(req, env, {major: 2, minor: 0});
			});

			it('sends an older major the group no longer serves to majorUnsupported', async () => {
				expect(await body('GET', '/catalog/v0.9/search')).toBe('major-unsupported');
			});

			it('sends a minor above the group minor to minorUnsupported', async () => {
				const req = request('GET', '/catalog/v1.3/search');
				expect(await (await dispatcher.fetch(req, env)).text()).toBe('minor-unsupported');
				expect(versionOutcomes.minorUnsupported).toHaveBeenCalledWith(req, env, {major: 1, minor: 3});
			});

			it.each([['/catalog/v1.0x/search'], ['/catalog/v2.0/search'], ['/catalog/v1.3/search'], ['/catalog/v1.0/new']])(
				'runs no gate, parents included, when the version is refused or has no handler: %s',
				async (path) => {
					await body('GET', path);
					expect(parentGate).not.toHaveBeenCalled();
					expect(gate).not.toHaveBeenCalled();
				}
			);

			it('runs the parent gates, then the group gates, then the handler for a good version', async () => {
				const order: string[] = [];
				parentGate.mockImplementation(() => {
					order.push('parent');
					return undefined;
				});
				gate.mockImplementation((_req: Request, _env: TestEnv, route: RouterContext) => {
					order.push(`group ${route.version?.major}.${route.version?.minor}`);
					return undefined;
				});

				expect(await body('GET', '/catalog/v1.1/search')).toBe('search');
				expect(order).toEqual(['parent', 'group 1.1']);
			});

			it('reports outcome-threw with no context when a version outcome throws', async () => {
				const thrown = new Error('outcome');
				versionOutcomes.minorUnsupported.mockImplementation(() => {
					throw thrown;
				});
				expect(await body('GET', '/catalog/v1.3/search')).toBe('error');
				expect(outcomes.error.mock.calls[0][2]).toEqual({code: 'outcome-threw', cause: thrown, context: null});
			});

			it('reports outcome-bad-return when a version outcome returns no Response', async () => {
				versionOutcomes.malformed.mockImplementation(() => 'nope');
				await body('GET', '/catalog/vx/search');
				expect(outcomes.error.mock.calls[0][2]).toEqual({code: 'outcome-bad-return', cause: 'nope', context: null});
			});
		});
	});

	describe('latest', () => {
		function group(served: RouterVersion[], latest?: unknown): RouterVersionedGroup<TestEnv> {
			const result = dispatcher.versionedGroup('/catalog', {
				served,
				outcomes: versionOutcomes,
				latest: latest as RouterVersion
			});
			if (!result.ok) {
				throw new Error(`expected a group, got ${result.code}`);
			}

			return result.group;
		}

		function code(served: RouterVersion[], latest: unknown): string {
			const result = dispatcher.versionedGroup('/catalog', {
				served,
				outcomes: versionOutcomes,
				latest: latest as RouterVersion
			});
			return result.ok ? 'ok' : result.code;
		}

		it('keeps a frozen copy of the latest version', () => {
			const latest = v(1, 1);
			const created = group([v(1, 2)], latest);
			latest.minor = 2;

			expect(created.latest).toEqual(v(1, 1));
			expect(Object.isFrozen(created.latest)).toBe(true);
		});

		it('has no latest when none is given', () => {
			expect(group([v(1, 2)]).latest).toBeNull();
		});

		it.each([
			['a minor above the served minor', v(1, 3)],
			['a major that is not served', v(2, 0)],
			['null', null],
			['a string', 'v1.0'],
			['a fraction', v(1, 0.5)],
			['a negative number', v(1, -1)],
			['a missing minor', {major: 1}]
		])('refuses %s as group-latest-invalid', (_label, latest) => {
			expect(code([v(1, 2)], latest)).toBe('group-latest-invalid');
		});

		it('accepts the highest served version and the lowest', () => {
			expect(code([v(1, 2)], v(1, 2))).toBe('ok');
			dispatcher = new RouterDispatcher<TestEnv>({outcomes});
			expect(code([v(1, 2)], v(1, 0))).toBe('ok');
		});

		it('answers latest exactly as its version, below the highest served', async () => {
			const created = group([v(1, 2)], v(1, 1));
			created.add('GET', '/search', v(1, 0), handler('search-1.0'));
			created.add('GET', '/search', v(1, 1), handler('search-1.1'));
			created.add('GET', '/search', v(1, 2), handler('search-1.2'));

			expect(await (await dispatcher.fetch(request('GET', '/catalog/latest/search'), env)).text()).toBe('search-1.1');
			expect(seen?.version).toEqual(v(1, 1));
			expect(seen?.params.get('version')).toBe('latest');
			expect(seen?.pattern).toBe('/catalog/:version/search');
			expect(await (await dispatcher.fetch(request('GET', '/catalog/v1.2/search'), env)).text()).toBe('search-1.2');
		});

		it('runs the highest handler at or below latest', async () => {
			const created = group([v(1, 2)], v(1, 1));
			created.add('GET', '/search', v(1, 0), handler('search-1.0'));

			expect(await (await dispatcher.fetch(request('GET', '/catalog/latest/search'), env)).text()).toBe('search-1.0');
		});

		it('does not find at latest a route added above it', async () => {
			const created = group([v(1, 2)], v(1, 1));
			created.add('GET', '/new', v(1, 2), handler('new'));

			await dispatcher.fetch(request('GET', '/catalog/latest/new'), env);

			expect(outcomes.notFound).toHaveBeenCalledTimes(1);
			expect(calls).toEqual([]);
		});

		it('never serves another major at latest', async () => {
			const created = group([v(1, 2), v(2, 0)], v(1, 2));
			created.add('GET', '/search', v(2, 0), handler('search-2.0'));

			await dispatcher.fetch(request('GET', '/catalog/latest/search'), env);

			expect(outcomes.notFound).toHaveBeenCalledTimes(1);
		});

		it('reads latest as malformed in a group that has none', async () => {
			const created = group([v(1, 2)]);
			created.add('GET', '/search', v(1, 0), handler('search'));

			await dispatcher.fetch(request('GET', '/catalog/latest/search'), env);

			expect(versionOutcomes.malformed).toHaveBeenCalledWith(expect.anything(), env, 'latest');
			expect(calls).toEqual([]);
		});

		it.each([['Latest'], ['LATEST'], ['latest1'], ['vlatest'], ['newest']])(
			'reads %s as malformed in a group that has a latest',
			async (segment) => {
				const created = group([v(1, 2)], v(1, 1));
				created.add('GET', '/search', v(1, 0), handler('search'));

				await dispatcher.fetch(request('GET', `/catalog/${segment}/search`), env);

				expect(versionOutcomes.malformed).toHaveBeenCalledWith(expect.anything(), env, segment);
				expect(calls).toEqual([]);
			}
		);

		it('resolves latest before any gate runs', async () => {
			const result = dispatcher.versionedGroup('/gated', {
				served: [v(1, 0)],
				latest: v(1, 0),
				outcomes: versionOutcomes,
				gates: [pass('gate')]
			});
			if (!result.ok) {
				throw new Error(result.code);
			}
			result.group.add('GET', '/x', v(1, 0), handler('x'));

			await dispatcher.fetch(request('GET', '/gated/latest/x'), env);

			expect(calls).toEqual(['gate', 'x']);
		});
	});
});
