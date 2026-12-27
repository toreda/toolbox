/**
 * These tests verify the version format in the Versioned Groups section of
 * `_specs/router-dispatch-main.md`.
 */
import {RouterDefaults} from '../../../src/router/defaults';
import {routerVersionParse} from '../../../src/router/version/parse';

describe('routerVersionParse', () => {
	it.each([
		['v0.0', 0, 0],
		['v1.0', 1, 0],
		['v1.2', 1, 2],
		['v10.20', 10, 20],
		['v999.999', 999, 999],
		['v0.10', 0, 10]
	])('parses %p', (segment, major, minor) => {
		expect(routerVersionParse(segment)).toEqual({major, minor});
	});

	it('returns a frozen version', () => {
		expect(Object.isFrozen(routerVersionParse('v1.0'))).toBe(true);
	});

	it.each([
		[''],
		['v'],
		['1.0'],
		['V1.0'],
		['v1'],
		['v1.'],
		['v.0'],
		['v.'],
		['v1.0.0'],
		['v1..0'],
		['v01.0'],
		['v1.00'],
		['v00.0'],
		['v+1.0'],
		['v-1.0'],
		['v1.-0'],
		['v1.0a'],
		['va.0'],
		['v1_0'],
		['v1~0'],
		['vv1.0'],
		[' v1.0'],
		['v1.0 '],
		['v1e2.0'],
		['v0x1.0'],
		['v1000.0'],
		['v1.1000'],
		['v' + '9'.repeat(RouterDefaults.maxVersionDigits + 1) + '.0']
	])('refuses the malformed segment %p', (segment) => {
		expect(routerVersionParse(segment)).toBeNull();
	});

	it('accepts the longest valid segment', () => {
		const nines = '9'.repeat(RouterDefaults.maxVersionDigits);
		expect(routerVersionParse(`v${nines}.${nines}`)).toEqual({major: Number(nines), minor: Number(nines)});
	});

	it.each([['v' + '.'.repeat(4096)], ['v1.0' + '.0'.repeat(4096)], ['v1.' + '0'.repeat(4096)]])(
		'refuses an over-long segment',
		(segment) => {
			expect(routerVersionParse(segment)).toBeNull();
		}
	);

	it.each([[null], [undefined], [1], [{}], [['v1.0']]])('refuses the non-string %p', (segment) => {
		expect(routerVersionParse(segment)).toBeNull();
	});
});
