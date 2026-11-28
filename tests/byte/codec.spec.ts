import {ByteCodec} from '../../src/byte/codec';
import {cyrb53} from '../../src/cyrb53';

describe('ByteCodec', () => {
	describe('fixed strings', () => {
		it('should round-trip a string and zero-pad the rest of the field', () => {
			const view = new DataView(new ArrayBuffer(20));
			new Uint8Array(view.buffer).fill(0xff);
			const len = ByteCodec.writeFixedString(view, 2, 'héllo', 16);
			expect(len).toBe(6);
			expect(ByteCodec.readFixedString(view, 2, len)).toBe('héllo');
			expect(Array.from(new Uint8Array(view.buffer, 2 + len, 16 - len)).every((b) => b === 0)).toBe(true);
			expect(new Uint8Array(view.buffer)[18]).toBe(0xff);
		});

		it('should honour the view byte offset', () => {
			const buffer = new ArrayBuffer(32);
			const view = new DataView(buffer, 8, 16);
			const len = ByteCodec.writeFixedString(view, 0, 'abc', 8);
			expect(new Uint8Array(buffer)[8]).toBe(0x61);
			expect(ByteCodec.readFixedString(view, 0, len)).toBe('abc');
		});

		it('should accept a string that exactly fills the field', () => {
			const view = new DataView(new ArrayBuffer(4));
			expect(ByteCodec.writeFixedString(view, 0, 'abcd', 4)).toBe(4);
		});

		it('should throw instead of reading past the end of the view', () => {
			const buffer = new Uint8Array([0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48]);
			const view = new DataView(buffer.buffer, 0, 4);
			expect(ByteCodec.readFixedString(view, 0, 4)).toBe('ABCD');
			expect(() => ByteCodec.readFixedString(view, 0, 8)).toThrow(RangeError);
			expect(() => ByteCodec.readFixedString(view, -1, 2)).toThrow(RangeError);
		});

		it('should throw instead of writing past the end of the view', () => {
			const buffer = new Uint8Array(8);
			const view = new DataView(buffer.buffer, 0, 4);
			expect(() => ByteCodec.writeFixedString(view, 2, 'ab', 4)).toThrow(RangeError);
			expect(Array.from(buffer)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
		});

		it('should throw when the string is wider than the field', () => {
			const view = new DataView(new ArrayBuffer(8));
			expect(() => ByteCodec.writeFixedString(view, 0, 'abcde', 4)).toThrow(RangeError);
		});
	});

	describe('uint53', () => {
		const VALUES = [0, 1, 0xffffffff, 0x100000000, 2 ** 40 + 7, Number.MAX_SAFE_INTEGER, cyrb53('hello')];

		it('should round-trip values across the full 53-bit range', () => {
			const view = new DataView(new ArrayBuffer(16));
			for (const value of VALUES) {
				ByteCodec.writeUint53(view, 4, value);
				expect(ByteCodec.readUint53(view, 4)).toBe(value);
			}
		});

		it('should write the same bytes as a little-endian BigUint64', () => {
			for (const value of VALUES) {
				const ours = new DataView(new ArrayBuffer(8));
				const reference = new DataView(new ArrayBuffer(8));
				ByteCodec.writeUint53(ours, 0, value);
				reference.setBigUint64(0, BigInt(value), true);
				expect(Array.from(new Uint8Array(ours.buffer))).toEqual(Array.from(new Uint8Array(reference.buffer)));
			}
		});

		it('should reject negative, fractional and unsafe values', () => {
			const view = new DataView(new ArrayBuffer(8));
			for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Infinity]) {
				expect(() => ByteCodec.writeUint53(view, 0, value)).toThrow(RangeError);
			}
		});
	});

	describe('concat', () => {
		it('should join parts in order', () => {
			const out = ByteCodec.concat([new Uint8Array([1, 2]), new Uint8Array(0), new Uint8Array([3])]);
			expect(Array.from(out)).toEqual([1, 2, 3]);
		});

		it('should return an empty array for no parts', () => {
			expect(ByteCodec.concat([]).length).toBe(0);
		});
	});
});
