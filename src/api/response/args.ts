/**
 * Arguments accepted by every `ApiResponder` method.
 *
 * @category API
 */
export interface ApiResponseArgs {
	/**
	 * Response body. A `Uint8Array` is sent as is, as `application/octet-stream`.
	 * Any other object is sent as JSON.
	 */
	body?: string | Uint8Array | object | null;
	statusText?: string;
	/** Machine-readable error code, sent in the responder's error code header. */
	errorCode?: string;
	/** Human-readable error message, sent in the responder's error message header. */
	errorMsg?: string;
	/** Extra headers. These override the defaults. */
	headers?: Record<string, string>;
}
