import {Utf8Codec} from '../utf8/codec';

/** 2^32, the weight of the high word of a 64-bit slot. */
const UINT32_RANGE = 0x100000000;

/**
 * Low-level byte helpers for binary formats: fixed-width string fields, a 53-bit
 * unsigned integer in a 64-bit slot, and concatenation. Every multi-byte integer
 * is little-endian. Pure functions with no error wrapper; a format's own codec
 * validates its input and wraps these in its own result type.
 *
 * Copied from the moonworks-client xray codec (`bot/src/xray/codec/bytes.ts`).
 * Changed: the 53-bit integer is read and written as two 32-bit halves instead
 * of through `BigInt`, which allocates on every call.
 *
 * @category Byte
 */
export const ByteCodec = {
	/**
	 * Write a string into a fixed-width field: its UTF-8 bytes, left-aligned and
	 * zero-padded to `width`. Store the returned length in the field's companion
	 * length field; it is what `readFixedString` needs.
	 * @param view		Target view.
	 * @param offset	Byte offset of the field within `view`.
	 * @param value		String to write.
	 * @param width		Field width in bytes.
	 * @returns			The string's UTF-8 byte length.
	 * @throws			`RangeError` when the UTF-8 length exceeds `width`. Callers
	 * 					check length limits before writing.
	 */
	writeFixedString(view: DataView, offset: number, value: string, width: number): number {
		const bytes = Utf8Codec.encode(value);
		if (bytes.length > width) {
			throw new RangeError(`ByteCodec.writeFixedString: ${bytes.length} bytes exceed field width ${width}`);
		}

		const target = new Uint8Array(view.buffer, view.byteOffset + offset, width);
		target.fill(0);
		target.set(bytes, 0);

		return bytes.length;
	},

	/**
	 * Read a string from a fixed-width field, given its true UTF-8 byte length.
	 * @param view		Source view.
	 * @param offset	Byte offset of the field within `view`.
	 * @param len		The string's UTF-8 byte length, from the companion length field.
	 * @returns			The decoded string.
	 */
	readFixedString(view: DataView, offset: number, len: number): string {
		return Utf8Codec.decode(new Uint8Array(view.buffer, view.byteOffset + offset, len));
	},

	/**
	 * Write an unsigned integer of up to 53 bits (a JS safe integer, such as a
	 * `cyrb53` hash) into an 8-byte little-endian slot. The top 11 bits are zero.
	 * @param view		Target view.
	 * @param offset	Byte offset of the 8-byte slot within `view`.
	 * @param value		Integer in `[0, Number.MAX_SAFE_INTEGER]`.
	 * @throws			`RangeError` when `value` is not a non-negative safe integer.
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
	 * A slot whose top 11 bits are set holds a value no JS number can represent
	 * exactly; the result is then rounded.
	 * @param view		Source view.
	 * @param offset	Byte offset of the 8-byte slot within `view`.
	 * @returns			The integer.
	 */
	readUint53(view: DataView, offset: number): number {
		return view.getUint32(offset + 4, true) * UINT32_RANGE + view.getUint32(offset, true);
	},

	/**
	 * Concatenate byte arrays, in order, into one new array.
	 * @param parts		Arrays to join.
	 * @returns			One array holding every part's bytes.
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
