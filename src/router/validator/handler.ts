import type {RouterValidatorContext} from './context';

/**
 * The handler of a validated route. The request stays a standard `Request`;
 * everything else is in `ctx`. With a request schema the body has already
 * been read, so the handler takes its data from `ctx.input`.
 *
 * Spec: `_specs/router-validation-main.md`.
 *
 * @category Router
 */
export type RouterValidatorHandler<TEnv, TRequest = unknown> = (
	req: Request,
	ctx: RouterValidatorContext<TEnv, TRequest>
) => Promise<Response>;
