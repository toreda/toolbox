import {ApiResponder} from '../../src/api/responder';

describe('ApiResponder', () => {
	let responder: ApiResponder;

	beforeEach(() => {
		responder = new ApiResponder();
	});

	describe('respond', () => {
		it('sends an object body as JSON', async () => {
			const res = responder.respond(200, {body: {a: 1}});

			expect(res.status).toBe(200);
			expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
			expect(await res.json()).toEqual({a: 1});
		});

		it('sends a string body as is, with no JSON content type', async () => {
			const res = responder.respond(200, {body: 'plain'});

			expect(res.headers.get('Content-Type')).not.toContain('application/json');
			expect(await res.text()).toBe('plain');
		});

		it('sends a byte body as is, as an octet stream, copied from its source', async () => {
			const source = new Uint8Array([1, 2, 255]);
			const res = responder.respond(200, {body: source});
			source[0] = 9;

			expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
			expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 255]));
		});

		it('sends no body when none is given', async () => {
			const res = responder.respond(404);

			expect(res.status).toBe(404);
			expect(await res.text()).toBe('');
		});

		it.each([204, 205, 304])('drops the body for status %i', (status) => {
			const res = responder.respond(status, {body: {a: 1}});

			expect(res.status).toBe(status);
			expect(res.body).toBeNull();
		});

		it('sets and exposes the error headers', () => {
			const res = responder.respond(400, {errorCode: 'bad_thing', errorMsg: 'The thing is bad.'});

			expect(res.headers.get('x-error-code')).toBe('bad_thing');
			expect(res.headers.get('x-error-msg')).toBe('The thing is bad.');
			expect(res.headers.get('Access-Control-Expose-Headers')).toBe('x-error-code, x-error-msg');
		});

		it('sets no error headers on a response without an error', () => {
			const res = responder.respond(200);

			expect(res.headers.get('x-error-code')).toBeNull();
			expect(res.headers.get('Access-Control-Expose-Headers')).toBeNull();
		});

		it('sets the status text', () => {
			expect(responder.respond(200, {statusText: 'Fine'}).statusText).toBe('Fine');
		});
	});

	describe('init', () => {
		it('uses the configured error header names', () => {
			const custom = new ApiResponder({errorCodeHeader: 'x-app-error-code', errorMsgHeader: 'x-app-error-msg'});

			const res = custom.badRequest({errorCode: 'bad_thing', errorMsg: 'msg'});

			expect(res.headers.get('x-app-error-code')).toBe('bad_thing');
			expect(res.headers.get('x-app-error-msg')).toBe('msg');
			expect(res.headers.get('x-error-code')).toBeNull();
			expect(res.headers.get('Access-Control-Expose-Headers')).toBe('x-app-error-code, x-app-error-msg');
		});

		it('sets the default headers on every response', () => {
			const custom = new ApiResponder({defaultHeaders: {'Cache-Control': 'no-store'}});

			expect(custom.success().headers.get('Cache-Control')).toBe('no-store');
			expect(custom.notFound().headers.get('Cache-Control')).toBe('no-store');
		});

		it('lets per-response headers override the defaults', () => {
			const custom = new ApiResponder({defaultHeaders: {'Cache-Control': 'no-store'}});

			const res = custom.success({headers: {'Cache-Control': 'private', 'x-extra': '1'}});

			expect(res.headers.get('Cache-Control')).toBe('private');
			expect(res.headers.get('x-extra')).toBe('1');
		});

		it('is not changed by later edits to the init headers object', () => {
			const defaults: Record<string, string> = {'Cache-Control': 'no-store'};
			const custom = new ApiResponder({defaultHeaders: defaults});

			defaults['Cache-Control'] = 'public';

			expect(custom.success().headers.get('Cache-Control')).toBe('no-store');
		});
	});

	describe('errorCodeOf', () => {
		it('reads the error code of a response it built', () => {
			expect(responder.errorCodeOf(responder.serverInternal({errorCode: 'boom'}))).toBe('boom');
		});

		it('returns null when the response has no error code', () => {
			expect(responder.errorCodeOf(responder.success())).toBeNull();
		});
	});

	describe('status helpers', () => {
		const cases: [keyof ApiResponder, number][] = [
			['success', 200],
			['created', 201],
			['noContent', 204],
			['badRequest', 400],
			['unauthorized', 401],
			['forbidden', 403],
			['notFound', 404],
			['methodNotAllowed', 405],
			['conflict', 409],
			['unprocessable', 422],
			['tooManyRequests', 429],
			['serverInternal', 500],
			['serviceUnavailable', 503]
		];

		it.each(cases)('%s answers with %i', (name, status) => {
			const method = responder[name] as (args?: {errorCode?: string}) => Response;

			const res = method.call(responder, {errorCode: 'code'});

			expect(res.status).toBe(status);
			expect(res.headers.get('x-error-code')).toBe('code');
		});
	});
});
