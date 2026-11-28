import {Defaults} from 'src/defaults';
import {RngDestreak} from 'src/rng/destreak';

function levels(destreak: RngDestreak): number[] {
	const out: number[] = [];
	for (let i = 0; i < destreak.strata; i++) {
		out.push(destreak.level(i));
	}

	return out;
}

describe('RngDestreak', () => {
	describe('constructor', () => {
		it('should use the defaults and no history with no init', () => {
			const destreak = new RngDestreak();
			expect(destreak.strata).toBe(Defaults.Rng.DestreakStrata);
			expect(destreak.weight).toBe(Defaults.Rng.DestreakWeight);
			expect(destreak.state).toBe(0);
		});

		it('should use the default strata when strata is invalid', () => {
			for (const strata of [0, -1, 1.5, 17, NaN, Infinity]) {
				expect(new RngDestreak({strata}).strata).toBe(Defaults.Rng.DestreakStrata);
			}
		});

		it('should accept 1 to 16 strata', () => {
			expect(new RngDestreak({strata: 1}).strata).toBe(1);
			expect(new RngDestreak({strata: 16}).strata).toBe(16);
		});

		it('should use the default weight when weight is invalid', () => {
			for (const weight of [0, 0.49, 1.01, -1, NaN]) {
				expect(new RngDestreak({weight}).weight).toBe(Defaults.Rng.DestreakWeight);
			}
		});

		it('should accept weights from the minimum to 1', () => {
			expect(new RngDestreak({weight: Defaults.Rng.DestreakWeightMin}).weight).toBe(Defaults.Rng.DestreakWeightMin);
			expect(new RngDestreak({weight: 1}).weight).toBe(1);
		});

		it('should resume a saved state', () => {
			// Levels [2, 0, 1, 3] packed 2 bits per slice.
			const state = 2 | (0 << 2) | (1 << 4) | (3 << 6);
			const destreak = new RngDestreak({strata: 4, state});
			expect(destreak.state).toBe(state);
			expect(levels(destreak)).toEqual([2, 0, 1, 3]);
		});

		it('should start with no history when the state is invalid', () => {
			// 0b01010101: every slice at level 1, which a real state never holds.
			for (const state of [-1, 0.5, 256, NaN, 0b01010101]) {
				expect(new RngDestreak({strata: 4, state}).state).toBe(0);
			}
		});
	});

	describe('take', () => {
		it('should pick by position across the current odds', () => {
			const destreak = new RngDestreak({strata: 4});
			expect(destreak.take(0)).toBe(0);
			// Odds now [0.5, 1, 1, 1] / 3.5: slice 0 holds [0, 1/7).
			expect(destreak.take(0.1)).toBe(0);
			expect(destreak.take(0.2)).toBe(1);
		});

		it('should raise the picked slice one level', () => {
			const destreak = new RngDestreak({strata: 4});
			destreak.take(0.99);
			expect(levels(destreak)).toEqual([0, 0, 0, 1]);
		});

		it('should cap levels at the maximum', () => {
			const destreak = new RngDestreak({strata: 4});
			for (let i = 0; i < 10; i++) {
				destreak.take(0);
			}

			expect(destreak.level(0)).toBe(Defaults.Rng.DestreakLevelMax);
		});

		it('should lower every level once no slice is left at 0', () => {
			const destreak = new RngDestreak({strata: 2});
			destreak.take(0);
			expect(levels(destreak)).toEqual([1, 0]);
			destreak.take(0.99);
			expect(levels(destreak)).toEqual([0, 0]);
		});

		it('should clamp out-of-range u', () => {
			const destreak = new RngDestreak({strata: 4});
			expect(destreak.take(-1)).toBe(0);
			expect(destreak.take(5)).toBe(3);
			expect(destreak.take(NaN)).toBe(0);
		});

		it('should keep the state an unsigned integer with 16 strata', () => {
			const destreak = new RngDestreak({strata: 16});
			for (let i = 0; i < 3; i++) {
				destreak.take(0.9999);
			}

			expect(destreak.level(15)).toBe(3);
			expect(destreak.state).toBe(0xc0000000);
		});

		it('should always return 0 with 1 stratum', () => {
			const destreak = new RngDestreak({strata: 1});
			expect(destreak.take(0.7)).toBe(0);
			expect(destreak.state).toBe(0);
		});
	});

	describe('odds', () => {
		it('should be equal with no history', () => {
			const destreak = new RngDestreak({strata: 8});
			for (let i = 0; i < 8; i++) {
				expect(destreak.odds(i)).toBeCloseTo(1 / 8, 12);
			}
		});

		it('should be independent draws at weight 1', () => {
			const destreak = new RngDestreak({strata: 4, weight: 1});
			destreak.take(0);
			destreak.take(0);
			for (let i = 0; i < 4; i++) {
				expect(destreak.odds(i)).toBeCloseTo(1 / 4, 12);
			}
		});

		it('should sum to 1 and keep every slice possible in every state', () => {
			// Every packed state of 4 slices: no outcome is ever certain or impossible.
			const floor = Defaults.Rng.DestreakWeightMin ** Defaults.Rng.DestreakLevelMax;
			for (let state = 0; state < 256; state++) {
				const destreak = new RngDestreak({strata: 4, weight: Defaults.Rng.DestreakWeightMin, state});
				let sum = 0;
				let most = 0;
				for (let i = 0; i < 4; i++) {
					sum += destreak.odds(i);
					most = Math.max(most, destreak.odds(i));
				}

				expect(sum).toBeCloseTo(1, 12);
				for (let i = 0; i < 4; i++) {
					expect(destreak.odds(i)).toBeGreaterThan(0);
					expect(destreak.odds(i)).toBeLessThan(1);
					expect(destreak.odds(i) / most).toBeGreaterThanOrEqual(floor - 1e-12);
				}
			}
		});
	});

	describe('reset', () => {
		it('should forget all history', () => {
			const destreak = new RngDestreak({strata: 4, state: 0b0110});
			destreak.reset();
			expect(destreak.state).toBe(0);
		});
	});
});
