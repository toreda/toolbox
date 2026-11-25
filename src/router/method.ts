/**
 * HTTP methods the router accepts, uppercase. Any other method never
 * matches a route.
 *
 * @category Router
 */
export const routerMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;

/** @category Router */
export type RouterMethod = (typeof routerMethods)[number];
