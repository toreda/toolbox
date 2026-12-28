import type {RouterVersion} from '../version';
import type {RouterVersionedHandler} from '../versioned/handler';
import type {RouterVersionOutcomes} from './outcomes';

/**
 * What the dispatcher stores for one versioned route: the versions its
 * group serves, the group's version outcomes, and the route's handlers,
 * highest version first. The group adds handlers to `handlers` as later
 * versions of the route are registered.
 *
 * @category Router
 */
export interface RouterVersionRule<TEnv> {
	/** One entry per served major, holding that major's highest minor. */
	readonly served: readonly RouterVersion[];
	/** The version the `latest` segment stands for; null when the group has none. */
	readonly latest: RouterVersion | null;
	readonly outcomes: RouterVersionOutcomes<TEnv>;
	readonly handlers: readonly RouterVersionedHandler<TEnv>[];
}
