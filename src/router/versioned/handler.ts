import type {RouterHandler} from '../handler';
import type {RouterVersion} from '../version';

/**
 * One handler of a versioned route and the version that introduced it.
 *
 * @category Router
 */
export interface RouterVersionedHandler<TEnv> {
	readonly since: RouterVersion;
	readonly handler: RouterHandler<TEnv>;
}
