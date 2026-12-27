// last_review_pass: 2026-12-27T12:03:22Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown
// last_fix_pass: 2026-12-27T12:09:49Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

import {Constants} from '../../constants';

/**
 * Shortest length whose total entropy meets the floor for an alphabet:
 * `ceil(UUID_FLOOR_BITS / log2(alphabetSize))`.
 *
 * @remarks
 * Used by `Uuid` class to derive id length vs min required bits.
 *
 * @constraint	`alphabetSize` must be an integer of at least 2: one character
 * 				carries no entropy, so no length reaches the floor. The value is
 * 				not checked here. `1` returns `Infinity`, `0` returns `-0`, and a
 * 				negative or `NaN` size returns `NaN`. `Uuid` refuses an alphabet
 * 				below 2 characters before it uses the length.
 */
export function uuidDerivedLength(alphabetSize: number): number {
	return Math.ceil(Constants.UUID_FLOOR_BITS / Math.log2(alphabetSize));
}
