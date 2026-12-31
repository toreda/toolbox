import type {RouterValidatorField} from './field';

/**
 * A schema written inline in a route's definition. It describes one JSON
 * object: its fields, and the nested object types those fields may name.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export interface RouterValidatorSchema {
	/** The object's fields. Must not be empty. */
	readonly fields: readonly RouterValidatorField[];
	/**
	 * Nested object types, by type id. A field refers to one by using its
	 * id as a type, such as `types: ['address']` or `types: ['address[]']`.
	 */
	readonly children?: Readonly<Record<string, RouterValidatorSchema>>;
}
