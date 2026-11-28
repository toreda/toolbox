import {Defaults} from '../defaults';
import type {RngDestreakInit} from './destreak/init';

const LEVEL_BITS = 2;
const LEVEL_MASK = 0b11;

/**
 * Destreak state for `Rng` calls: soft stratified sampling.
 *
 * [0, 1) is split into `strata` equal slices. Each slice has a level, 0 to `Defaults.Rng.DestreakLevelMax`:
 * how far ahead of the least-used slice it is. A slice's chance on the next draw is proportional to
 * `weight ^ level`, so recently drawn slices become less likely, never impossible. When every slice is
 * above 0, all levels drop by 1.
 *
 * - Every draw is exactly uniform taken alone: the rules treat every slice alike, so no slice is favoured.
 * - No outcome is ever certain: every slice keeps at least `weight ^ LevelMax` of the most likely slice's chance.
 * - Streaks mean-revert: a run in one part of the range makes the rest of the range more likely.
 *
 * The whole state is `state`: save it, and pass it back as `init.state` (with the same `strata` and
 * `weight`) to resume. Spec: `_specs/rng-uniform-main.md`.
 *
 * @category Rng
 */
export class RngDestreak {
	public readonly strata: number;
	public readonly weight: number;
	/** Packed slice levels, 2 bits per slice. Unsigned 32-bit integer. */
	public state: number;
	/** `weights[level]` = `weight ^ level`, built once so draws do not allocate. */
	private readonly weights: number[];

	constructor(init?: RngDestreakInit) {
		this.strata = RngDestreak.validStrata(init?.strata) ? init!.strata! : Defaults.Rng.DestreakStrata;
		this.weight = RngDestreak.validWeight(init?.weight) ? init!.weight! : Defaults.Rng.DestreakWeight;
		this.weights = [];
		for (let level = 0; level <= Defaults.Rng.DestreakLevelMax; level++) {
			this.weights.push(this.weight ** level);
		}

		this.state = this.validState(init?.state) ? init!.state! : 0;
	}

	/** Level of slice `index`: 0 is least used. */
	public level(index: number): number {
		return (this.state >>> (index * LEVEL_BITS)) & LEVEL_MASK;
	}

	/** Chance that the next draw lands in slice `index`, 0 to 1. */
	public odds(index: number): number {
		return this.weights[this.level(index)] / this.total();
	}

	/**
	 * Pick a slice by `u` in [0, 1) using the current odds, then raise its level.
	 * Called by `Rng`; callers draw through `Rng.unit(destreak)` instead.
	 * @returns the slice index, 0 to `strata - 1`.
	 */
	public take(u: number): number {
		const unit = u >= 0 && u < 1 ? u : u >= 1 ? 1 - Number.EPSILON : 0;
		let target = unit * this.total();
		let picked = this.strata - 1;
		for (let i = 0; i < this.strata; i++) {
			target -= this.weights[this.level(i)];
			if (target < 0) {
				picked = i;
				break;
			}
		}

		this.raise(picked);
		return picked;
	}

	/** Forget all history. */
	public reset(): void {
		this.state = 0;
	}

	private total(): number {
		let total = 0;
		for (let i = 0; i < this.strata; i++) {
			total += this.weights[this.level(i)];
		}

		return total;
	}

	private raise(index: number): void {
		const level = this.level(index);
		if (level < Defaults.Rng.DestreakLevelMax) {
			this.setLevel(index, level + 1);
		}

		for (let i = 0; i < this.strata; i++) {
			if (this.level(i) === 0) {
				return;
			}
		}

		for (let i = 0; i < this.strata; i++) {
			this.setLevel(i, this.level(i) - 1);
		}
	}

	private setLevel(index: number, level: number): void {
		const shift = index * LEVEL_BITS;
		this.state = ((this.state & ~(LEVEL_MASK << shift)) | (level << shift)) >>> 0;
	}

	private static validStrata(strata: unknown): strata is number {
		return Number.isInteger(strata) && (strata as number) >= 1 && (strata as number) <= Defaults.Rng.DestreakStrataMax;
	}

	private static validWeight(weight: unknown): weight is number {
		return (
			typeof weight === 'number' &&
			weight >= Defaults.Rng.DestreakWeightMin &&
			weight <= 1
		);
	}

	private validState(state: unknown): state is number {
		if (!Number.isInteger(state) || (state as number) < 0 || (state as number) >= 2 ** (this.strata * LEVEL_BITS)) {
			return false;
		}

		// A saved state always has a level-0 slice: `raise` lowers every level once none is left at 0.
		for (let i = 0; i < this.strata; i++) {
			if ((((state as number) >>> (i * LEVEL_BITS)) & LEVEL_MASK) === 0) {
				return true;
			}
		}

		return false;
	}
}
