import {Base64Codec} from '../../src/base64/codec';

function bytesOf(...values: number[]): Uint8Array {
	return new Uint8Array(values);
}

describe('Base64Codec', () => {
	describe('encode', () => {
		it('should encode an empty buffer as an empty string', () => {
			expect(Base64Codec.encode(new Uint8Array(0))).toBe('');
		});

		it('should pad one and two trailing bytes', () => {
			expect(Base64Codec.encode(bytesOf(0x66))).toBe('Zg==');
			expect(Base64Codec.encode(bytesOf(0x66, 0x6f))).toBe('Zm8=');
			expect(Base64Codec.encode(bytesOf(0x66, 0x6f, 0x6f))).toBe('Zm9v');
		});

		it('should match Node Buffer for every byte value', () => {
			const all = new Uint8Array(256);
			for (let i = 0; i < 256; i++) {
				all[i] = i;
			}
			expect(Base64Codec.encode(all)).toBe(Buffer.from(all).toString('base64'));
		});
	});

	describe('decode', () => {
		it('should round-trip every length up to 64', () => {
			for (let len = 0; len <= 64; len++) {
				const bytes = new Uint8Array(len);
				for (let i = 0; i < len; i++) {
					bytes[i] = (i * 37 + 11) & 0xff;
				}
				expect(Array.from(Base64Codec.decode(Base64Codec.encode(bytes)))).toEqual(Array.from(bytes));
			}
		});

		it('should skip whitespace and characters outside the alphabet', () => {
			expect(Array.from(Base64Codec.decode('Zm9v\nYmFy é'))).toEqual(Array.from(Buffer.from('foobar')));
		});

		it('should round-trip a long buffer', () => {
			const bytes = new Uint8Array(10000);
			for (let i = 0; i < bytes.length; i++) {
				bytes[i] = (i * 131) & 0xff;
			}
			expect(Array.from(Base64Codec.decode(Base64Codec.encode(bytes)))).toEqual(Array.from(bytes));
		});
	});
});
