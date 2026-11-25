import type {RouterAddErrorCode} from './error/code';

/**
 * Result of `Router.add`. Registration never throws: a refused route
 * reports its cause in `code`.
 *
 * @category Router
 */
export type RouterAddResult = {readonly ok: true} | {readonly ok: false; readonly code: RouterAddErrorCode};
