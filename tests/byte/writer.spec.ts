import {ByteReader} from '../../src/byte/reader';
import {ByteWriter} from '../../src/byte/writer';
import {Defaults} from '../../src/defaults';

/** The `toBytes` / `fromBytes` shape every binary-capable class follows. */
class Sample {
	constructor(
		public readonly id: number,
		public readonly name: string,
		public readonly hp: number
	) {}

	/** No argument: a new exact-size array. With a writer: appended at its cursor. */
	public toBytes(): Uint8Array;
	public toBytes(writer: ByteWriter): ByteWriter;
	public toBytes(writer?: ByteWriter): Uint8Array | ByteWriter {
		const out = writer ?? new ByteWriter();
		out.writeUint53(this.id).writeString(this.name).writeU16(this.hp);
		return writer ? out : out.toArray();
	}

	public static fromBytes(source: Uint8Array | ByteReader): Sample | null {
		const reader = source instanceof ByteReader ? source : new ByteReader(source);
		const value = new Sample(reader.readUint53(), reader.readString(), reader.readU16());
		return reader.ok ? value : null;
	}
}

describe('ByteWriter', () => {
	it('should round-trip every value kind through ByteReader', () => {
		const writer = new ByteWriter(4);
		writer
			.writeU8(250)
			.writeBool(true)
			.writeU16(65000)
			.writeU32(4000000000)
			.writeI32(-123456)
			.writeF64(Math.PI)
			.writeUint53(Number.MAX_SAFE_INTEGER)
			.writeBytes(new Uint8Array([9, 8, 7]))
			.writeString('héllo 😀');
		expect(writer.ok).toBe(true);

		const reader = new ByteReader(writer.bytes());
		expect(reader.readU8()).toBe(250);
		expect(reader.readBool()).toBe(true);
		expect(reader.readU16()).toBe(65000);
		expect(reader.readU32()).toBe(4000000000);
		expect(reader.readI32()).toBe(-123456);
		expect(reader.readF64()).toBe(Math.PI);
		expect(reader.readUint53()).toBe(Number.MAX_SAFE_INTEGER);
		expect(Array.from(reader.readBytes(3))).toEqual([9, 8, 7]);
		expect(reader.readString()).toBe('héllo 😀');
		expect(reader.remaining).toBe(0);
		expect(reader.ok).toBe(true);
	});

	it('should write little-endian', () => {
		expect(Array.from(new ByteWriter().writeU32(0x01020304).bytes())).toEqual([4, 3, 2, 1]);
	});

	it('should double its buffer as it grows and keep it after reset', () => {
		const writer = new ByteWriter(4);
		writer.writeBytes(new Uint8Array(9));
		expect(writer.capacity).toBe(16);
		writer.reset();
		expect(writer.length).toBe(0);
		expect(writer.capacity).toBe(16);
	});

	it('should fail, not throw, past its max capacity, and stay failed until reset', () => {
		const writer = new ByteWriter(4, 8);
		writer.writeBytes(new Uint8Array(9)).writeU8(1);
		expect(writer.ok).toBe(false);
		expect(writer.length).toBe(0);
		writer.reset().writeU8(1);
		expect(writer.ok).toBe(true);
		expect(writer.length).toBe(1);
	});

	it('should fail on an out-of-range uint53', () => {
		expect(new ByteWriter().writeUint53(-1).ok).toBe(false);
	});

	it('should skip every write kind once failed', () => {
		const writer = new ByteWriter(4, 4);
		writer.writeBytes(new Uint8Array(5));
		writer.writeU16(1).writeI32(1).writeF64(1).writeUint53(1).writeString('a');
		expect(writer.ok).toBe(false);
		expect(writer.length).toBe(0);
	});

	it('should encode through the fallback on a host without TextEncoder', () => {
		const original = globalThis.TextEncoder;
		(globalThis as {TextEncoder?: unknown}).TextEncoder = undefined;
		try {
			jest.isolateModules(() => {
				const Writer: typeof ByteWriter = require('../../src/byte/writer').ByteWriter;
				const bytes = new Writer().writeString('ok').bytes();
				expect(Array.from(bytes)).toEqual([2, 0, 0x6f, 0x6b]);
			});
		} finally {
			globalThis.TextEncoder = original;
		}
	});

	it('should accept a string at the limit and fail one byte over', () => {
		const max = Defaults.Byte.StringMaxBytes;
		expect(new ByteWriter().writeString('a'.repeat(max)).ok).toBe(true);
		expect(new ByteWriter().writeString('a'.repeat(max + 1)).ok).toBe(false);
	});

	it('should fail a string that cannot fit under max capacity', () => {
		expect(new ByteWriter(4, 8).writeString('a long string').ok).toBe(false);
	});

	describe('without TextEncoder.encodeInto', () => {
		const original = globalThis.TextEncoder;
		let Isolated: typeof ByteWriter;
		let IsolatedReader: typeof ByteReader;

		beforeAll(() => {
			class NoIntoEncoder {
				public encode(value: string): Uint8Array {
					return new original().encode(value);
				}
			}
			(globalThis as {TextEncoder: unknown}).TextEncoder = NoIntoEncoder;
			jest.isolateModules(() => {
				Isolated = require('../../src/byte/writer').ByteWriter;
				IsolatedReader = require('../../src/byte/reader').ByteReader;
			});
		});

		afterAll(() => {
			globalThis.TextEncoder = original;
		});

		it('should still round-trip strings', () => {
			const bytes = new Isolated().writeString('héllo').bytes();
			expect(new IsolatedReader(bytes).readString()).toBe('héllo');
		});

		it('should still fail one byte over the string limit', () => {
			expect(new Isolated().writeString('a'.repeat(Defaults.Byte.StringMaxBytes + 1)).ok).toBe(false);
		});
	});

	it('should give a view without copying and a copy on toArray', () => {
		const writer = new ByteWriter().writeU8(1);
		const view = writer.bytes();
		const copy = writer.toArray();
		writer.reset().writeU8(2);
		expect(view[0]).toBe(2);
		expect(copy[0]).toBe(1);
	});

	describe('toBytes convention', () => {
		const a = new Sample(42, 'shovel', 7);
		const b = new Sample(43, 'bat', 65);

		it('should return a new exact-size array with no argument', () => {
			const bytes = a.toBytes();
			expect(Sample.fromBytes(bytes)).toEqual(a);
			expect(bytes.buffer.byteLength).toBe(bytes.length);
		});

		it('should append to a caller writer, so many objects share one buffer', () => {
			const writer = new ByteWriter();
			a.toBytes(writer);
			b.toBytes(writer);
			const reader = new ByteReader(writer.bytes());
			expect(Sample.fromBytes(reader)).toEqual(a);
			expect(Sample.fromBytes(reader)).toEqual(b);
			expect(reader.remaining).toBe(0);
		});

		it('should return null from truncated bytes', () => {
			expect(Sample.fromBytes(a.toBytes().subarray(0, 5))).toBeNull();
		});
	});
});
