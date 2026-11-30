import {apiJsonBody} from '../../../src/api/json/body';

function post(body?: string, headers?: Record<string, string>): Request {
	return new Request('https://api.test/x', {method: 'POST', body, headers});
}

describe('apiJsonBody', () => {
	it('reads a JSON object', async () => {
		expect(await apiJsonBody(post('{"a":1,"b":"two"}'), 100)).toEqual({ok: true, value: {a: 1, b: 'two'}});
	});

	it.each([undefined, '', '   \n'])('reads an empty body %p as an empty object', async (body) => {
		expect(await apiJsonBody(post(body), 100)).toEqual({ok: true, value: {}});
	});

	it.each(['{not json', 'undefined', '{"a":}'])('rejects the invalid JSON %j', async (body) => {
		expect(await apiJsonBody(post(body), 100)).toEqual({ok: false, code: 'body_not_json'});
	});

	it.each(['[1,2]', '"text"', '5', 'null', 'true'])('rejects the non-object JSON %j', async (body) => {
		expect(await apiJsonBody(post(body), 100)).toEqual({ok: false, code: 'body_not_object'});
	});

	it('rejects a body longer than the limit', async () => {
		expect(await apiJsonBody(post(JSON.stringify({a: 'x'.repeat(200)})), 100)).toEqual({
			ok: false,
			code: 'body_too_large'
		});
	});

	it('accepts a body exactly at the limit', async () => {
		const body = JSON.stringify({a: 'x'.repeat(92)});

		expect(body).toHaveLength(100);
		expect((await apiJsonBody(post(body), 100)).ok).toBe(true);
	});

	it('rejects on the declared length without reading the body', async () => {
		const req = post('{}', {'content-length': '5000'});
		const text = jest.spyOn(req, 'text');

		expect(await apiJsonBody(req, 100)).toEqual({ok: false, code: 'body_too_large'});
		expect(text).not.toHaveBeenCalled();
	});

	it('returns body_not_json when the body cannot be read', async () => {
		const req = post('{}');
		await req.text();

		expect(await apiJsonBody(req, 100)).toEqual({ok: false, code: 'body_not_json'});
	});
});
