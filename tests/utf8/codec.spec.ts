import {Utf8Codec} from '../../src/utf8/codec';

const SAMPLES = ['', 'hello', 'aé€😀', 'héllo wörld', '日本語テキスト', '😀😀😀'];

describe('Utf8Codec', () => {
	describe('encode / decode', () => {
		it('should round-trip every sample', () => {
			for (const sample of SAMPLES) {
				expect(Utf8Codec.decode(Utf8Codec.encode(sample))).toBe(sample);
			}
		});

		it('should match TextEncoder byte for byte', () => {
			for (const sample of SAMPLES) {
				expect(Array.from(Utf8Codec.encode(sample))).toEqual(Array.from(new TextEncoder().encode(sample)));
			}
		});

		it('should decode a subarray view in place', () => {
			const bytes = new TextEncoder().encode('xxhelloxx');
			expect(Utf8Codec.decode(bytes.subarray(2, 7))).toBe('hello');
		});
	});

	describe('fallbacks', () => {
		it('should encode every sample like TextEncoder', () => {
			for (const sample of SAMPLES) {
				expect(Array.from(Utf8Codec.encodeFallback(sample))).toEqual(
					Array.from(new TextEncoder().encode(sample))
				);
			}
		});

		it('should decode every sample like TextDecoder', () => {
			for (const sample of SAMPLES) {
				expect(Utf8Codec.decodeFallback(new TextEncoder().encode(sample))).toBe(sample);
			}
		});

		it('should encode a lone high surrogate as a 3-byte sequence', () => {
			expect(Array.from(Utf8Codec.encodeFallback('\ud800'))).toEqual([0xed, 0xa0, 0x80]);
		});

		it('should stop at the end of a truncated sequence', () => {
			expect(() => Utf8Codec.decodeFallback(new Uint8Array([0xe2, 0x82]))).not.toThrow();
		});
	});
});
