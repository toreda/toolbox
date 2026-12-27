import type {RouterGroupErrorCode} from '../../group/error/code';
import type {RouterVersionedGroup} from '../group';

/**
 * Result of creating a versioned route group. Never a throw: a refused
 * group reports its cause in `code`.
 *
 * @category Router
 */
export type RouterVersionedGroupResult<TEnv> =
	| {readonly ok: true; readonly group: RouterVersionedGroup<TEnv>}
	| {readonly ok: false; readonly code: RouterGroupErrorCode};
