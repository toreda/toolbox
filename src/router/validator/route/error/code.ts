/**
 * Why `RouterValidator.route` refused a route definition.
 *
 * - `route-log-invalid`: the validator was built with no logger.
 * - `route-definition-invalid`: the definition is not an object.
 * - `route-name-invalid`: `name` is not a non-empty string.
 * - `route-schema-missing`: `request` or `response` is missing or
 *   `undefined`. Opting out is written as `null`.
 * - `route-schema-invalid`: a schema, its `fields`, its `children` or one of
 *   its fields has the wrong shape.
 * - `route-schema-empty`: a schema has no fields.
 * - `route-schema-field-duplicate`: two fields of one schema share a name.
 * - `route-schema-child-invalid`: a child's type id is empty, is a verify
 *   built-in type, or ends in `[]` or `?`.
 * - `route-schema-type-unknown`: a field names a type that is neither a
 *   verify built-in type nor one of the schema's own children.
 * - `route-handler-invalid`: the handler is not a function.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export type RouterValidatorRouteErrorCode =
	| 'route-log-invalid'
	| 'route-definition-invalid'
	| 'route-name-invalid'
	| 'route-schema-missing'
	| 'route-schema-invalid'
	| 'route-schema-empty'
	| 'route-schema-field-duplicate'
	| 'route-schema-child-invalid'
	| 'route-schema-type-unknown'
	| 'route-handler-invalid';
