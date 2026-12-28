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
	/**
	 * The version a request for `latest` runs: `/<group>/latest/<route>` is
	 * answered exactly as `/<group>/v<latest>/<route>`. It is the latest
	 * released version, set by the project; it may be below the highest
	 * version served, so newer versions can be published for testing before
	 * they become the latest. Must be a served version. Omit it and the group
	 * has no `latest`: the segment is malformed, as any other word.
	 */
	readonly latest?: RouterVersion;
	/** The responses for a refused version. */
	readonly outcomes: RouterVersionOutcomes<TEnv>;
	/** Gates every route of the group runs, after its parents' gates. */
	readonly gates?: readonly RouterGate<TEnv>[];
}
