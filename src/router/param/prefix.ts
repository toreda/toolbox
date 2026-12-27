/**
 * Marks a pattern segment as a `:name` parameter. The one definition shared
 * by `routerPathSplit`, which validates the name after it, and `Router`,
 * which reads the name out of a split pattern.
 *
 * Spec: `_specs/router-matching-main.md`.
 *
 * @category Router
 */
export const routerParamPrefix = ':';
