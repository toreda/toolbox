/**
 * These tests verify the behavior defined in `_specs/router-validation-main.md`,
 * the authoritative reference. A test contradicting the spec is a wrong
 * test; update the spec in the same change if the function of the
 * validator deliberately changes.
 */
import type {LogLike} from '@toreda/shared-types';
import type {RouterContext} from '../../src/router/context';
import {RouterDispatcher} from '../../src/router/dispatcher';
import type {RouterHandler} from '../../src/router/handler';
import {RouterValidator} from '../../src/router/validator';
import type {RouterValidatorContext} from '../../src/router/validator/context';
import {RouterValidatorDefaults} from '../../src/router/validator/defaults';
import type {RouterValidatorFailure} from '../../src/router/validator/failure';
import type {RouterValidatorHandler} from '../../src/router/validator/handler';
import type {RouterValidatorInit} from '../../src/router/validator/init';
import type {RouterValidatorOutcomes} from '../../src/router/validator/outcomes';
import type {RouterValidatorRoute} from '../../src/router/validator/route';
import type {RouterValidatorSchema} from '../../src/router/validator/schema';

interface TestEnv {
	readonly name: string;
}

const URL_BASE = 'https://h.test';

describe('RouterValidator', () => {
	let env: TestEnv;
	let log: {[K in keyof LogLike]: jest.Mock};
	let route: RouterContext;
	let outcomes: {[K in keyof RouterValidatorOutcomes<TestEnv>]: jest.Mock};
	let validator: RouterValidator<TestEnv>;
	let inner: jest.Mock;
	let inviteRequest: RouterValidatorSchema;
	let inviteResponse: RouterValidatorSchema;

	function post(body?: BodyInit | null, headers?: Record<string, string>): Request {
		return new Request(`${URL_BASE}/invite`, {method: 'POST', body: body ?? null, headers});
	}

	function json(value: unknown, status = 200): Response {
		return new Response(JSON.stringify(value), {status});
	}

	/** The wrapped handler of a definition that must be accepted. */
	function wrap(definition: RouterValidatorRoute, handler: RouterValidatorHandler<TestEnv> = inner): RouterHandler<TestEnv> {
		const result = validator.route(definition, handler);
		if (!result.ok) {
			throw new Error(`route refused: ${result.code}`);
		}

		return result.handler;
	}

	/** The refusal code of a definition, or null when it was accepted. */
	function codeOf(definition: unknown, ...handler: unknown[]): string | null {
		// An explicit `undefined` handler must reach `route` as `undefined`.
		const given = handler.length === 0 ? inner : handler[0];
		const result = validator.route(definition as RouterValidatorRoute, given as RouterValidatorHandler<TestEnv>);
		return result.ok ? null : result.code;
	}

	function requestFailure(): RouterValidatorFailure {
		return outcomes.requestInvalid.mock.calls[0][2] as RouterValidatorFailure;
	}

	function responseFailure(): RouterValidatorFailure {
		return outcomes.responseInvalid.mock.calls[0][2] as RouterValidatorFailure;
	}

	beforeAll(() => {
		env = {name: 'test-env'};
		route = {params: new Map(), pattern: '/invite', url: new URL(`${URL_BASE}/invite`), version: null};
		inviteRequest = {
			fields: [
				{name: 'streamId', types: 'string'},
				{name: 'note', types: ['string', 'undefined']},
				{name: 'tags', types: ['string[]', 'undefined']},
				{name: 'receiver', types: 'receiver'}
			],
			children: {
				receiver: {
					fields: [
						{name: 'id', types: 'string'},
						{name: 'type', types: 'string'}
					]
				}
			}
		};
		inviteResponse = {
			fields: [
				{name: 'inviteId', types: 'string'},
				{name: 'expiry', types: ['string', 'null']}
			]
		};
	});

	beforeEach(() => {
		log = {error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(), trace: jest.fn()};
		outcomes = {
			requestInvalid: jest.fn(() => new Response('request-invalid', {status: 400})),
			responseInvalid: jest.fn(() => new Response('response-invalid', {status: 500}))
		};
		validator = new RouterValidator<TestEnv>({outcomes, log});
		inner = jest.fn(async () => json({inviteId: 'i1', expiry: null}));
	});

	describe('Constructor', () => {
		it('does not throw when init is not an object', () => {
			expect(() => new RouterValidator<TestEnv>(undefined as unknown as RouterValidatorInit<TestEnv>)).not.toThrow();
			expect(() => new RouterValidator<TestEnv>(null as unknown as RouterValidatorInit<TestEnv>)).not.toThrow();
		});

		it.each([undefined, null, 'log', 7])('refuses every route as route-log-invalid when log is %p', (bad) => {
			const custom = new RouterValidator<TestEnv>({outcomes, log: bad as unknown as LogLike});
			expect(custom.route({name: 'ping', request: null, response: null}, inner)).toEqual({
				ok: false,
				code: 'route-log-invalid'
			});
		});

		it('declares the default request limit as 65536 bytes', () => {
			expect(RouterValidatorDefaults.maxRequestBytes).toBe(65536);
		});

		it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '10', null])(
			'uses the default request limit when maxRequestBytes is %p',
			async (bad) => {
				const custom = new RouterValidator<TestEnv>({outcomes, log, maxRequestBytes: bad as unknown as number});
				const result = custom.route({name: 'r', request: {fields: [{name: 'a', types: 'string'}]}, response: null}, inner);
				if (!result.ok) {
					throw new Error(result.code);
				}

				const body = JSON.stringify({a: 'x'.repeat(100)});
				await result.handler(post(body), env, route);
				expect(inner).toHaveBeenCalledTimes(1);
			}
		);
	});

	describe('route', () => {
		it('returns a handler for a full definition', () => {
			const result = validator.route({name: 'invite.create', request: inviteRequest, response: inviteResponse}, inner);
			expect(result.ok).toBe(true);
			expect(typeof (result as {handler: unknown}).handler).toBe('function');
		});

		it('accepts a definition that opts out of both sides', () => {
			expect(codeOf({name: 'ping', request: null, response: null})).toBeNull();
		});

		it.each([undefined, null, 'x', 7, []])('refuses definition %p as route-definition-invalid', (bad) => {
			expect(codeOf(bad)).toBe('route-definition-invalid');
		});

		it.each([undefined, null, '', 7])('refuses name %p as route-name-invalid', (bad) => {
			expect(codeOf({name: bad, request: null, response: null})).toBe('route-name-invalid');
		});

		it('refuses a missing request side as route-schema-missing', () => {
			expect(codeOf({name: 'x', response: null})).toBe('route-schema-missing');
		});

		it('refuses a missing response side as route-schema-missing', () => {
			expect(codeOf({name: 'x', request: null})).toBe('route-schema-missing');
		});

		it('refuses an undefined side as route-schema-missing', () => {
			expect(codeOf({name: 'x', request: undefined, response: null})).toBe('route-schema-missing');
		});

		it.each([
			['a schema that is a string', 'schema'],
			['a schema that is an array', []],
			['fields that is not an array', {fields: {}}],
			['a missing fields', {}],
			['children that is an array', {fields: [{name: 'a', types: 'string'}], children: []}],
			['children that is null', {fields: [{name: 'a', types: 'string'}], children: null}],
			['a field that is not an object', {fields: ['a']}],
			['a field with no name', {fields: [{types: 'string'}]}],
			['a field with an empty name', {fields: [{name: '', types: 'string'}]}],
			['a field with a number name', {fields: [{name: 7, types: 'string'}]}],
			['a field with no types', {fields: [{name: 'a'}]}],
			['a field with an empty types list', {fields: [{name: 'a', types: []}]}],
			['a field with a non-string type', {fields: [{name: 'a', types: ['string', 7]}]}],
			['a child that is null', {fields: [{name: 'a', types: 'kid'}], children: {kid: null}}]
		])('refuses %s as route-schema-invalid', (_label, schema) => {
			expect(codeOf({name: 'x', request: schema, response: null})).toBe('route-schema-invalid');
			expect(codeOf({name: 'x', request: null, response: schema})).toBe('route-schema-invalid');
		});

		it('refuses a schema that holds itself as a child, without recursing', () => {
			const loop: {fields: unknown[]; children: Record<string, unknown>} = {
				fields: [{name: 'a', types: 'kid'}],
				children: {}
			};
			loop.children.kid = loop;
			expect(codeOf({name: 'x', request: loop, response: null})).toBe('route-schema-invalid');
		});

		it('refuses an empty fields list as route-schema-empty', () => {
			expect(codeOf({name: 'x', request: {fields: []}, response: null})).toBe('route-schema-empty');
		});

		it('refuses an empty child fields list as route-schema-empty', () => {
			const schema = {fields: [{name: 'a', types: 'kid'}], children: {kid: {fields: []}}};
			expect(codeOf({name: 'x', request: schema, response: null})).toBe('route-schema-empty');
		});

		it('refuses two fields with one name as route-schema-field-duplicate', () => {
			const schema = {
				fields: [
					{name: 'a', types: 'string'},
					{name: 'a', types: 'int'}
				]
			};
			expect(codeOf({name: 'x', request: schema, response: null})).toBe('route-schema-field-duplicate');
		});

		it.each(['', 'string', 'int', 'kid[]', 'kid?'])('refuses child id %p as route-schema-child-invalid', (id) => {
			const schema = {fields: [{name: 'a', types: 'string'}], children: {[id]: {fields: [{name: 'b', types: 'string'}]}}};
			expect(codeOf({name: 'x', request: schema, response: null})).toBe('route-schema-child-invalid');
		});

		it.each(['adress', '', '   ', 'receiver'])('refuses field type %p as route-schema-type-unknown', (type) => {
			const schema = {fields: [{name: 'a', types: [type]}]};
			expect(codeOf({name: 'x', request: schema, response: null})).toBe('route-schema-type-unknown');
		});

		it('refuses a type that names a child of another schema as route-schema-type-unknown', () => {
			const schema = {
				fields: [{name: 'a', types: 'outer'}],
				children: {
					outer: {fields: [{name: 'b', types: 'inner'}]},
					inner: {fields: [{name: 'c', types: 'string'}]}
				}
			};
			expect(codeOf({name: 'x', request: schema, response: null})).toBe('route-schema-type-unknown');
		});

		it('checks the request schema before the response schema', () => {
			expect(codeOf({name: 'x', request: {fields: []}, response: 'bad'})).toBe('route-schema-empty');
		});

		it.each([undefined, null, 'handler', {}])('refuses handler %p as route-handler-invalid', (bad) => {
			expect(codeOf({name: 'x', request: null, response: null}, bad)).toBe('route-handler-invalid');
		});

		it('reads the definition once: later changes to it change nothing', async () => {
			const fields = [{name: 'a', types: ['string']}];
			const handler = wrap({name: 'x', request: {fields}, response: null});
			fields[0].types[0] = 'int';
			fields.push({name: 'b', types: ['string']});

			await handler(post(JSON.stringify({a: 'text'})), env, route);
			expect(inner).toHaveBeenCalledTimes(1);
		});

		it('never throws for a definition of any shape', () => {
			for (const bad of [undefined, null, 7, 'x', [], {}, {name: 'x', request: 7, response: 7}]) {
				expect(() => codeOf(bad)).not.toThrow();
			}
		});
	});

	describe('Implementation', () => {
		describe('handler context', () => {
			it('passes the request and a ctx holding env, log, route and the verified input', async () => {
				const handler = wrap({name: 'invite.create', request: inviteRequest, response: null});
				const req = post(JSON.stringify({streamId: 's1', receiver: {id: 'u2', type: 'user'}}));

				await handler(req, env, route);

				expect(inner).toHaveBeenCalledTimes(1);
				const [passedReq, ctx] = inner.mock.calls[0] as [Request, RouterValidatorContext<TestEnv>];
				expect(passedReq).toBe(req);
				expect(ctx.env).toBe(env);
				expect(ctx.log).toBe(log);
				expect(ctx.route).toBe(route);
				expect(ctx.input).toEqual({streamId: 's1', receiver: {id: 'u2', type: 'user'}});
				expect(inner.mock.calls[0]).toHaveLength(2);
			});

			it('passes a read-only ctx', async () => {
				const handler = wrap({name: 'ping', request: null, response: null});
				await handler(post(), env, route);
				expect(Object.isFrozen(inner.mock.calls[0][1])).toBe(true);
			});

			it('has read the body before the handler runs when there is a request schema', async () => {
				const handler = wrap({name: 'invite.create', request: inviteRequest, response: null});
				const req = post(JSON.stringify({streamId: 's1', receiver: {id: 'u2', type: 'user'}}));
				await handler(req, env, route);
				expect(req.bodyUsed).toBe(true);
			});

			it('includes optional fields that were sent and leaves out the ones that were not', async () => {
				const handler = wrap({name: 'invite.create', request: inviteRequest, response: null});
				await handler(
					post(JSON.stringify({streamId: 's1', tags: ['a', 'b'], receiver: {id: 'u2', type: 'user'}})),
					env,
					route
				);
				const ctx = inner.mock.calls[0][1] as RouterValidatorContext<TestEnv>;
				expect(ctx.input).toEqual({streamId: 's1', tags: ['a', 'b'], receiver: {id: 'u2', type: 'user'}});
			});
		});

		describe('opting out', () => {
			it('does not read the body and passes input null with request: null', async () => {
				const handler = wrap({name: 'x', request: null, response: inviteResponse});
				const req = post('not json at all');

				const res = await handler(req, env, route);

				expect(req.bodyUsed).toBe(false);
				expect((inner.mock.calls[0][1] as RouterValidatorContext<TestEnv>).input).toBeNull();
				expect(res.status).toBe(200);
			});

			it('returns the response unread and unchecked with response: null', async () => {
				const sent = new Response('plain text, not json');
				inner.mockResolvedValue(sent);
				const handler = wrap({name: 'x', request: null, response: null});

				const res = await handler(post(), env, route);

				expect(res).toBe(sent);
				expect(sent.bodyUsed).toBe(false);
				expect(outcomes.responseInvalid).not.toHaveBeenCalled();
			});
		});

		describe('request', () => {
			let handler: RouterHandler<TestEnv>;

			beforeEach(() => {
				handler = wrap({name: 'invite.create', request: inviteRequest, response: null});
			});

			it('sends the requestInvalid response and does not run the handler on a mismatch', async () => {
				const req = post(JSON.stringify({streamId: 7, receiver: {id: 'u2', type: 'user'}}));

				const res = await handler(req, env, route);

				expect(await res.text()).toBe('request-invalid');
				expect(inner).not.toHaveBeenCalled();
				expect(outcomes.requestInvalid).toHaveBeenCalledTimes(1);
				const [passedReq, ctx] = outcomes.requestInvalid.mock.calls[0] as [Request, RouterValidatorContext<TestEnv>];
				expect(passedReq).toBe(req);
				expect(ctx).toEqual({env, log, route, input: null});
				expect(ctx.env).toBe(env);
				expect(ctx.log).toBe(log);
				expect(ctx.route).toBe(route);
			});

			it('reports a wrong field type as request-schema-mismatch with a detail naming the field', async () => {
				await handler(post(JSON.stringify({streamId: 7, receiver: {id: 'u2', type: 'user'}})), env, route);
				const failure = requestFailure();
				expect(failure.side).toBe('request');
				expect(failure.code).toBe('request-schema-mismatch');
				expect(failure.name).toBe('invite.create');
				expect(failure.detail).toContain('streamId');
				expect(failure.detail).toContain('invite.create.request');
			});

			it('reports a missing required field as request-schema-mismatch', async () => {
				await handler(post(JSON.stringify({receiver: {id: 'u2', type: 'user'}})), env, route);
				expect(requestFailure().code).toBe('request-schema-mismatch');
				expect(requestFailure().detail).toContain('streamId');
			});

			it('reports a wrong type in a child object as request-schema-mismatch', async () => {
				await handler(post(JSON.stringify({streamId: 's1', receiver: {id: 9, type: 'user'}})), env, route);
				expect(requestFailure().code).toBe('request-schema-mismatch');
				expect(requestFailure().detail).toContain('receiver');
			});

			it('reports a child field that is not an object as request-schema-mismatch', async () => {
				await handler(post(JSON.stringify({streamId: 's1', receiver: 'u2'})), env, route);
				expect(requestFailure().code).toBe('request-schema-mismatch');
			});

			it('reports null for a field that does not allow it as request-schema-mismatch', async () => {
				await handler(post(JSON.stringify({streamId: null, receiver: {id: 'u2', type: 'user'}})), env, route);
				expect(requestFailure().code).toBe('request-schema-mismatch');
			});

			it('reports an undeclared top-level key as request-key-undeclared with its path', async () => {
				await handler(
					post(JSON.stringify({streamId: 's1', receiver: {id: 'u2', type: 'user'}, admin: true})),
					env,
					route
				);
				expect(requestFailure()).toEqual({
					side: 'request',
					code: 'request-key-undeclared',
					name: 'invite.create',
					detail: 'admin'
				});
				expect(inner).not.toHaveBeenCalled();
			});

			it('reports an undeclared key in a child object with its path', async () => {
				await handler(
					post(JSON.stringify({streamId: 's1', receiver: {id: 'u2', type: 'user', role: 'x'}})),
					env,
					route
				);
				expect(requestFailure().code).toBe('request-key-undeclared');
				expect(requestFailure().detail).toBe('receiver.role');
			});

			it('reports a __proto__ key as request-key-undeclared', async () => {
				await handler(
					post('{"streamId":"s1","receiver":{"id":"u2","type":"user"},"__proto__":{"admin":true}}'),
					env,
					route
				);
				expect(requestFailure().code).toBe('request-key-undeclared');
				expect(requestFailure().detail).toBe('__proto__');
			});

			it('reports an array for a single-value field as request-array-mismatch', async () => {
				await handler(post(JSON.stringify({streamId: ['s1'], receiver: {id: 'u2', type: 'user'}})), env, route);
				expect(requestFailure().code).toBe('request-array-mismatch');
				expect(requestFailure().detail).toBe('streamId');
				expect(inner).not.toHaveBeenCalled();
			});

			it('reports a single value for an array field as request-array-mismatch', async () => {
				await handler(
					post(JSON.stringify({streamId: 's1', tags: 'a', receiver: {id: 'u2', type: 'user'}})),
					env,
					route
				);
				expect(requestFailure().code).toBe('request-array-mismatch');
				expect(requestFailure().detail).toBe('tags');
			});

			it('reports an array of child objects for a single child field as request-array-mismatch', async () => {
				await handler(post(JSON.stringify({streamId: 's1', receiver: [{id: 'u2', type: 'user'}]})), env, route);
				expect(requestFailure().code).toBe('request-array-mismatch');
				expect(requestFailure().detail).toBe('receiver');
			});

			it('reports a wrong element type in an array field as request-schema-mismatch', async () => {
				await handler(
					post(JSON.stringify({streamId: 's1', tags: ['a', 2], receiver: {id: 'u2', type: 'user'}})),
					env,
					route
				);
				expect(requestFailure().code).toBe('request-schema-mismatch');
			});

			it.each([
				['an array', '[1,2]'],
				['a string', '"text"'],
				['a number', '7'],
				['a boolean', 'true'],
				['null', 'null']
			])('reports a body that is %s as request-not-object', async (_label, body) => {
				await handler(post(body), env, route);
				expect(requestFailure().code).toBe('request-not-object');
				expect(requestFailure().detail).toBeNull();
			});

			it.each(['{"streamId":', 'not json', '{streamId: 1}'])(
				'reports body %p as request-json-malformed',
				async (body) => {
					await handler(post(body), env, route);
					expect(requestFailure().code).toBe('request-json-malformed');
				}
			);

			it('reports bytes that are not valid UTF-8 as request-json-malformed', async () => {
				await handler(post(new Uint8Array([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d])), env, route);
				expect(requestFailure().code).toBe('request-json-malformed');
			});

			it('reports a request with no body as request-body-missing', async () => {
				await handler(post(), env, route);
				expect(requestFailure().code).toBe('request-body-missing');
			});

			it('reports a GET request as request-body-missing', async () => {
				await handler(new Request(`${URL_BASE}/invite`), env, route);
				expect(requestFailure().code).toBe('request-body-missing');
			});

			it('reports an empty body as request-body-missing', async () => {
				await handler(post(''), env, route);
				expect(requestFailure().code).toBe('request-body-missing');
			});

			it('reports a body that was already read as request-body-unreadable', async () => {
				const req = post(JSON.stringify({streamId: 's1', receiver: {id: 'u2', type: 'user'}}));
				await req.text();
				await handler(req, env, route);
				expect(requestFailure().code).toBe('request-body-unreadable');
			});

			it('reports a body stream that fails as request-body-unreadable', async () => {
				const stream = new ReadableStream<Uint8Array>({
					pull(controller): void {
						controller.error(new Error('stream broke'));
					}
				});
				const req = new Request(`${URL_BASE}/invite`, {method: 'POST', body: stream, duplex: 'half'} as RequestInit);
				await handler(req, env, route);
				expect(requestFailure().code).toBe('request-body-unreadable');
			});

			it('accepts a body of exactly the limit and refuses one byte more as request-too-large', async () => {
				const custom = new RouterValidator<TestEnv>({outcomes, log, maxRequestBytes: 16});
				const result = custom.route({name: 'r', request: {fields: [{name: 'a', types: 'string'}]}, response: null}, inner);
				if (!result.ok) {
					throw new Error(result.code);
				}

				// `{"a":"123456789"}` is 17 bytes; `{"a":"12345678"}` is 16.
				await result.handler(post('{"a":"12345678"}'), env, route);
				expect(inner).toHaveBeenCalledTimes(1);

				await result.handler(post('{"a":"123456789"}'), env, route);
				expect(inner).toHaveBeenCalledTimes(1);
				expect(requestFailure().code).toBe('request-too-large');
				expect(requestFailure().detail).toBeNull();
			});

			it('refuses a Content-Length above the limit before reading the body', async () => {
				const custom = new RouterValidator<TestEnv>({outcomes, log, maxRequestBytes: 16});
				const result = custom.route({name: 'r', request: {fields: [{name: 'a', types: 'string'}]}, response: null}, inner);
				if (!result.ok) {
					throw new Error(result.code);
				}

				const req = post('{"a":"1"}', {'content-length': '1000'});
				await result.handler(req, env, route);
				expect(requestFailure().code).toBe('request-too-large');
				expect(req.bodyUsed).toBe(false);
			});

			it('refuses a streamed body past the limit whatever its headers say', async () => {
				const custom = new RouterValidator<TestEnv>({outcomes, log, maxRequestBytes: 16});
				const result = custom.route({name: 'r', request: {fields: [{name: 'a', types: 'string'}]}, response: null}, inner);
				if (!result.ok) {
					throw new Error(result.code);
				}

				const chunk = new TextEncoder().encode('{"a":"12345');
				let sent = 0;
				const stream = new ReadableStream<Uint8Array>({
					pull(controller): void {
						sent++;
						controller.enqueue(chunk);
					}
				});
				const req = new Request(`${URL_BASE}/invite`, {method: 'POST', body: stream, duplex: 'half'} as RequestInit);

				await result.handler(req, env, route);

				expect(requestFailure().code).toBe('request-too-large');
				expect(sent).toBeLessThan(10);
			});

			it('does not read the Content-Type header', async () => {
				const req = post(JSON.stringify({streamId: 's1', receiver: {id: 'u2', type: 'user'}}), {
					'content-type': 'text/plain'
				});
				await handler(req, env, route);
				expect(inner).toHaveBeenCalledTimes(1);
			});

			it('never places a field value in a failure', async () => {
				await handler(post(JSON.stringify({streamId: 's1', receiver: {id: 'secret-value-9', type: 5}})), env, route);
				expect(JSON.stringify(requestFailure())).not.toContain('secret-value-9');
			});
		});

		describe('response', () => {
			let handler: RouterHandler<TestEnv>;

			beforeEach(() => {
				handler = wrap({name: 'invite.create', request: null, response: inviteResponse});
			});

			it('returns the same Response object, unread, when it matches', async () => {
				const sent = json({inviteId: 'i1', expiry: null});
				inner.mockResolvedValue(sent);

				const res = await handler(post(), env, route);

				expect(res).toBe(sent);
				expect(sent.bodyUsed).toBe(false);
				expect(await res.text()).toBe('{"inviteId":"i1","expiry":null}');
				expect(outcomes.responseInvalid).not.toHaveBeenCalled();
			});

			it.each([200, 201, 299])('checks a response with status %p', async (status) => {
				inner.mockResolvedValue(json({inviteId: 7, expiry: null}, status));
				await handler(post(), env, route);
				expect(outcomes.responseInvalid).toHaveBeenCalledTimes(1);
			});

			it.each([301, 400, 409, 500])('returns a response with status %p unchecked', async (status) => {
				const sent = json({error: 'invite_exists'}, status);
				inner.mockResolvedValue(sent);

				const res = await handler(post(), env, route);

				expect(res).toBe(sent);
				expect(sent.bodyUsed).toBe(false);
				expect(outcomes.responseInvalid).not.toHaveBeenCalled();
			});

			it('sends the responseInvalid response in place of a mismatching one', async () => {
				inner.mockResolvedValue(json({inviteId: 'i1'}));
				const req = post();

				const res = await handler(req, env, route);

				expect(await res.text()).toBe('response-invalid');
				const [passedReq, ctx] = outcomes.responseInvalid.mock.calls[0] as [Request, RouterValidatorContext<TestEnv>];
				expect(passedReq).toBe(req);
				expect(ctx).toBe(inner.mock.calls[0][1]);
				expect(responseFailure().side).toBe('response');
				expect(responseFailure().code).toBe('response-schema-mismatch');
				expect(responseFailure().name).toBe('invite.create');
				expect(responseFailure().detail).toContain('expiry');
			});

			it('passes responseInvalid the input the handler ran with', async () => {
				const both = wrap({name: 'invite.create', request: inviteRequest, response: inviteResponse});
				inner.mockResolvedValue(json({inviteId: 'i1'}));

				await both(post(JSON.stringify({streamId: 's1', receiver: {id: 'u2', type: 'user'}})), env, route);

				const ctx = outcomes.responseInvalid.mock.calls[0][1] as RouterValidatorContext<TestEnv>;
				expect(ctx.input).toEqual({streamId: 's1', receiver: {id: 'u2', type: 'user'}});
			});

			it('reports an undeclared key as response-key-undeclared with its path', async () => {
				inner.mockResolvedValue(json({inviteId: 'i1', expiry: null, secret: 'k'}));
				await handler(post(), env, route);
				expect(responseFailure()).toEqual({
					side: 'response',
					code: 'response-key-undeclared',
					name: 'invite.create',
					detail: 'secret'
				});
			});

			it('reports an array for a single-value field as response-array-mismatch', async () => {
				inner.mockResolvedValue(json({inviteId: ['i1'], expiry: null}));
				await handler(post(), env, route);
				expect(responseFailure().code).toBe('response-array-mismatch');
				expect(responseFailure().detail).toBe('inviteId');
			});

			it('reports a body that is not JSON as response-json-malformed', async () => {
				inner.mockResolvedValue(new Response('plain text'));
				await handler(post(), env, route);
				expect(responseFailure().code).toBe('response-json-malformed');
			});

			it('reports a body that is a JSON array as response-not-object', async () => {
				inner.mockResolvedValue(json([{inviteId: 'i1', expiry: null}]));
				await handler(post(), env, route);
				expect(responseFailure().code).toBe('response-not-object');
			});

			it('reports a 204 with no body as response-body-missing', async () => {
				inner.mockResolvedValue(new Response(null, {status: 204}));
				await handler(post(), env, route);
				expect(responseFailure().code).toBe('response-body-missing');
			});

			it('reports an empty body as response-body-missing', async () => {
				inner.mockResolvedValue(new Response(''));
				await handler(post(), env, route);
				expect(responseFailure().code).toBe('response-body-missing');
			});

			it('reports a body that was already read as response-body-unreadable', async () => {
				const sent = json({inviteId: 'i1', expiry: null});
				await sent.text();
				inner.mockResolvedValue(sent);
				await handler(post(), env, route);
				expect(responseFailure().code).toBe('response-body-unreadable');
			});

			it('returns a value that is not a Response as it is, unchecked', async () => {
				const value = {inviteId: 'i1', expiry: null};
				inner.mockResolvedValue(value);
				const res = await handler(post(), env, route);
				expect(res).toBe(value);
				expect(outcomes.responseInvalid).not.toHaveBeenCalled();
			});
		});

		describe('child schemas', () => {
			it('checks every element of an array of child objects', async () => {
				const handler = wrap({
					name: 'list',
					request: null,
					response: {
						fields: [{name: 'items', types: 'item[]'}],
						children: {item: {fields: [{name: 'id', types: 'string'}]}}
					}
				});

				inner.mockResolvedValue(json({items: [{id: 'a'}, {id: 'b'}]}));
				await handler(post(), env, route);
				expect(outcomes.responseInvalid).not.toHaveBeenCalled();

				inner.mockResolvedValue(json({items: [{id: 'a'}, {id: 'b', extra: 1}]}));
				await handler(post(), env, route);
				expect(responseFailure().code).toBe('response-key-undeclared');
				expect(responseFailure().detail).toBe('items.[1].extra');
			});

			it('checks a child of a child', async () => {
				const handler = wrap({
					name: 'deep',
					request: {
						fields: [{name: 'outer', types: 'outer'}],
						children: {
							outer: {
								fields: [{name: 'inner', types: 'inner'}],
								children: {inner: {fields: [{name: 'n', types: 'int'}]}}
							}
						}
					},
					response: null
				});

				await handler(post(JSON.stringify({outer: {inner: {n: 1}}})), env, route);
				expect(inner).toHaveBeenCalledTimes(1);
				expect((inner.mock.calls[0][1] as RouterValidatorContext<TestEnv>).input).toEqual({outer: {inner: {n: 1}}});

				await handler(post(JSON.stringify({outer: {inner: {n: 1, x: 2}}})), env, route);
				expect(requestFailure().detail).toBe('outer.inner.x');

				outcomes.requestInvalid.mockClear();
				await handler(post(JSON.stringify({outer: {inner: {n: 'one'}}})), env, route);
				expect(requestFailure().code).toBe('request-schema-mismatch');
			});
		});

		describe('failures', () => {
			it('does not catch a handler that throws', async () => {
				const error = new Error('handler broke');
				inner.mockRejectedValue(error);
				const handler = wrap({name: 'x', request: null, response: inviteResponse});
				await expect(handler(post(), env, route)).rejects.toBe(error);
			});

			it('does not catch an outcome handler that throws', async () => {
				const error = new Error('outcome broke');
				outcomes.requestInvalid.mockImplementation(() => {
					throw error;
				});
				const handler = wrap({name: 'x', request: inviteRequest, response: null});
				await expect(handler(post('{}'), env, route)).rejects.toBe(error);
			});

			it('treats a throw from verify as a schema mismatch with a null detail', async () => {
				log.error.mockImplementation(() => {
					throw new Error('logger broke');
				});
				const handler = wrap({name: 'x', request: inviteRequest, response: null});

				await handler(post(JSON.stringify({streamId: 7, receiver: {id: 'u2', type: 'user'}})), env, route);

				expect(inner).not.toHaveBeenCalled();
				expect(requestFailure()).toEqual({side: 'request', code: 'request-schema-mismatch', name: 'x', detail: null});
			});

			it('is reported by the dispatcher as handler-threw when the handler throws', async () => {
				const dispatchOutcomes = {
					notFound: jest.fn(() => new Response('not-found', {status: 404})),
					methodNotAllowed: jest.fn(() => new Response('method-not-allowed', {status: 405})),
					methodUnsupported: jest.fn(() => new Response('method-unsupported', {status: 405})),
					pathInvalid: jest.fn(() => new Response('path-invalid', {status: 404})),
					error: jest.fn((_req: Request, _env: TestEnv, error: {code: string}) => new Response(error.code, {status: 500}))
				};
				const dispatcher = new RouterDispatcher<TestEnv>({outcomes: dispatchOutcomes});
				inner.mockRejectedValue(new Error('handler broke'));
				dispatcher.add('POST', '/invite', wrap({name: 'x', request: null, response: null}));

				const res = await dispatcher.fetch(post(), env);

				expect(await res.text()).toBe('handler-threw');
			});
		});

		describe('logging', () => {
			it('logs nothing itself for a request and response that match', async () => {
				const handler = wrap({name: 'invite.create', request: inviteRequest, response: inviteResponse});
				await handler(post(JSON.stringify({streamId: 's1', receiver: {id: 'u2', type: 'user'}})), env, route);
				for (const fn of Object.values(log)) {
					expect(fn).not.toHaveBeenCalled();
				}
			});
		});

		describe('through a dispatcher', () => {
			it('registers on a group like any handler and answers a valid request', async () => {
				const dispatchOutcomes = {
					notFound: jest.fn(() => new Response('not-found', {status: 404})),
					methodNotAllowed: jest.fn(() => new Response('method-not-allowed', {status: 405})),
					methodUnsupported: jest.fn(() => new Response('method-unsupported', {status: 405})),
					pathInvalid: jest.fn(() => new Response('path-invalid', {status: 404})),
					error: jest.fn(() => new Response('error', {status: 500}))
				};
				const dispatcher = new RouterDispatcher<TestEnv>({outcomes: dispatchOutcomes});
				const group = dispatcher.group('/social');
				if (!group.ok) {
					throw new Error(group.code);
				}

				expect(
					group.group.add('POST', '/invite', wrap({name: 'invite.create', request: inviteRequest, response: inviteResponse}))
				).toEqual({ok: true});

				const good = await dispatcher.fetch(
					new Request(`${URL_BASE}/social/invite`, {
						method: 'POST',
						body: JSON.stringify({streamId: 's1', receiver: {id: 'u2', type: 'user'}})
					}),
					env
				);
				expect(good.status).toBe(200);
				const ctx = inner.mock.calls[0][1] as RouterValidatorContext<TestEnv>;
				expect(ctx.route.pattern).toBe('/social/invite');
				expect(ctx.route.url.pathname).toBe('/social/invite');

				const bad = await dispatcher.fetch(new Request(`${URL_BASE}/social/invite`, {method: 'POST', body: '{}'}), env);
				expect(bad.status).toBe(400);
				expect(dispatchOutcomes.error).not.toHaveBeenCalled();
			});
		});
	});
});
