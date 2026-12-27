/**
 * These tests verify the behavior defined in `_specs/router-matching-main.md`,
 * the authoritative reference. A test contradicting the spec is a wrong
 * test; update the spec in the same change if the function of the router
 * deliberately changes.
 */
import {Router} from '../src/router';
import {RouterDefaults} from '../src/router/defaults';
import type {RouterMethod} from '../src/router/method';

describe('Router', () => {
	let router: Router<string>;

	beforeEach(() => {
		router = new Router<string>();
	});

	describe('add', () => {
		it('registers a literal route', () => {
			expect(router.add('POST', '/sign-in', 'sign-in')).toEqual({ok: true});
		});

		it('registers the root path', () => {
			expect(router.add('GET', '/', 'root')).toEqual({ok: true});
			expect(router.match('GET', '/')).toMatchObject({kind: 'found', handler: 'root'});
		});

		it('rejects an unsupported method', () => {
			expect(router.add('TRACE' as RouterMethod, '/a', 'a')).toEqual({ok: false, code: 'route-method-unsupported'});
		});

		it.each([
			['no leading separator', 'sign-in'],
			['empty pattern', ''],
			['trailing separator', '/sign-in/'],
			['empty segment', '/a//b']
		])('rejects a malformed pattern: %s', (_label, pattern) => {
			expect(router.add('GET', pattern, 'a')).toEqual({ok: false, code: 'route-pattern-malformed'});
		});

		it('rejects a pattern past the length limit', () => {
			const pattern = '/' + 'a/'.repeat(RouterDefaults.maxPathLength) + 'a';
			expect(router.add('GET', pattern, 'a')).toEqual({ok: false, code: 'route-pattern-too-long'});
		});

		it('rejects a pattern with too many segments', () => {
			const pattern = '/a'.repeat(RouterDefaults.maxSegments + 1);
			expect(router.add('GET', pattern, 'a')).toEqual({ok: false, code: 'route-pattern-too-many-segments'});
		});

		it.each([['/a b'], ['/a%20b'], ['/:'], ['/:1name'], ['/:na-me'], ['/a:b'], ['/' + 'a'.repeat(RouterDefaults.maxSegmentLength + 1)]])(
			'rejects a bad segment: %s',
			(pattern) => {
				expect(router.add('GET', pattern, 'a')).toEqual({ok: false, code: 'route-pattern-bad-segment'});
			}
		);

		it('rejects a repeated parameter name', () => {
			expect(router.add('GET', '/:id/x/:id', 'a')).toEqual({ok: false, code: 'route-param-duplicate'});
		});

		it('rejects a duplicate literal route', () => {
			router.add('GET', '/a', 'first');
			expect(router.add('GET', '/a', 'second')).toEqual({ok: false, code: 'route-duplicate'});
		});

		it('rejects a parameter route that differs only by parameter name', () => {
			router.add('GET', '/item/:itemId', 'first');
			expect(router.add('GET', '/item/:name', 'second')).toEqual({ok: false, code: 'route-duplicate'});
		});

		it('accepts the same path on another method', () => {
			router.add('GET', '/a', 'get');
			expect(router.add('POST', '/a', 'post')).toEqual({ok: true});
		});

		it('rejects routes past the route limit', () => {
			for (let i = 0; i < RouterDefaults.maxRoutes; i++) {
				expect(router.add('GET', `/r${i}`, 'a')).toEqual({ok: true});
			}

			expect(router.add('GET', '/one-more', 'a')).toEqual({ok: false, code: 'route-limit-reached'});
		});
	});

	describe('match', () => {
		beforeEach(() => {
			router.add('POST', '/sign-in', 'sign-in');
			router.add('GET', '/item/:itemId/detail', 'item-detail');
			router.add('GET', '/item/first/detail', 'first-detail');
			router.add('DELETE', '/session/:sessionId', 'session-delete');
		});

		it('finds a literal route with no params', () => {
			const result = router.match('POST', '/sign-in');
			expect(result).toMatchObject({kind: 'found', handler: 'sign-in'});
			expect(result.kind === 'found' && result.params.size).toBe(0);
		});

		it('finds a parameter route and returns its params', () => {
			const result = router.match('GET', '/item/second/detail');
			expect(result).toMatchObject({kind: 'found', handler: 'item-detail'});
			expect(result.kind === 'found' && result.params.get('itemId')).toBe('second');
		});

		it('prefers a literal route over a parameter route', () => {
			expect(router.match('GET', '/item/first/detail')).toMatchObject({handler: 'first-detail'});
		});

		describe('pattern', () => {
			it('reports the registered pattern for a literal route', () => {
				expect(router.match('POST', '/sign-in')).toMatchObject({kind: 'found', pattern: '/sign-in'});
			});

			it('reports the registered pattern for a parameter route', () => {
				expect(router.match('GET', '/item/second/detail')).toMatchObject({
					kind: 'found',
					pattern: '/item/:itemId/detail'
				});
				expect(router.match('DELETE', '/session/abc')).toMatchObject({
					kind: 'found',
					pattern: '/session/:sessionId'
				});
			});

			it('reports the literal pattern when a literal wins over a parameter route', () => {
				expect(router.match('GET', '/item/first/detail')).toMatchObject({
					kind: 'found',
					handler: 'first-detail',
					pattern: '/item/first/detail'
				});
			});

			it('reports the root pattern', () => {
				router.add('GET', '/', 'root');
				expect(router.match('GET', '/')).toMatchObject({kind: 'found', pattern: '/'});
			});
		});

		it('reports not found for an unknown path', () => {
			expect(router.match('GET', '/nope')).toEqual({kind: 'not-found'});
			expect(router.match('GET', '/sign-in/extra/segments')).toEqual({kind: 'not-found'});
		});

		it('reports the allowed methods when only the method differs', () => {
			expect(router.match('GET', '/sign-in')).toEqual({kind: 'method-not-allowed', allowed: ['POST']});
			expect(router.match('POST', '/session/abc')).toEqual({kind: 'method-not-allowed', allowed: ['DELETE']});
		});

		it('reports an unsupported method', () => {
			expect(router.match('TRACE', '/sign-in')).toEqual({kind: 'method-unsupported'});
			expect(router.match('post', '/sign-in')).toEqual({kind: 'method-unsupported'});
		});

		it('is case sensitive on the path', () => {
			expect(router.match('POST', '/Sign-In')).toEqual({kind: 'not-found'});
		});

		it.each([
			['', 'path-malformed'],
			['sign-in', 'path-malformed'],
			['/sign-in/', 'path-malformed'],
			['//sign-in', 'path-malformed'],
			['/' + 'a'.repeat(RouterDefaults.maxPathLength), 'path-too-long'],
			['/a'.repeat(RouterDefaults.maxSegments + 1), 'path-too-many-segments'],
			['/' + 'a'.repeat(RouterDefaults.maxSegmentLength + 1), 'path-bad-segment'],
			['/sign%2Din', 'path-bad-segment'],
			['/sign in', 'path-bad-segment'],
			['/item/:itemId/detail', 'path-bad-segment'],
			['/item/../detail?x=1', 'path-bad-segment']
		])('rejects the invalid path %p as %s', (pathname, code) => {
			expect(router.match('GET', pathname)).toEqual({kind: 'path-invalid', code});
		});

		it('never treats a parameter name in a request path as a parameter', () => {
			expect(router.match('DELETE', '/session/:sessionId')).toEqual({kind: 'path-invalid', code: 'path-bad-segment'});
		});

		it('captures a value holding : as written', () => {
			const result = router.match('GET', '/item/tmdb:movie:550/detail');
			expect(result).toMatchObject({kind: 'found', handler: 'item-detail', pattern: '/item/:itemId/detail'});
			expect(result.kind === 'found' && result.params.get('itemId')).toBe('tmdb:movie:550');
		});

		it('never matches a literal route with a value holding :', () => {
			expect(router.match('POST', '/sign-in:x')).toEqual({kind: 'not-found'});
		});
	});
});
