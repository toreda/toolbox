import type {SchemaData, SchemaFieldData} from '@toreda/verify';

/**
 * One field of an inline schema: verify's own field definition (`name`,
 * `types`, optional `defaultValue` and `rules`), passed to verify unchanged.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export type RouterValidatorField = SchemaFieldData<SchemaData<unknown>>;
