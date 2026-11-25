/**
 * Why a request path was rejected before any route was compared. One code
 * per cause.
 *
 * @category Router
 */
export type RouterPathErrorCode = 'path-malformed' | 'path-too-long' | 'path-too-many-segments' | 'path-bad-segment';
