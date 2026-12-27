import type {RouterAddResult} from '../../add/result';
import type {RouterGate} from '../../gate';
import type {RouterMethod} from '../../method';
import type {RouterVersionRule} from '../../version/rule';

/**
 * Where a `RouterVersionedGroup` sends the first registration of each
 * versioned route, with its full pattern, every gate of the group, and the
 * route's version rule. Later versions of the route only add to
 * `rule.handlers` and never reach the sink.
 *
 * @category Router
 */
export type RouterVersionedGroupSink<TEnv> = (
	method: RouterMethod,
	pattern: string,
	gates: readonly RouterGate<TEnv>[],
	rule: RouterVersionRule<TEnv>
) => RouterAddResult;
