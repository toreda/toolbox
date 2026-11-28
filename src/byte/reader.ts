import {Utf8Codec} from '../utf8/codec';
import {ByteCodec} from './codec';

/** Shared empty result for failed byte reads, so a failure allocates nothing. */
const EMPTY = new Uint8Array(0);

/**
 * A forward read cursor over bytes, for decoding binary payloads (an object's
 * `fromBytes`, an envelope, a socket message). Every multi-byte value is
 * little-endian, matching `ByteWriter`, and each read method is the counterpart
 * of the writer method with the same suffix.
 *
 * **Allocation strategy.** `reset(bytes)` points an existing reader at new input,
 * so one reader serves every message. Numeric reads allocate nothing;
 * `readBytes` returns a view into the input (no copy); only `readString`
 * allocates, for the string itself.
 *
 * **Failure is a sticky flag, not an exception**, so untrusted input can never
 * throw. A read that runs past the end sets `ok` to `false`, doesn't move the
 * cursor, and returns `0`, `false`, an empty array or `''`; every later read does
 * the same until `reset()`. Check `ok` once after decoding, and discard the
 * result when it is `false`: the values read before the failure are real, the
 * ones after are placeholders.
 *
 * **It reads, it doesn't validate.** The reader only knows byte counts. Whether a
 * value is in range, an enum is known, or a length is sane is the format's job.
 *
 * @category Byte
 */
export class ByteReader {
	/**
	 * Read position within the input. Writable only so the read methods can move it;
	 * use `skip()` to move it on purpose.
	 */
	public offset: number;
	/** `true` until a read runs past the end. Cleared only by `reset()`. */
	public ok: boolean;

	private bytesIn: Uint8Array;
	private view: DataView;

	/**
	 * @param bytes		Input to read. Omit to create a reader that is given input later
	 * 					with `reset()`. The reader keeps a reference, not a copy, so don't
	 * 					change the input while reading it.
	 */
	constructor(bytes: Uint8Array = EMPTY) {
		this.bytesIn = bytes;
		this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		this.offset = 0;
		this.ok = true;
	}

	/** Input length in bytes. */
	public get length(): number {
		return this.bytesIn.length;
	}

	/**
	 * Bytes left to read. Zero after a successful decode means the input held
	 * nothing extra; a format that forbids trailing bytes checks it.
	 */
	public get remaining(): number {
		return this.bytesIn.length - this.offset;
	}

	/**
	 * Point the reader at new input, rewind to its start and set `ok` back to `true`.
	 * Creates one small `DataView`; reuses the reader itself.
	 * @param bytes		Input to read. A subarray is fine: reads are relative to its start.
	 * @returns			This reader, for chaining.
	 */
	public reset(bytes: Uint8Array): this {
		this.bytesIn = bytes;
		this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		this.offset = 0;
		this.ok = true;
		return this;
	}

	/**
	 * Claim the next `bytes` bytes and move the cursor past them. Every read goes
	 * through here, which is what makes a short input fail instead of throw.
	 * @param bytes		Bytes to claim. A negative count fails.
	 * @returns			The offset to read at, or `-1` (with `ok` cleared and the cursor
	 * 					unmoved) when the reader has failed or the bytes aren't there.
	 */
	private take(bytes: number): number {
		if (!this.ok || bytes < 0 || this.offset + bytes > this.bytesIn.length) {
			this.ok = false;
			return -1;
		}
		const at = this.offset;
		this.offset += bytes;
		return at;
	}

	/**
	 * Read one unsigned byte.
	 * @returns		`[0, 255]`, or 0 on failure.
	 */
	public readU8(): number {
		const at = this.take(1);
		return at < 0 ? 0 : this.view.getUint8(at);
	}

	/**
	 * Read one byte as a boolean: any non-zero byte is `true`.
	 * @returns		The flag, or `false` on failure.
	 */
	public readBool(): boolean {
		return this.readU8() !== 0;
	}

	/**
	 * Read an unsigned 16-bit integer (2 bytes, little-endian).
	 * @returns		`[0, 65535]`, or 0 on failure.
	 */
	public readU16(): number {
		const at = this.take(2);
		return at < 0 ? 0 : this.view.getUint16(at, true);
	}

	/**
	 * Read an unsigned 32-bit integer (4 bytes, little-endian).
	 * @returns		`[0, 2^32 - 1]`, or 0 on failure.
	 */
	public readU32(): number {
		const at = this.take(4);
		return at < 0 ? 0 : this.view.getUint32(at, true);
	}

	/**
	 * Read a signed 32-bit integer (4 bytes, little-endian, two's complement).
	 * @returns		`[-2^31, 2^31 - 1]`, or 0 on failure.
	 */
	public readI32(): number {
		const at = this.take(4);
		return at < 0 ? 0 : this.view.getInt32(at, true);
	}

	/**
	 * Read a 64-bit float (8 bytes, little-endian).
	 *
	 * Gotcha: untrusted input can hold `NaN`, `Infinity` or `-0`; check with
	 * `Number.isFinite` where those would be invalid.
	 *
	 * @returns		The number, or 0 on failure.
	 */
	public readF64(): number {
		const at = this.take(8);
		return at < 0 ? 0 : this.view.getFloat64(at, true);
	}

	/**
	 * Read an unsigned integer of up to 53 bits from 8 little-endian bytes, as
	 * written by `ByteWriter.writeUint53`. Never allocates a `BigInt`.
	 *
	 * Gotcha: untrusted input can set the top 11 bits, giving a value above
	 * `Number.MAX_SAFE_INTEGER` that is rounded. Check with `Number.isSafeInteger`
	 * when an exact value matters.
	 *
	 * @returns		The integer, or 0 on failure.
	 */
	public readUint53(): number {
		const at = this.take(8);
		return at < 0 ? 0 : ByteCodec.readUint53(this.view, at);
	}

	/**
	 * Read the next `length` bytes as a view into the input: no copy.
	 *
	 * Gotchas: the view shares the input's buffer, so a later change to the input
	 * shows through, and holding the view keeps the whole input alive. Copy it
	 * (`.slice()`) to keep a few bytes from a large payload. Check an untrusted
	 * `length` against the format's limits first; a length past the end fails the
	 * reader.
	 *
	 * @param length	Bytes to read.
	 * @returns			The bytes, or a shared empty array on failure.
	 */
	public readBytes(length: number): Uint8Array {
		const at = this.take(length);
		return at < 0 ? EMPTY : this.bytesIn.subarray(at, at + length);
	}

	/**
	 * Read a string written by `ByteWriter.writeString`: a `u16` UTF-8 byte length,
	 * then the bytes. The one read that allocates (the string).
	 *
	 * Gotcha: malformed UTF-8 is not an error. The platform decoder turns it into
	 * U+FFFD, the fallback decoder into wrong characters (see `Utf8Codec`). Run
	 * `utf8Validate` on the bytes (`readBytes`) first when strictness matters.
	 *
	 * @returns		The string, or `''` on failure.
	 */
	public readString(): string {
		const length = this.readU16();
		const at = this.take(length);
		return at < 0 ? '' : Utf8Codec.decode(this.bytesIn.subarray(at, at + length));
	}

	/**
	 * Move the cursor forward without reading, for fields a decoder doesn't need.
	 * Skipping past the end fails the reader like any read.
	 * @param bytes		Bytes to skip.
	 * @returns			This reader, for chaining.
	 */
	public skip(bytes: number): this {
		this.take(bytes);
		return this;
	}
}
