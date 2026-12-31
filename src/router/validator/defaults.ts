/**
 * Declared limits of `RouterValidator`.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export const RouterValidatorDefaults = {
	/** Longest request body read for a route with a request schema, in bytes. */
	maxRequestBytes: 65536
} as const;
