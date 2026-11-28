import {Defaults} from '../defaults';
import {Utf8Codec} from '../utf8/codec';
import {ByteCodec} from './codec';

/** A `TextEncoder` with `encodeInto`, when the host has one. */
interface Utf8IntoEncoder {
	encodeInto(value: string, target: Uint8Array): {read: number; written: number};
}

let intoEncoder: Utf8IntoEncoder | null | undefined;

/**
 * Find a `TextEncoder` that supports `encodeInto`, once per module load.
 *
 * Gotcha: the result is cached the first time any writer encodes a string, so
 * replacing `globalThis.TextEncoder` afterwards has no effect. Tests that need
 * the fallback load a fresh module (`jest.isolateModules`).
 *
 * @returns		The encoder, or `null` when the host has no `encodeInto`; strings are
 * 				then encoded with `Utf8Codec` and copied in.
 */
function resolveIntoEncoder(): Utf8IntoEncoder | null {
	if (intoEncoder === undefined) {
		const ctor = (globalThis as {TextEncoder?: new () => Partial<Utf8IntoEncoder>}).TextEncoder;
		const candidate = ctor ? new ctor() : null;
		intoEncoder = candidate && typeof candidate.encodeInto === 'function' ? (candidate as Utf8IntoEncoder) : null;
	}
	return intoEncoder;
}

/**
 * A growable, reusable write cursor over one backing buffer, for building binary
 * payloads (an object's `toBytes`, an envelope, a socket message). Every
 * multi-byte value is little-endian, matching `ByteReader`.
 *
 * **Allocation strategy.** The buffer starts at `capacity` and doubles when a
 * write needs room, up to `maxCapacity`; it never shrinks. `reset()` rewinds the
 * cursor and keeps the buffer, so a writer reused across messages (directly or
 * through a `ByteWriterPool`) stops allocating once it has grown to its working
 * size. Size the starting capacity to the usual payload to skip the first
 * doublings.
 *
 * **Failure is a sticky flag, not an exception.** A write that would grow past
 * `maxCapacity`, an out-of-range `writeUint53`, or a string too long for its
 * prefix sets `ok` to `false`; that write and every later one is skipped, so
 * `length` stops at the last good write. Check `ok` once after encoding, and
 * never send a writer's bytes while `ok` is `false`.
 *
 * **Integer writes don't range-check.** `writeU8`, `writeU16`, `writeU32` and
 * `writeI32` store whatever `DataView` stores: an out-of-range value wraps
 * (`writeU8(300)` writes 44, `writeU8(-1)` writes 255), a fraction is cut off
 * (3.9 → 3), and `NaN` becomes 0. Validate values before writing them; only
 * `writeUint53` and `writeString` check their input.
 *
 * Not safe to share between concurrent encoders: one writer, one payload at a time.
 *
 * @category Byte
 */
export class ByteWriter {
	/**
	 * Bytes written so far: the cursor position, and the length of `bytes()`.
	 * Writable only so `reset()` and the write methods can move it; don't set it
	 * by hand.
	 */
	public length: number;
	/**
	 * `true` until any write fails (see the class comment). Cleared only by `reset()`.
	 */
	public ok: boolean;

	private readonly maxCapacity: number;
	private buffer: Uint8Array;
	private view: DataView;

	/**
	 * @param capacity		Starting buffer size in bytes. Clamped to `[1, maxCapacity]`.
	 * @param maxCapacity	Largest buffer the writer may grow to. Bounds memory per writer
	 * 						and the largest payload it can build.
	 */
	constructor(
		capacity: number = Defaults.Byte.WriterInitialCapacity,
		maxCapacity: number = Defaults.Byte.WriterMaxCapacity
	) {
		this.maxCapacity = maxCapacity;
		this.buffer = new Uint8Array(Math.max(1, Math.min(capacity, maxCapacity)));
		this.view = new DataView(this.buffer.buffer);
		this.length = 0;
		this.ok = true;
	}

	/**
	 * Current backing buffer size in bytes: how much can be written before the
	 * next growth. Not the payload size; that is `length`.
	 */
	public get capacity(): number {
		return this.buffer.length;
	}

