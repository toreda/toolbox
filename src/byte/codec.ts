import {Utf8Codec} from '../utf8/codec';

/** 2^32, the weight of the high word of a 64-bit slot. */
const UINT32_RANGE = 0x100000000;

/**
 * A `Uint8Array` over `[offset, offset + len)` of `view`, checked against the
 * view's own bounds. A raw `new Uint8Array(view.buffer, …)` is only bounded by the
 * whole buffer, so without this check a field could read or write past the end of
 * the view into whatever else shares the buffer.
 * @param view		The view the field belongs to.
 * @param offset	Field start within `view`.
 * @param len		Field length in bytes.
 * @param caller	Method name, for the error message.
 * @returns			The field's bytes.
 * @throws			`RangeError` when the field doesn't lie inside `view`.
 */
function fieldBytes(view: DataView, offset: number, len: number, caller: string): Uint8Array {
	if (!Number.isInteger(offset) || !Number.isInteger(len) || offset < 0 || len < 0 || offset + len > view.byteLength) {
		throw new RangeError(`ByteCodec.${caller}: field [${offset}, ${offset + len}) is outside a ${view.byteLength}-byte view`);
	}
	return new Uint8Array(view.buffer, view.byteOffset + offset, len);
}

/**
 * Low-level byte helpers for fixed-layout binary formats: fixed-width string
 * fields, a 53-bit unsigned integer in a 64-bit slot, and concatenation. Every
 * multi-byte integer is little-endian.
 *
 * Use these for formats addressed by fixed offsets (a header at known positions).
 * For sequential encoding, `ByteWriter` and `ByteReader` are the better fit: they
 * track the position, grow, and fail with a flag instead of throwing.
 *
 * Gotchas:
 * - **These throw** (`RangeError`) on a bad argument: a string wider than its field,
 *   a field outside the view, an unsafe integer. They are for trusted, already
 *   validated values. Check untrusted lengths and offsets before calling, or decode
 *   untrusted input with `ByteReader`.
 * - Offsets are relative to the `DataView`, not to its underlying buffer.
 *
 * Copied from the moonworks-client xray codec (`bot/src/xray/codec/bytes.ts`).
 * Changed: the 53-bit integer is read and written as two 32-bit halves instead of
 * through `BigInt`, which allocates on every call; and fixed-string fields are
 * bounds-checked against the view, where the original could reach past it.
 *
 * @category Byte
 */
export const ByteCodec = {
	/**
	 * Write a string into a fixed-width field: its UTF-8 bytes, left-aligned, with
	 * the rest of the field zeroed. Store the returned length in the field's
	 * companion length field; `readFixedString` needs it, because a string can
	 * itself contain zero bytes, so the padding can't mark the end.
	 *
	 * Gotcha: allocates the encoded bytes on every call. Fine for headers; for many
	 * strings in a loop use `ByteWriter.writeString`.
	 *
	 * @param view		Target view.
	 * @param offset	Byte offset of the field within `view`.
	 * @param value		String to write.
	 * @param width		Field width in bytes. The width is in UTF-8 bytes, not
	 * 					characters: non-ASCII text fills it sooner.
	 * @returns			The string's UTF-8 byte length.
	 * @throws			`RangeError` when the UTF-8 length exceeds `width`, or the field
	 * 					doesn't lie inside `view`. Callers check limits before writing.
	 */
	writeFixedString(view: DataView, offset: number, value: string, width: number): number {
		const target = fieldBytes(view, offset, width, 'writeFixedString');
		const bytes = Utf8Codec.encode(value);
		if (bytes.length > width) {
			throw new RangeError(`ByteCodec.writeFixedString: ${bytes.length} bytes exceed field width ${width}`);
		}

		target.fill(0);
		target.set(bytes, 0);

		return bytes.length;
	},

	/**
	 * Read a string from a fixed-width field, given its true UTF-8 byte length.
	 *
	 * Gotchas: `len` usually comes from the input itself, so treat it as untrusted:
	 * check it against the field width before calling. Malformed UTF-8 decodes to
	 * U+FFFD rather than failing (see `Utf8Codec.decode`).
	 *
	 * @param view		Source view.
	 * @param offset	Byte offset of the field within `view`.
	 * @param len		The string's UTF-8 byte length, from the companion length field.
	 * @returns			The decoded string.
	 * @throws			`RangeError` when `[offset, offset + len)` doesn't lie inside `view`.
	 */
	readFixedString(view: DataView, offset: number, len: number): string {
		return Utf8Codec.decode(fieldBytes(view, offset, len, 'readFixedString'));
	},

	/**
	 * Write a non-negative integer of up to 53 bits (a JS safe integer, such as an ID
	 * or a `cyrb53` hash) into an 8-byte little-endian slot: the same bytes as an
	 * unsigned 64-bit integer whose top 11 bits are zero. Never allocates.
	 * @param view		Target view.
	 * @param offset	Byte offset of the 8-byte slot within `view`.
	 * @param value		Integer in `[0, Number.MAX_SAFE_INTEGER]`.
	 * @throws			`RangeError` when `value` is not a non-negative safe integer, or the
	 * 					slot doesn't lie inside `view` (thrown by `DataView`).
	 */
	writeUint53(view: DataView, offset: number, value: number): void {
		if (!Number.isSafeInteger(value) || value < 0) {
			throw new RangeError(`ByteCodec.writeUint53: ${value} is not a non-negative safe integer`);
		}
		const high = Math.floor(value / UINT32_RANGE);
		view.setUint32(offset, value - high * UINT32_RANGE, true);
		view.setUint32(offset + 4, high, true);
	},

	/**
	 * Read an unsigned integer of up to 53 bits from an 8-byte little-endian slot.
	 * Never allocates.
	 *
	 * Gotcha: a slot whose top 11 bits are set (possible in untrusted input, or in a
	 * true 64-bit value) holds more than `Number.MAX_SAFE_INTEGER`, and the result is
	 * rounded. Check with `Number.isSafeInteger` when an exact value matters.
	 *
	 * @param view		Source view.
	 * @param offset	Byte offset of the 8-byte slot within `view`.
	 * @returns			The integer.
	 * @throws			`RangeError` when the slot doesn't lie inside `view` (thrown by `DataView`).
	 */
	readUint53(view: DataView, offset: number): number {
		return view.getUint32(offset + 4, true) * UINT32_RANGE + view.getUint32(offset, true);
	},

	/**
	 * Concatenate byte arrays, in order, into one new exact-size array.
	 *
	 * Gotcha: allocates the result and copies every part, every call. To build a
	 * payload from many pieces, write them into one `ByteWriter` instead.
	 *
	 * @param parts		Arrays to join. Empty parts are fine.
	 * @returns			A new array holding every part's bytes.
	 */
	concat(parts: readonly Uint8Array[]): Uint8Array {
		let total = 0;
		for (const part of parts) {
			total += part.length;
		}

		const out = new Uint8Array(total);
		let cursor = 0;
		for (const part of parts) {
			out.set(part, cursor);
			cursor += part.length;
		}

		return out;
	}
} as const;
