/**
 * Optional hook `RouterDispatcher` runs before matching. A `Response` ends
 * the request; `undefined` lets it continue to matching. Used to answer
 * every `OPTIONS` request without registering `OPTIONS` routes.
 *
 * Spec: `_specs/router-dispatch-main.md`.
 *
 * @category Router
 */
export type RouterPreflight<TEnv> = (
	req: Request,
	env: TEnv
) => Response | undefined | Promise<Response | undefined>;
