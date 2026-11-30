/**
 * Options for `ApiResponder`. Every option has a default.
 *
 * @category API
 */
export interface ApiResponderInit {
	/** Header carrying the error code. Default `x-error-code`. */
	errorCodeHeader?: string;
	/** Header carrying the error message. Default `x-error-msg`. */
	errorMsgHeader?: string;
	/** Headers set on every response before any others. */
	defaultHeaders?: Record<string, string>;
}
