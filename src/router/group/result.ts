import type {RouterGroup} from '../group';
import type {RouterGroupErrorCode} from './error/code';

/**
 * Result of creating a route group. Never a throw: a refused group reports
 * its cause in `code`.
 *
 * @category Router
 */
export type RouterGroupResult<TEnv> =
	| {readonly ok: true; readonly group: RouterGroup<TEnv>}
	| {readonly ok: false; readonly code: RouterGroupErrorCode};
