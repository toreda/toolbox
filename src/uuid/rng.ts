// last_review_pass: 2026-12-27T12:03:22Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown
// last_fix_pass: 2026-12-27T12:09:49Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

/**
 * Resolves the platform CSPRNG, `globalThis.crypto`. Id generation never
 * falls back to weak randomness, so a runtime without it is an
 * unrecoverable error. See `_specs/uuid-generation-main.md`.
 *
 * @returns		The platform `Crypto` object, with `getRandomValues` present.
 * @throws		`Error('uuid_failure:crypto_get_random_values:unavailable')`
 * 				when `globalThis.crypto` is missing or has no `getRandomValues`.
 *
 * @category Uuid
 */
export function uuidRng(): Crypto {
	const rng = globalThis.crypto;

	if (!rng || typeof rng.getRandomValues !== 'function') {
		throw new Error('uuid_failure:crypto_get_random_values:unavailable');
	}

	return rng;
}
