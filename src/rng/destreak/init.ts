/**
 * @category Rng
 */
export interface RngDestreakInit {
	/** Slices of [0, 1), 1 to `Defaults.Rng.DestreakStrataMax`. Invalid or missing uses `Defaults.Rng.DestreakStrata`. */
	strata?: number;
	/**
	 * Chance multiplier per level a slice is ahead, `Defaults.Rng.DestreakWeightMin` to 1. Lower destreaks harder;
	 * 1 is independent draws. Invalid or missing uses `Defaults.Rng.DestreakWeight`.
	 */
	weight?: number;
	/** Saved `RngDestreak.state` to resume. Invalid or missing starts with no history. */
	state?: number;
}
