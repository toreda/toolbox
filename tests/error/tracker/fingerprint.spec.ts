import {errorTrackerFingerprint} from '../../../src/error/tracker/fingerprint';
import {errorTrackerNormalize} from '../../../src/error/tracker/normalize';

describe('errorTrackerNormalize', () => {
	it.each([
		['an ISO timestamp', 'failed at 2026-01-01T00:20:00Z', 'failed at <ts>'],
		['a timestamp with millis and offset', 'at 2026-01-01 00:20:00.123+02:00 done', 'at <ts> done'],
		['a UUID', 'asset 3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b missing', 'asset <uuid> missing'],
		['a hex id', 'ray 8a1b2c3d4e5f failed', 'ray <hex> failed'],
		['an integer', 'retry 3 of 10', 'retry <n> of <n>'],
		['a decimal', 'took 12.5s', 'took <n>s'],
		['a unix path', 'at /srv/app/src/dam/tagger.ts', 'at <path>/dam/tagger.ts'],
		['a windows path', 'at C:\\app\\src\\dam\\tagger.ts', 'at <path>/dam/tagger.ts'],
		['runs of whitespace', 'a  b\n\tc ', 'a b c']
	])('replaces %s', (_name, input, expected) => {
		expect(errorTrackerNormalize(input)).toBe(expected);
	});

	it('leaves an ordinary word that happens to be hex letters alone', () => {
		expect(errorTrackerNormalize('the facade defaced')).toBe('the facade defaced');
	});

	it('leaves a short path alone', () => {
		expect(errorTrackerNormalize('GET /item/detail failed')).toBe('GET /item/detail failed');
	});

	it('clips a long message', () => {
		expect(errorTrackerNormalize('word '.repeat(1000)).length).toBeLessThanOrEqual(512);
	});

	it.each([undefined, null, 5, {}])('returns an empty string for %p', (value) => {
		expect(errorTrackerNormalize(value as unknown as string)).toBe('');
	});
});

describe('errorTrackerFingerprint', () => {
	const base = {component: 'dam', errorClass: 'TaggerTimeout', message: 'AI tagging failed'};

	it('is 28 hex characters', () => {
		expect(errorTrackerFingerprint(base)).toMatch(/^[0-9a-f]{28}$/);
	});

	it('is the same for the same input', () => {
		expect(errorTrackerFingerprint(base)).toBe(errorTrackerFingerprint({...base}));
	});

	it('is the same for messages that differ only in volatile parts', () => {
		const a = errorTrackerFingerprint({...base, message: 'asset 12 failed at 2026-01-01T00:20:00Z'});
		const b = errorTrackerFingerprint({...base, message: 'asset 977 failed at 2026-02-03T10:00:00Z'});

		expect(a).toBe(b);
	});

	it.each([
		['component', {component: 'cms'}],
		['errorClass', {errorClass: 'Other'}],
		['message', {message: 'Upload failed'}]
	])('changes with the %s', (_name, overrides) => {
		expect(errorTrackerFingerprint({...base, ...overrides})).not.toBe(errorTrackerFingerprint(base));
	});

	it('does not confuse where one part ends and the next begins', () => {
		const a = errorTrackerFingerprint({component: 'ab', errorClass: 'c', message: 'm'});
		const b = errorTrackerFingerprint({component: 'a', errorClass: 'bc', message: 'm'});

		expect(a).not.toBe(b);
	});

	describe('override', () => {
		it('replaces component, class and message', () => {
			const a = errorTrackerFingerprint({...base, fingerprint: 'adapter-a'});
			const b = errorTrackerFingerprint({component: 'cms', errorClass: 'X', message: 'y', fingerprint: 'adapter-a'});

			expect(a).toBe(b);
			expect(a).not.toBe(errorTrackerFingerprint(base));
		});

		it('differs for different overrides', () => {
			expect(errorTrackerFingerprint({...base, fingerprint: 'a'})).not.toBe(
				errorTrackerFingerprint({...base, fingerprint: 'b'})
			);
		});

		it('ignores the key order of an object override', () => {
			const a = errorTrackerFingerprint({...base, fingerprint: {adapterId: 'a', region: 'eu'}});
			const b = errorTrackerFingerprint({...base, fingerprint: {region: 'eu', adapterId: 'a'}});

			expect(a).toBe(b);
		});

		it('differs for different object override values', () => {
			const a = errorTrackerFingerprint({...base, fingerprint: {adapterId: 'a'}});
			const b = errorTrackerFingerprint({...base, fingerprint: {adapterId: 'b'}});

			expect(a).not.toBe(b);
		});

		it('keeps a text override apart from an object override with the same content', () => {
			const a = errorTrackerFingerprint({...base, fingerprint: 'adapterId=a'});
			const b = errorTrackerFingerprint({...base, fingerprint: {adapterId: 'a'}});

			expect(a).not.toBe(b);
		});

		it('falls back to the default for an empty text override', () => {
			expect(errorTrackerFingerprint({...base, fingerprint: ''})).toBe(errorTrackerFingerprint(base));
		});
	});
});
