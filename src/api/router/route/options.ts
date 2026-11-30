/**
 * Options for one route registered on `ApiRouter`.
 *
 * @category API
 */
export interface ApiRouterRouteOptions {
	/**
	 * `true` lets the route skip the router's `authorize` check. Routes are
	 * checked unless this is set.
	 */
	public?: boolean;
}
