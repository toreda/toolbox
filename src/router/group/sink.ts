import type {RouterAddResult} from '../add/result';
import type {RouterGate} from '../gate';
import type {RouterHandler} from '../handler';
import type {RouterMethod} from '../method';

/**
 * Where a `RouterGroup` sends each route it registers, with its full path
 * and every gate of the group: `RouterDispatcher.add`.
 *
 * @category Router
 */
export type RouterGroupSink<TEnv> = (
	method: RouterMethod,
	pattern: string,
	handler: RouterHandler<TEnv>,
	gates: readonly RouterGate<TEnv>[]
) => RouterAddResult;
