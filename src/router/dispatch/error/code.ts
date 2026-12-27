/**
 * Which step of `RouterDispatcher.fetch` failed, and how. One code per
 * cause.
 *
 * - `*-threw`: the step threw or its promise rejected.
 * - `*-bad-return`: the step returned something it may not. A handler or
 *   outcome handler must return a `Response`; the preflight hook and a
 *   gate a `Response` or `undefined`.
 *
 * @category Router
 */
export type RouterDispatchErrorCode =
	| 'preflight-threw'
	| 'preflight-bad-return'
	| 'gate-threw'
	| 'gate-bad-return'
	| 'handler-threw'
	| 'handler-bad-return'
	| 'outcome-threw'
	| 'outcome-bad-return';
