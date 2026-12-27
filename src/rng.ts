// last_review_pass: 2026-12-27T11:43:06Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown
// last_fix_pass: 2026-12-27T11:50:29Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

import {Defaults} from './defaults';
import type {RngDestreak} from './rng/destreak';

const TWO_POW_26 = 67108864;
const TWO_POW_53 = 9007199254740992;
/** Largest double below 1. */
const UNIT_MAX = 1 - 1 / TWO_POW_53;
/** A percent chance at or above this always hits. */
const PERCENT_MAX = 100;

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

/** Nearest integer, with a non-finite value as 0, clamped to the safe-integer range. */
function safeInt(value: number): number {
	const whole = Math.round(finiteOr0(value));
	if (whole > Number.MAX_SAFE_INTEGER) {
		return Number.MAX_SAFE_INTEGER;
	}

	return whole < Number.MIN_SAFE_INTEGER ? Number.MIN_SAFE_INTEGER : whole;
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
		const value = (stratum + rngUnit()) / destreak.strata;
		// In the top slice `stratum + unit` can round up to `strata`, which would give exactly 1; keep
		// the range half-open.
		return value < 1 ? value : UNIT_MAX;
	},

	/**
	 * Uniform number in [min, max). Bounds in either order; `min === max` returns `min`.
	 * A non-finite bound counts as 0.
	 *
	 * @constraint Bounds are finite numbers; `NaN` and the infinities count as 0, because a draw has no
	 * meaning on an unbounded range. Bounds more than `Number.MAX_VALUE` apart are still drawn across
	 * the whole range.
	 */
	uniform(min: number, max: number, destreak?: RngDestreak | null): number {
		let lo = finiteOr0(min);
		let hi = finiteOr0(max);
		if (hi < lo) {
			const swap = lo;
			lo = hi;
			hi = swap;
		}

		const span = hi - lo;
		const unit = Rng.unit(destreak);
		// `hi - lo` overflows to Infinity for bounds more than Number.MAX_VALUE apart; weigh the two ends
		// instead of scaling the span.
		const value = Number.isFinite(span) ? lo + unit * span : lo * (1 - unit) + hi * unit;
		// Rounding can land exactly on `hi` for very wide or tiny ranges; keep the range half-open.
		return value < hi ? value : lo;
	},

	/**
	 * Uniform integer in [min, max], both ends equally likely. Bounds in either order are rounded to
	 * the nearest integer. A non-finite bound counts as 0.
	 *
	 * @constraint Bounds are integers in the safe-integer range (`Number.MIN_SAFE_INTEGER` to
	 * `Number.MAX_SAFE_INTEGER`), because integers past it are not all representable. A bound outside
	 * it is clamped to the nearest end. Equal odds hold while `max - min` is below 2^53, the precision
	 * of one draw; a wider range still returns an integer inside it.
	 */
	uniformInt(min: number, max: number, destreak?: RngDestreak | null): number {
		let lo = safeInt(min);
		let hi = safeInt(max);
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
	 *
	 * @constraint `chance` is a number, in percent. Any other type never hits, a numeric string
	 * included: it is not coerced, so a value that was never parsed cannot pass as odds.
	 */
	roll(chance: number, destreak?: RngDestreak | null): boolean {
		return typeof chance === 'number' && Rng.unit(destreak) * PERCENT_MAX < chance;
	}
} as const;
