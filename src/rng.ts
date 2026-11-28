import {Defaults} from './defaults';
import type {RngDestreak} from './rng/destreak';

const TWO_POW_26 = 67108864;
const TWO_POW_53 = 9007199254740992;

/** Refilled from `crypto.getRandomValues`, allocated once on first use. */
let pool: Uint32Array<ArrayBuffer> | null = null;
let cursor = 0;

function rngSource(): Crypto {
	const source = globalThis.crypto;

	if (!source || typeof source.getRandomValues !== 'function') {
		throw new Error('rng_failure:crypto_get_random_values:unavailable');
	}

	return source;
}

function rngWord(): number {
	if (pool === null) {
		pool = new Uint32Array(Defaults.Rng.PoolSize);
		cursor = pool.length;
	}

	if (cursor >= pool.length) {
		rngSource().getRandomValues(pool);
		cursor = 0;
	}

	return pool[cursor++];
}

/** Uniform double in [0, 1) with full 53-bit precision. */
function rngUnit(): number {
	const high = rngWord() >>> 5;
	const low = rngWord() >>> 6;
	return (high * TWO_POW_26 + low) / TWO_POW_53;
}

function finiteOr0(value: number): number {
	return Number.isFinite(value) ? value : 0;
}

/**
 * Uniform random numbers from `crypto.getRandomValues`, with an optional destreaked draw.
 * Pass a `RngDestreak` to any call to draw from its window instead of independently.
 * Spec: `_specs/rng-uniform-main.md`.
 *
 * @category Rng
 */
export const Rng = {
	/** Uniform number in [0, 1). */
	unit(destreak?: RngDestreak | null): number {
		if (!destreak) {
			return rngUnit();
		}

		const stratum = destreak.take(rngUnit());
		return (stratum + rngUnit()) / destreak.strata;
	},

	/**
	 * Uniform number in [min, max). Bounds in either order; `min === max` returns `min`.
	 * A non-finite bound counts as 0.
	 */
	uniform(min: number, max: number, destreak?: RngDestreak | null): number {
		let lo = finiteOr0(min);
		let hi = finiteOr0(max);
		if (hi < lo) {
			const swap = lo;
			lo = hi;
			hi = swap;
		}

		const value = lo + Rng.unit(destreak) * (hi - lo);
		// Rounding can land exactly on `hi` for very wide or tiny ranges; keep the range half-open.
		return value < hi ? value : lo;
	},

	/**
	 * Uniform integer in [min, max], both ends equally likely. Bounds in either order are rounded to
	 * the nearest integer. A non-finite bound counts as 0.
	 */
	uniformInt(min: number, max: number, destreak?: RngDestreak | null): number {
		let lo = Math.round(finiteOr0(min));
		let hi = Math.round(finiteOr0(max));
		if (hi < lo) {
			const swap = lo;
			lo = hi;
			hi = swap;
		}

		return lo + Math.floor(Rng.unit(destreak) * (hi - lo + 1));
	},

	/**
	 * Percent roll: hits with `chance` percent odds. 0 or less never hits; 100 or more always does;
	 * a non-number chance never hits.
	 */
	roll(chance: number, destreak?: RngDestreak | null): boolean {
		return Rng.unit(destreak) * 100 < chance;
	}
} as const;
