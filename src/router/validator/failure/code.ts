/**
 * Why `RouterValidator` refused a request or a response.
 *
 * - `*-too-large`: the request body is longer than the validator's limit.
 * - `*-body-missing`: there is no body, or an empty one.
 * - `*-body-unreadable`: reading the body failed or it was already used.
 * - `*-json-malformed`: the body is not valid UTF-8 or does not parse as JSON.
 * - `*-not-object`: the body parsed to something other than an object.
 * - `*-key-undeclared`: the body holds a key its schema does not declare.
 * - `*-array-mismatch`: a field holds an array where its types name none, or
 *   a single value where every type is an array.
 * - `*-schema-mismatch`: verify refused the body.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export type RouterValidatorFailureCode =
	| 'request-too-large'
	| 'request-body-missing'
	| 'request-body-unreadable'
	| 'request-json-malformed'
	| 'request-not-object'
	| 'request-key-undeclared'
	| 'request-array-mismatch'
	| 'request-schema-mismatch'
	| 'response-body-missing'
	| 'response-body-unreadable'
	| 'response-json-malformed'
	| 'response-not-object'
	| 'response-key-undeclared'
	| 'response-array-mismatch'
	| 'response-schema-mismatch';
