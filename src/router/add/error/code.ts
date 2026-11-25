/**
 * Why `Router.add` refused a route. One code per cause.
 *
 * @category Router
 */
export type RouterAddErrorCode =
	| 'route-limit-reached'
	| 'route-method-unsupported'
	| 'route-pattern-malformed'
	| 'route-pattern-too-long'
	| 'route-pattern-too-many-segments'
	| 'route-pattern-bad-segment'
	| 'route-param-duplicate'
	| 'route-duplicate';
