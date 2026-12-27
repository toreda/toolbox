import type {RouterAddErrorCode} from '../../../add/error/code';

/**
 * Result of `RouterVersionedGroup.add`. Never a throw.
 *
 * - `route-version-invalid`: `since` is not a version with whole numbers
 *   in range.
 * - `route-version-unserved`: the group does not serve `since`: its major
 *   is not served, or its minor is above the group's minor for that major.
 * - `route-version-duplicate`: the route already has a handler for exactly
 *   this version.
 * - Any `RouterAddErrorCode`, from the first registration of the route.
 *
 * @category Router
 */
export type RouterVersionedGroupAddResult =
	| {readonly ok: true}
	| {
			readonly ok: false;
			readonly code: RouterAddErrorCode | 'route-version-invalid' | 'route-version-unserved' | 'route-version-duplicate';
	  };
