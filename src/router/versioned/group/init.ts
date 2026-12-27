import type {RouterGate} from '../../gate';
import type {RouterVersion} from '../../version';
import type {RouterVersionOutcomes} from '../../version/outcomes';

/**
 * Input for creating a `RouterVersionedGroup`.
 *
 * @category Router
 */
export interface RouterVersionedGroupInit<TEnv> {
	/**
	 * The versions the group serves: one entry per major, holding that
	 * major's highest minor. `[{major: 1, minor: 2}]` serves `v1.0` to
	 * `v1.2`. At least one entry; no major twice.
	 */
	readonly served: readonly RouterVersion[];
	/** The responses for a refused version. */
	readonly outcomes: RouterVersionOutcomes<TEnv>;
	/** Gates every route of the group runs, after its parents' gates. */
	readonly gates?: readonly RouterGate<TEnv>[];
}
