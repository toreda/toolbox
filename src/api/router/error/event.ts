/**
 * Given to an `ApiRouter`'s `onError` each time a route answers with a 5xx
 * status, whether its handler threw or returned the response itself.
 *
 * @category API
 */
export interface ApiRouterErrorEvent<EnvT> {
	/** Method and full route pattern, e.g. `GET /v1/item/:itemId`. Never the request path. */
	routeKey: string;
	/** Status of the response sent. */
	status: number;
	/** Error code of the response sent. */
	errorCode: string;
	/** What the handler threw. Absent when the handler returned the response. */
	error?: unknown;
	req: Request;
	env: EnvT;
}
