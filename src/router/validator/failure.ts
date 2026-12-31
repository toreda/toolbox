import type {RouterValidatorFailureCode} from './failure/code';

/**
 * What an outcome handler is told about a refused request or response. It
 * holds names and types only: never a field's value, and never a body.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export interface RouterValidatorFailure {
	readonly side: 'request' | 'response';
	readonly code: RouterValidatorFailureCode;
	/** The `name` of the route's definition. */
	readonly name: string;
	/**
	 * verify's error code for a schema mismatch; the path of the field for an
	 * undeclared key or an array mismatch; otherwise null.
	 */
	readonly detail: string | null;
}