	/**
	 * Rewind to empty and set `ok` back to `true`, keeping the backing buffer so the
	 * next payload reuses it.
	 *
	 * Gotcha: any view from `bytes()` still points at the same buffer, so the next
	 * write overwrites what it shows. Send or copy a payload before resetting.
	 *
	 * @returns		This writer, for chaining.
	 */
	public reset(): this {
		this.length = 0;
		this.ok = true;
		return this;
	}

	/**
	 * Make sure the next `bytes` bytes fit, growing the buffer by doubling when they
	 * don't. Write methods call this themselves; call it directly only to grow once
	 * before a run of writes whose total size is known.
	 *
	 * Gotcha: growing allocates a new buffer and copies the written bytes into it,
	 * so a view from `bytes()` taken before the growth no longer sees new writes.
	 *
	 * @param bytes		Bytes about to be written.
	 * @returns			`true` when they fit. `false` when the writer has already failed, or
	 * 					when the room would exceed `maxCapacity`, which also clears `ok`.
	 */
	public reserve(bytes: number): boolean {
		if (!this.ok) {
			return false;
		}
		const needed = this.length + bytes;
		if (needed <= this.buffer.length) {
			return true;
		}
		if (needed > this.maxCapacity) {
			this.ok = false;
			return false;
		}
		let size = this.buffer.length;
		while (size < needed) {
			size *= 2;
		}
		const grown = new Uint8Array(Math.min(size, this.maxCapacity));
		grown.set(this.buffer.subarray(0, this.length));
		this.buffer = grown;
		this.view = new DataView(grown.buffer);
		return true;
	}

	/**
	 * Write one unsigned byte.
	 * @param value		Integer in `[0, 255]`. Not range-checked: other values wrap (see the
	 * 					class comment).
	 * @returns			This writer, for chaining.
	 */
	public writeU8(value: number): this {
		if (this.reserve(1)) {
			this.view.setUint8(this.length, value);
			this.length += 1;
		}
		return this;
	}

	/**
	 * Write a boolean as one byte: 1 for `true`, 0 for `false`. `ByteReader.readBool`
	 * reads any non-zero byte as `true`.
	 * @param value		The flag.
	 * @returns			This writer, for chaining.
	 */
	public writeBool(value: boolean): this {
		return this.writeU8(value ? 1 : 0);
	}

	/**
	 * Write an unsigned 16-bit integer (2 bytes, little-endian).
	 * @param value		Integer in `[0, 65535]`. Not range-checked: other values wrap.
	 * @returns			This writer, for chaining.
	 */
	public writeU16(value: number): this {
		if (this.reserve(2)) {
			this.view.setUint16(this.length, value, true);
			this.length += 2;
		}
		return this;
	}

	/**
	 * Write an unsigned 32-bit integer (4 bytes, little-endian).
	 * @param value		Integer in `[0, 2^32 - 1]`. Not range-checked: other values wrap.
	 * @returns			This writer, for chaining.
	 */
	public writeU32(value: number): this {
		if (this.reserve(4)) {
			this.view.setUint32(this.length, value, true);
			this.length += 4;
		}
		return this;
	}

	/**
	 * Write a signed 32-bit integer (4 bytes, little-endian, two's complement).
	 * @param value		Integer in `[-2^31, 2^31 - 1]`. Not range-checked: other values wrap
	 * 					(`2^31` is written as `-2^31`).
	 * @returns			This writer, for chaining.
	 */
	public writeI32(value: number): this {
		if (this.reserve(4)) {
			this.view.setInt32(this.length, value, true);
			this.length += 4;
		}
		return this;
	}

	/**
	 * Write a 64-bit float (8 bytes, little-endian). Any JS number round-trips
	 * exactly, including `NaN`, `Infinity` and `-0`.
	 * @param value		The number.
	 * @returns			This writer, for chaining.
	 */
	public writeF64(value: number): this {
		if (this.reserve(8)) {
			this.view.setFloat64(this.length, value, true);
			this.length += 8;
		}
		return this;
	}

