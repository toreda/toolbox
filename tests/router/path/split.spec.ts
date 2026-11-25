/**
 * These tests verify the path rules in `_specs/router-matching-main.md`.
 */
import {RouterDefaults} from '../../../src/router/defaults';
import {routerPathSplit} from '../../../src/router/path/split';

describe('routerPathSplit', () => {
	it('should return no segments for the root path', () => {
		expect(routerPathSplit('/', false)).toEqual({ok: true, segments: []});
	});

	it('should split a path into its segments', () => {
		expect(routerPathSplit('/a/b-c/d_e.f~g', false)).toEqual({ok: true, segments: ['a', 'b-c', 'd_e.f~g']});
	});

	it('should accept a path exactly at each limit', () => {
		expect(routerPathSplit('/a'.repeat(RouterDefaults.maxSegments), false).ok).toBe(true);
		expect(routerPathSplit('/' + 'a'.repeat(RouterDefaults.maxSegmentLength), false).ok).toBe(true);
	});

	it('should reject non-string input as malformed', () => {
		for (const input of [null, undefined, 5, {}, ['/a']]) {
			expect(routerPathSplit(input, false)).toEqual({ok: false, code: 'path-malformed'});
		}
	});

	it('should accept a parameter segment only when params are allowed', () => {
		expect(routerPathSplit('/a/:id', true)).toEqual({ok: true, segments: ['a', ':id']});
		expect(routerPathSplit('/a/:id', false)).toEqual({ok: false, code: 'path-bad-segment'});
	});

	it('should check the length limit before splitting', () => {
		const path = '/' + 'a/'.repeat(RouterDefaults.maxPathLength);
		expect(routerPathSplit(path, false)).toEqual({ok: false, code: 'path-too-long'});
	});
});
