import {ByteReader} from '../../src/byte/reader';
import {ByteWriter} from '../../src/byte/writer';

describe('ByteReader', () => {
	it('should fail, not throw, on a read past the end, and stay failed', () => {
		const reader = new ByteReader(new Uint8Array([1, 2, 3]));
		expect(reader.readU32()).toBe(0);
		expect(reader.ok).toBe(false);
		expect(reader.readU8()).toBe(0);
		expect(reader.offset).toBe(0);
	});

	it('should return empty values once failed', () => {
		const reader = new ByteReader(new Uint8Array(0));
		expect(reader.readBool()).toBe(false);
		expect(reader.readU16()).toBe(0);
		expect(reader.readI32()).toBe(0);
		expect(reader.readF64()).toBe(0);
		expect(reader.readUint53()).toBe(0);
		expect(reader.readBytes(1).length).toBe(0);
		expect(reader.readString()).toBe('');
		expect(reader.ok).toBe(false);
	});

	it('should fail on a string whose length runs past the end', () => {
		const bytes = new ByteWriter().writeU16(10).writeU8(0x61).toArray();
		const reader = new ByteReader(bytes);
		expect(reader.readString()).toBe('');
		expect(reader.ok).toBe(false);
	});

	it('should fail on a negative byte count', () => {
		const reader = new ByteReader(new Uint8Array(4));
		reader.readBytes(-1);
		expect(reader.ok).toBe(false);
	});

	it('should read a view into the input without copying', () => {
		const input = new Uint8Array([1, 2, 3, 4]);
		const view = new ByteReader(input).skip(1).readBytes(2);
		input[1] = 9;
		expect(view[0]).toBe(9);
	});

	it('should honour a subarray input offset', () => {
		const buffer = new Uint8Array([0xff, 0xff, 4, 3, 2, 1]);
		expect(new ByteReader(buffer.subarray(2)).readU32()).toBe(0x01020304);
	});

	it('should be reusable through reset', () => {
		const reader = new ByteReader();
		expect(reader.length).toBe(0);
		reader.reset(new Uint8Array([7]));
		expect(reader.readU8()).toBe(7);
		reader.reset(new Uint8Array([8, 0]));
		expect(reader.readU16()).toBe(8);
		expect(reader.ok).toBe(true);
	});
});