	/**
	 * Write a non-negative integer of up to 53 bits (a JS safe integer, such as an ID
	 * or a `cyrb53` hash) into 8 little-endian bytes, the same bytes as an unsigned
	 * 64-bit integer. Done as two 32-bit halves, so it never allocates a `BigInt`.
	 *
	 * Unlike the other integer writes this one checks its input: a negative,
	 * fractional, `NaN` or unsafe value clears `ok` instead of being written.
	 *
	 * @param value		Integer in `[0, Number.MAX_SAFE_INTEGER]`.
	 * @returns			This writer, for chaining.
	 */
	public writeUint53(value: number): this {
		if (!Number.isSafeInteger(value) || value < 0) {
			this.ok = false;
			return this;
		}
		if (this.reserve(8)) {
			ByteCodec.writeUint53(this.view, this.length, value);
			this.length += 8;
		}
		return this;
	}

	/**
	 * Append raw bytes, copied into the writer's buffer. No length is written; when
	 * the reader can't know the length from the format, write it first
	 * (`writeU32(bytes.length)`).
	 * @param bytes		Bytes to copy in. Later changes to `bytes` don't affect the writer.
	 * @returns			This writer, for chaining.
	 */
	public writeBytes(bytes: Uint8Array): this {
		if (this.reserve(bytes.length)) {
			this.buffer.set(bytes, this.length);
			this.length += bytes.length;
		}
		return this;
	}

	/**
	 * Write a string as a `u16` UTF-8 byte length followed by its UTF-8 bytes, the
	 * form `ByteReader.readString` reads. Encodes straight into the buffer when the
	 * host has `TextEncoder.encodeInto`, so it allocates nothing beyond buffer growth.
	 *
	 * Gotchas:
	 * - The limit is in UTF-8 bytes, not characters: `Defaults.Byte.StringMaxBytes`
	 *   (65,535). A string over it clears `ok`. Non-ASCII text hits the limit sooner
	 *   (up to 3 bytes per UTF-16 code unit).
	 * - Room is reserved for the worst case (3 bytes per code unit) before encoding,
	 *   so a long ASCII string can grow the buffer more than its encoded size needs.
	 * - A lone surrogate is written as U+FFFD by the platform encoder, but as its
	 *   3-byte surrogate form by the fallback (see `Utf8Codec`). Don't rely on
	 *   either; send well-formed strings.
	 *
	 * @param value		The string.
	 * @returns			This writer, for chaining.
	 */
	public writeString(value: string): this {
		const into = resolveIntoEncoder();
		if (into === null) {
			const bytes = Utf8Codec.encode(value);
			if (bytes.length > Defaults.Byte.StringMaxBytes) {
				this.ok = false;
				return this;
			}
			return this.writeU16(bytes.length).writeBytes(bytes);
		}

		const worst = 2 + value.length * Defaults.Byte.Utf8MaxBytesPerUnit;
		if (!this.reserve(Math.min(worst, 2 + Defaults.Byte.StringMaxBytes + Defaults.Byte.Utf8MaxBytesPerUnit))) {
			return this;
		}
		const start = this.length + 2;
		const room = Math.min(this.buffer.length - start, Defaults.Byte.StringMaxBytes + 1);
		const result = into.encodeInto(value, this.buffer.subarray(start, start + room));
		if (result.read < value.length || result.written > Defaults.Byte.StringMaxBytes) {
			this.ok = false;
			return this;
		}
		this.view.setUint16(this.length, result.written, true);
		this.length = start + result.written;
		return this;
	}

	/**
	 * The written bytes, as a view into the backing buffer: no copy, so this is the
	 * call to use when sending a payload straight away.
	 *
	 * Gotcha: the view shares the writer's buffer. The next `reset()` overwrites what
	 * it shows, and a write that grows the buffer leaves it pointing at the old one.
	 * It also keeps the whole backing buffer alive while referenced. Use `toArray()`
	 * for bytes that must outlive the writer's next use.
	 *
	 * @returns		A view of `[0, length)`.
	 */
	public bytes(): Uint8Array {
		return this.buffer.subarray(0, this.length);
	}

	/**
	 * A new, exact-size array holding a copy of the written bytes. Safe to keep after
	 * the writer is reset or returned to its pool. Allocates on every call; prefer
	 * `bytes()` when the payload is used immediately.
	 *
	 * @returns		A copy of `[0, length)`.
	 */
	public toArray(): Uint8Array {
		return this.buffer.slice(0, this.length);
	}
}
