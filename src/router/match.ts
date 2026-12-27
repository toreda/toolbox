import type {RouterMethod} from './method';
import type {RouterParams} from './params';
import type {RouterPathErrorCode} from './path/error/code';

/**
 * Result of `Router.match`. Exactly one `kind` per outcome, so a caller
 * never infers the cause from a shared value.
 *
 * - `found`: the handler of the route, the pattern it was registered with,
 *   and its parameter values.
 * - `not-found`: no route has this path.
 * - `method-not-allowed`: the path exists under other methods, listed in
 *   `allowed`.
 * - `method-unsupported`: the method is not one of `routerMethods`.
 * - `path-invalid`: the path was rejected before any route was compared.
 *
 * @category Router
 */
export type RouterMatch<THandler> =
	| {readonly kind: 'found'; readonly handler: THandler; readonly pattern: string; readonly params: RouterParams}
	| {readonly kind: 'not-found'}
	| {readonly kind: 'method-not-allowed'; readonly allowed: readonly RouterMethod[]}
	| {readonly kind: 'method-unsupported'}
	| {readonly kind: 'path-invalid'; readonly code: RouterPathErrorCode};
