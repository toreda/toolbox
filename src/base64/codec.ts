/**
 * Isomorphic base64 encode and decode: no `Buffer`, `btoa` or `atob`, so it runs
 * unmodified in browsers, Node and WebWorkers. Meant for the edges of a binary
 * format (a legacy text field, a debug dump), not for carrying binary data
 * inside JSON, which is what binary codecs exist to avoid.
 *
 * Gotchas:
 * - Standard alphabet only (`+`, `/`, `=` padding). URL-safe base64 (`-`, `_`) is
 *   not understood: those characters are skipped, so the result is silently wrong.
 * - Decoding is lenient, not validating: characters outside the alphabet are
 *   skipped, padding isn't checked, and truncated input decodes as far as it goes.
 *   Garbage in gives some bytes out, never an error.
 * - Both directions allocate (the string, the result array, and a temporary array
 *   while decoding). Keep base64 off hot paths.
 *
 * Copied from the moonworks-client xray codec (`bot/src/xray/codec/bytes.ts`).
 *
 * @category Base64
 */

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const LOOKUP = ((): Int16Array => {
	const table = new Int16Array(128).fill(-1);
	for (let i = 0; i < CHARS.length; i++) {
		table[CHARS.charCodeAt(i)] = i;
	}
	return table;
})();

/**
 * Base64 encode and decode.
 *
 * @category Base64
 */
export const Base64Codec = {
	/**
	 * Encode bytes as a padded, standard-alphabet base64 string (4 characters per 3
	 * bytes, so about a third larger than the input).
	 * @param bytes		Bytes to encode.
	 * @returns			The base64 string; `''` for no bytes.
	 */
	encode(bytes: Uint8Array): string {
		let out = '';
		let i = 0;

		for (; i + 2 < bytes.length; i += 3) {
			const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
			out += CHARS[(n >> 18) & 63] + CHARS[(n >> 12) & 63] + CHARS[(n >> 6) & 63] + CHARS[n & 63];
		}

		const remaining = bytes.length - i;
		if (remaining === 1) {
			const n = bytes[i] << 16;
			out += CHARS[(n >> 18) & 63] + CHARS[(n >> 12) & 63] + '==';
		} else if (remaining === 2) {
			const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
			out += CHARS[(n >> 18) & 63] + CHARS[(n >> 12) & 63] + CHARS[(n >> 6) & 63] + '=';
		}

		return out;
	},

	/**
	 * Decode a standard-alphabet base64 string. Characters outside the alphabet
	 * (whitespace, `=` padding, and also URL-safe `-` and `_`) are skipped, and
	 * leftover bits at the end are dropped.
	 *
	 * Gotcha: never fails, so it can't tell you the input was bad. Validate the
	 * string's format first when it comes from outside.
	 *
	 * @param base64	The base64 string.
	 * @returns			The decoded bytes.
	 */
	decode(base64: string): Uint8Array {
		const sextets: number[] = [];
		for (let i = 0; i < base64.length; i++) {
			const code = base64.charCodeAt(i);
			if (code >= 128) {
				continue;
			}
			const value = LOOKUP[code];
			if (value >= 0) {
				sextets.push(value);
			}
		}

		const out = new Uint8Array(Math.floor((sextets.length * 6) / 8));
		let bitBuffer = 0;
		let bitCount = 0;
		let outIndex = 0;

		for (const sextet of sextets) {
			bitBuffer = ((bitBuffer << 6) | sextet) & 0xffffff;
			bitCount += 6;
			if (bitCount >= 8) {
				bitCount -= 8;
				out[outIndex++] = (bitBuffer >> bitCount) & 0xff;
			}
		}

		return out;
	}
} as const;
