import type {RouterValidatorSchema} from './schema';

/**
 * What `RouterValidator.route` is given for one route: its name and its two
 * inline schemas. Both schema keys are required. `null` opts that side out
 * of validation; a missing side is refused, never read as an opt-out.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export interface RouterValidatorRoute {
	/** Names the route in failure details, such as `friends.list`. */
	readonly name: string;
	/** Schema of the request's JSON body, or `null` to leave the request unchecked. */
	readonly request: RouterValidatorSchema | null;
	/** Schema of a 2xx response's JSON body, or `null` to leave responses unchecked. */
	readonly response: RouterValidatorSchema | null;
}
