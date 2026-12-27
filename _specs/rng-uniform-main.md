# `Rng` Uniform Random Numbers — Main Spec

Root spec for the `rng` domain, `uniform` feature. Uniform random numbers, integers and percent
rolls from `crypto.getRandomValues`, with an optional **destreaked** draw: every draw stays exactly
uniform, streaks revert toward the mean, and no outcome is ever certain. Runs in `WebWorker`,
`Browser`, and `Node` with no dependencies.

> **This document is authoritative.** Behavior that diverges from it is a bug in the code unless the
> spec is deliberately revised in the same change.

## Scope & Files

| Role | File |
| --- | --- |
| Draws | `src/rng.ts` (`Rng`) |
| Destreak state | `src/rng/destreak.ts` (`RngDestreak`), `src/rng/destreak/init.ts` (`RngDestreakInit`) |
| Defaults | `src/defaults.ts` (`Defaults.Rng`) |
| Tests | `tests/rng.spec.ts`, `tests/rng/destreak.spec.ts` |
| Public exports | `src/index.ts` (`Rng`, `RngDestreak`, `RngDestreakInit`) |

## API

```ts
Rng.unit(destreak?): number                    // [0, 1)
Rng.uniform(min, max, destreak?): number       // [min, max)
Rng.uniformInt(min, max, destreak?): number    // [min, max], both ends inclusive
Rng.roll(chance, destreak?): boolean           // hit with `chance` percent odds

new RngDestreak({strata?, weight?, state?})
destreak.state       // the whole persisted state: unsigned 32-bit integer
destreak.level(i)    // slice i's level, 0 = least used
destreak.odds(i)     // chance the next draw lands in slice i
destreak.reset()     // forget all history
```

- **Source.** 32-bit words from `crypto.getRandomValues`, refilled `Defaults.Rng.PoolSize` words at
  a time into one buffer allocated on first use. Each `unit()` combines two words into a double with
  full 53-bit precision. With no `crypto.getRandomValues`, the first draw throws
  `rng_failure:crypto_get_random_values:unavailable`: a missing platform API, not a gameplay failure.
- **`uniform`.** Bounds in either order. `min === max` returns `min`. A non-finite bound counts as 0.
  The result never equals `max`. Bounds more than `Number.MAX_VALUE` apart are still drawn across the
  whole range.
- **`uniformInt`.** Bounds in either order, rounded to the nearest integer; a non-finite bound counts
  as 0. A bound outside the safe-integer range is clamped to its nearest end. Every integer in the
  range, ends included, has equal odds while `max - min` is below 2^53; a wider range still returns
  an integer inside it.
- **`roll`.** Hits when `unit × 100 < chance`. 0 or less never hits; 100 or more always does; `NaN`
  never hits, and neither does a chance that is not a number (a numeric string is not coerced).
- **`unit`.** Always below 1, destreaked draws included.
- **No allocation per draw**, with or without destreak.

## Destreaked Draws

Pass a `RngDestreak` to any call to draw through it instead of independently.

**Method: soft stratified sampling.** [0, 1) is split into `strata` equal slices. Each slice has a
level from 0 to `Defaults.Rng.DestreakLevelMax` (3): how far it is ahead of the least-used slice.
A draw picks a slice with odds proportional to `weight ^ level`, returns a uniform point inside it,
and raises that slice's level by 1 (capped at 3). When no slice is left at level 0, every level drops
by 1.

### Guarantees

1. **Never predictable.** No outcome is ever certain or impossible because of destreaking. In every
   state, every slice keeps at least `weight ^ 3` of the most likely slice's odds. With the minimum
   weight (`Defaults.Rng.DestreakWeightMin`, 0.5) that is 1/8. At 50% with 8 slices, a hit after the
   worst possible hit streak is still about 11% likely, and a miss is too.
2. **Odds are real.** Each draw taken on its own is exactly uniform: the rules treat every slice
   alike, so over any run of play the hit rate is the stated chance.
3. **Streaks revert.** Draws in one part of the range make the rest of the range more likely, for any
   chance. Measured at the defaults over 200k rolls: at 50%, the variance of hits per 10 rolls drops
   from 2.5 to about 1.8, and the longest miss streak from about 16 to 12. Low chances are smoothed
   least (10%: longest miss streak about 89 → 85), because a hit lives in a fraction of one slice.
4. **Threshold-free.** The state does not depend on the chance being rolled, so one stream can serve
   rolls at different chances; streams separate only the things whose streaks should not mix.

### Tuning

- **`weight`**, `Defaults.Rng.DestreakWeightMin` (0.5) to 1, default 0.5. Lower destreaks harder.
  1 is independent draws. Values below 0.5 are rejected: they let a slice's odds fall close to zero,
  which makes outcomes near-certain again (guarantee 1).
- **`strata`**, 1 to 16, default 8. One slice is independent draws.

### State

`state` packs each slice's level in 2 bits (slice `i` at bits `2i`–`2i+1`). Save it after a draw and
pass it back as `init.state` with the same `strata` and `weight` to resume. A state out of range, or
with no slice at level 0, is not a reachable state: it starts with no history. An invalid `strata` or
`weight` uses the default.

## Non-Goals

- Seeded or reproducible sequences.
- Non-uniform distributions (normal, weighted tables). Weighted picks are built on `uniform` by the
  caller.
- Persisting destreak state. Callers own where `state` is stored.

## Testing

- Range and half-open bounds for `unit` and `uniform`; inclusive, equal-odds ends for `uniformInt`.
- Bound order, `min === max`, and non-finite bounds.
- `roll` edges (≤ 0, ≥ 100, `NaN`) and hit rates within 0.5 points over 100k rolls, independent and
  destreaked.
- Destreak: odds sum to 1 and every slice keeps at least the guarantee-1 floor in every state (all
  256 states of 4 slices); hits per 10 rolls at 50% have variance under 2.2; picking by odds, level
  raise, cap and lowering; saved state resumes; invalid init falls back; 1 and 16 slices work;
  weight 1 is independent.
- The missing-`crypto` error.
