/**
 * UTF-8 encode and decode for binary codecs. Uses the platform `TextEncoder` /
 * `TextDecoder` (present in browsers, Node and WebWorkers), resolved lazily so
 * module load has no side effects, and falls back to a pure-JS implementation
 * on a host that lacks them (for example a bare jsdom test environment).
 *
 * Copied from the moonworks-client xray codec (`bot/src/xray/codec/bytes.ts`).
 *
 * @category Utf8
 */

interface Utf8Encoder {
	encode(value: string): Uint8Array;
}

interface Utf8Decoder {
	decode(bytes: Uint8Array): string;
}

let cachedEncoder: Utf8Encoder | null = null;
let cachedDecoder: Utf8Decoder | null = null;

function resolveEncoder(): Utf8Encoder {
	if (cachedEncoder !== null) {
		return cachedEncoder;
	}
	const ctor = (globalThis as {TextEncoder?: new () => Utf8Encoder}).TextEncoder;
	cachedEncoder = ctor ? new ctor() : {encode: encodeFallback};
	return cachedEncoder;
}

function resolveDecoder(): Utf8Decoder {
	if (cachedDecoder !== null) {
		return cachedDecoder;
	}
	const ctor = (globalThis as {TextDecoder?: new (label: string) => Utf8Decoder}).TextDecoder;
	cachedDecoder = ctor ? new ctor('utf-8') : {decode: decodeFallback};
	return cachedDecoder;
}

/**
 * Pure-JS UTF-8 encoder, for a host without `TextEncoder`.
 * @param value		String to encode.
 * @returns			Its UTF-8 bytes.
 */
function encodeFallback(value: string): Uint8Array {
	const out: number[] = [];
	for (let i = 0; i < value.length; i++) {
		let code = value.charCodeAt(i);
		if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
			const low = value.charCodeAt(i + 1);
			if (low >= 0xdc00 && low <= 0xdfff) {
				code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
				i++;
			}
		}
		if (code < 0x80) {
			out.push(code);
		} else if (code < 0x800) {
			out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
		} else if (code < 0x10000) {
			out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
		} else {
			out.push(
				0xf0 | (code >> 18),
				0x80 | ((code >> 12) & 0x3f),
				0x80 | ((code >> 6) & 0x3f),
				0x80 | (code & 0x3f)
			);
		}
	}
	return new Uint8Array(out);
}

/**
 * Pure-JS UTF-8 decoder, for a host without `TextDecoder`. Does not validate;
 * use `utf8Validate` first when the input is untrusted.
 * @param bytes		UTF-8 bytes.
 * @returns			The decoded string.
 */
function decodeFallback(bytes: Uint8Array): string {
	let out = '';
	for (let i = 0; i < bytes.length; ) {
		const byte = bytes[i];
		let code: number;
		let size: number;
		if (byte < 0x80) {
			code = byte;
			size = 1;
		} else if ((byte & 0xe0) === 0xc0) {
			code = byte & 0x1f;
			size = 2;
		} else if ((byte & 0xf0) === 0xe0) {
			code = byte & 0x0f;
			size = 3;
		} else {
			code = byte & 0x07;
			size = 4;
		}
		for (let j = 1; j < size && i + j < bytes.length; j++) {
			code = (code << 6) | (bytes[i + j] & 0x3f);
		}
		i += size;
		if (code > 0xffff) {
			code -= 0x10000;
			out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
		} else {
			out += String.fromCharCode(code);
		}
	}
	return out;
}

/**
 * UTF-8 encode and decode.
 *
 * @category Utf8
 */
export const Utf8Codec = {
	/**
	 * UTF-8 encode a string.
	 * @param value		String to encode.
	 * @returns			Its UTF-8 bytes.
	 */
	encode(value: string): Uint8Array {
		return resolveEncoder().encode(value);
	},

	/**
	 * UTF-8 decode bytes. Accepts a view into a larger buffer (a `subarray`),
	 * so a field can be decoded in place without copying.
	 * @param bytes		UTF-8 bytes.
	 * @returns			The decoded string.
	 */
	decode(bytes: Uint8Array): string {
		return resolveDecoder().decode(bytes);
	},

	/** The pure-JS encoder, exposed so tests can cover it on hosts that have `TextEncoder`. */
	encodeFallback,

	/** The pure-JS decoder, exposed so tests can cover it on hosts that have `TextDecoder`. */
	decodeFallback
} as const;
