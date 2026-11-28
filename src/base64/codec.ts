/**
 * Isomorphic base64 encode and decode: no `Buffer`, `btoa` or `atob`, so it runs
 * unmodified in browsers, Node and WebWorkers. Meant for the edges of a binary
 * format (a legacy text field, a debug dump), not for carrying binary data
 * inside JSON, which is what binary codecs exist to avoid.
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
	 * Encode bytes as a padded base64 string.
	 * @param bytes		Bytes to encode.
	 * @returns			The base64 string.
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
	 * Decode a base64 string. Characters outside the base64 alphabet
	 * (whitespace, `=` padding) are skipped.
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
