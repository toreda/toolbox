import {Rng} from 'src/rng';
import {RngDestreak} from 'src/rng/destreak';

const SAMPLES = 100_000;

describe('Rng', () => {
	describe('unit', () => {
		it('should return values in [0, 1)', () => {
			for (let i = 0; i < SAMPLES; i++) {
				const value = Rng.unit();
				expect(value).toBeGreaterThanOrEqual(0);
				expect(value).toBeLessThan(1);
			}
		});

		it('should have a mean near 0.5', () => {
			let sum = 0;
			for (let i = 0; i < SAMPLES; i++) {
				sum += Rng.unit();
			}

			expect(Math.abs(sum / SAMPLES - 0.5)).toBeLessThan(0.01);
		});

		it('should record the draw in the destreak state when one is given', () => {
			const destreak = new RngDestreak({strata: 4});
			const value = Rng.unit(destreak);
			expect(destreak.level(Math.floor(value * 4))).toBe(1);
		});

		it('should draw independently when destreak is null', () => {
			const value = Rng.unit(null);
			expect(value).toBeGreaterThanOrEqual(0);
			expect(value).toBeLessThan(1);
		});
	});

	describe('uniform', () => {
		it('should return values in [min, max)', () => {
			for (let i = 0; i < 10_000; i++) {
				const value = Rng.uniform(-5, 20);
				expect(value).toBeGreaterThanOrEqual(-5);
				expect(value).toBeLessThan(20);
			}
		});

		it('should accept bounds in either order', () => {
			for (let i = 0; i < 1000; i++) {
				const value = Rng.uniform(10, 2);
				expect(value).toBeGreaterThanOrEqual(2);
				expect(value).toBeLessThan(10);
			}
		});

		it('should return min when min equals max', () => {
			expect(Rng.uniform(7, 7)).toBe(7);
		});

		it('should treat non-finite bounds as 0', () => {
			expect(Rng.uniform(NaN, NaN)).toBe(0);
			for (let i = 0; i < 1000; i++) {
				const value = Rng.uniform(Infinity, 3);
				expect(value).toBeGreaterThanOrEqual(0);
				expect(value).toBeLessThan(3);
			}
		});

		it('should draw across bounds more than Number.MAX_VALUE apart', () => {
			let above = 0;
			for (let i = 0; i < 1000; i++) {
				const value = Rng.uniform(-1e308, 1e308);
				expect(value).toBeGreaterThanOrEqual(-1e308);
				expect(value).toBeLessThan(1e308);
				if (value > 0) {
					above++;
				}
			}

			// Both halves of the range are reached: 1000 draws on one side has odds of 2^-1000.
			expect(above).toBeGreaterThan(0);
			expect(above).toBeLessThan(1000);
		});

		it('should keep destreaked draws in [min, max)', () => {
			const destreak = new RngDestreak();
			for (let i = 0; i < 10_000; i++) {
				const value = Rng.uniform(-5, 20, destreak);
				expect(value).toBeGreaterThanOrEqual(-5);
				expect(value).toBeLessThan(20);
			}
		});
	});

	describe('uniformInt', () => {
		it('should return integers in [min, max], both inclusive', () => {
			for (let i = 0; i < 10_000; i++) {
				const value = Rng.uniformInt(1, 6);
				expect(Number.isInteger(value)).toBe(true);
				expect(value).toBeGreaterThanOrEqual(1);
				expect(value).toBeLessThanOrEqual(6);
			}
		});

		it('should give the end values the same odds as the middle values', () => {
			const counts = [0, 0, 0, 0, 0, 0];
			for (let i = 0; i < SAMPLES; i++) {
				counts[Rng.uniformInt(0, 5)]++;
			}

			const expected = SAMPLES / 6;
			for (const count of counts) {
				expect(Math.abs(count - expected) / expected).toBeLessThan(0.05);
			}
		});

		it('should accept bounds in either order and round them', () => {
			for (let i = 0; i < 1000; i++) {
				const value = Rng.uniformInt(4.6, 1.2);
				expect(value).toBeGreaterThanOrEqual(1);
				expect(value).toBeLessThanOrEqual(5);
			}
		});

		it('should return min when min equals max', () => {
			expect(Rng.uniformInt(3, 3)).toBe(3);
		});

		it('should treat non-finite bounds as 0', () => {
			expect(Rng.uniformInt(NaN, -Infinity)).toBe(0);
		});

		it('should clamp bounds outside the safe-integer range and stay inside it', () => {
			for (let i = 0; i < 1000; i++) {
				const value = Rng.uniformInt(-1e308, 1e308);
				expect(Number.isSafeInteger(value)).toBe(true);
			}

			expect(Rng.uniformInt(1e308, 1e308)).toBe(Number.MAX_SAFE_INTEGER);
			expect(Rng.uniformInt(-1e308, -1e308)).toBe(Number.MIN_SAFE_INTEGER);
		});

		it('should keep equal odds for every value when destreaked', () => {
			const destreak = new RngDestreak({strata: 6});
			const counts = [0, 0, 0, 0, 0, 0];
			for (let i = 0; i < SAMPLES; i++) {
				counts[Rng.uniformInt(0, 5, destreak)]++;
			}

			const expected = SAMPLES / 6;
			for (const count of counts) {
				expect(Math.abs(count - expected) / expected).toBeLessThan(0.05);
			}
		});
	});

	describe('roll', () => {
		it('should never hit at 0 or less', () => {
			for (let i = 0; i < 10_000; i++) {
				expect(Rng.roll(0)).toBe(false);
				expect(Rng.roll(-10)).toBe(false);
			}
		});

		it('should always hit at 100 or more', () => {
			for (let i = 0; i < 10_000; i++) {
				expect(Rng.roll(100)).toBe(true);
				expect(Rng.roll(150)).toBe(true);
			}
		});

		it('should never hit with a non-number chance', () => {
			expect(Rng.roll(NaN)).toBe(false);
		});

		it.each([['100'], [true], [null], [undefined], [{}]])('should never hit with the non-number chance %p', (chance) => {
			for (let i = 0; i < 200; i++) {
				expect(Rng.roll(chance as unknown as number)).toBe(false);
			}
		});

		it('should hit at the given rate', () => {
			for (const chance of [1, 25, 50, 90]) {
				let hits = 0;
				for (let i = 0; i < SAMPLES; i++) {
					if (Rng.roll(chance)) {
						hits++;
					}
				}

				expect(Math.abs((hits / SAMPLES) * 100 - chance)).toBeLessThan(0.5);
			}
		});

		it('should keep the hit rate when destreaked', () => {
			const destreak = new RngDestreak();
			let hits = 0;
			for (let i = 0; i < SAMPLES; i++) {
				if (Rng.roll(37, destreak)) {
					hits++;
				}
			}

			expect(Math.abs((hits / SAMPLES) * 100 - 37)).toBeLessThan(0.5);
		});

		it('should even out hits per 10 rolls when destreaked', () => {
			// Independent rolls at 50% give a variance of 2.5 hits per 10 rolls (binomial). The default
			// destreak measures about 1.8; 2.2 sits well clear of both with 20k windows (std error ~0.03).
			const destreak = new RngDestreak();
			const windows = 20_000;
			let sum = 0;
			let sumSquares = 0;
			for (let window = 0; window < windows; window++) {
				let hits = 0;
				for (let i = 0; i < 10; i++) {
					if (Rng.roll(50, destreak)) {
						hits++;
					}
				}

				sum += hits;
				sumSquares += hits * hits;
			}

			const mean = sum / windows;
			const variance = sumSquares / windows - mean * mean;
			expect(variance).toBeLessThan(2.2);
		});

		it('should never make a destreaked outcome certain', () => {
			// After a long hit streak a hit is less likely, but still possible on every roll.
			const destreak = new RngDestreak();
			for (let i = 0; i < 1000; i++) {
				Rng.roll(50, destreak);
			}

			for (let i = 0; i < destreak.strata; i++) {
				expect(destreak.odds(i)).toBeGreaterThan(0);
				expect(destreak.odds(i)).toBeLessThan(1);
			}
		});
	});

	describe('crypto source', () => {
		it('should keep a destreaked unit below 1 when every source word is at its maximum', () => {
			const fill = jest
				.spyOn(globalThis.crypto, 'getRandomValues')
				.mockImplementation(<T extends ArrayBufferView | null>(words: T): T => {
					(words as unknown as Uint32Array).fill(0xffffffff);
					return words;
				});
			try {
				jest.isolateModules(() => {
					// eslint-disable-next-line @typescript-eslint/no-require-imports
					const fresh = require('src/rng') as typeof import('src/rng');
					const largest = 1 - 2 ** -53;
					expect(fresh.Rng.unit()).toBe(largest);
					// The top slice of 8: 7 + (1 - 2^-53) rounds to 8, and 8 / 8 is 1 without the clamp.
					const value = fresh.Rng.unit(new RngDestreak({strata: 8}));
					expect(value).toBe(largest);
					expect(fresh.Rng.uniformInt(0, 9, new RngDestreak({strata: 8}))).toBe(9);
					expect(fresh.Rng.roll(100, new RngDestreak({strata: 8}))).toBe(true);
				});
			} finally {
				fill.mockRestore();
			}
		});

		it('should throw when crypto.getRandomValues is unavailable', () => {
			const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
			Object.defineProperty(globalThis, 'crypto', {value: undefined, configurable: true});
			try {
				jest.isolateModules(() => {
					// eslint-disable-next-line @typescript-eslint/no-require-imports
					const fresh = require('src/rng') as typeof import('src/rng');
					expect(() => fresh.Rng.unit()).toThrow('rng_failure:crypto_get_random_values:unavailable');
				});
			} finally {
				if (original) {
					Object.defineProperty(globalThis, 'crypto', original);
				}
			}
		});
	});
});
