import type {RouterPreflight} from '../preflight';
import type {RouterDispatcherOutcomes} from './outcomes';

/**
 * Constructor input for `RouterDispatcher`.
 *
 * @category Router
 */
export interface RouterDispatcherInit<TEnv> {
	readonly outcomes: RouterDispatcherOutcomes<TEnv>;
	/** Runs before matching. Omit to match every request. */
	readonly preflight?: RouterPreflight<TEnv>;
}
