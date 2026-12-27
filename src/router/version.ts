/**
 * A route version, `v<major>.<minor>`. The major changes on a breaking
 * change; a minor only adds.
 *
 * Spec: `_specs/router-dispatch-main.md` (Versioned Groups).
 *
 * @category Router
 */
export interface RouterVersion {
	readonly major: number;
	readonly minor: number;
}
