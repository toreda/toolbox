import type {RouterAddErrorCode} from '../../../add/error/code';
import type {RouterMethod} from '../../../method';

/**
 * Result of `RouterGroup.addMethods`. On failure, `method` is the method
 * whose registration was refused, or null when the list was empty
 * (`route-methods-empty`) or not an array (`route-methods-invalid`).
 * Methods earlier in the list stay registered.
 *
 * @category Router
 */
export type RouterGroupAddMethodsResult =
	| {readonly ok: true}
	| {
			readonly ok: false;
			readonly method: RouterMethod | null;
			readonly code: RouterAddErrorCode | 'route-methods-empty' | 'route-methods-invalid';
	  };
