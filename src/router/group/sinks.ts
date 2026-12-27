import type {RouterVersionedGroupSink} from '../versioned/group/sink';
import type {RouterGroupSink} from './sink';

/**
 * Where groups send the routes they register: plain routes to `add`, the
 * first registration of each versioned route to `addVersioned`. Both lead
 * to the one `RouterDispatcher` that created the top-level group.
 *
 * @category Router
 */
export interface RouterGroupSinks<TEnv> {
	readonly add: RouterGroupSink<TEnv>;
	readonly addVersioned: RouterVersionedGroupSink<TEnv>;
}
