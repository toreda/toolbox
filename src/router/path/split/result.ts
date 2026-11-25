import type {RouterPathErrorCode} from '../error/code';

/**
 * Result of `routerPathSplit`: the segments of the path, or why it was
 * rejected.
 *
 * @category Router
 */
export type RouterPathSplitResult =
	| {readonly ok: true; readonly segments: string[]}
	| {readonly ok: false; readonly code: RouterPathErrorCode};
