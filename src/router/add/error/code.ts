/**
 * Why `Router.add` refused a route. One code per cause.
 *
 * `route-gates-invalid` comes only from `RouterDispatcher.add`: the gate
 * list is not an array. Refused rather than read as no gates, so a route
 * never silently drops its gates. `Router` itself stores no gates.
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
	| 'route-duplicate'
	| 'route-gates-invalid';
