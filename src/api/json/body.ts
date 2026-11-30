import type {ApiJsonBodyResult} from './body/result';

/**
 * Reads a request body that must be a JSON object. An empty body is read as
 * an empty object. Never throws.
 *
 * The body is hostile input: the caller still validates every field it
 * reads, and never spreads or passes on the returned object whole.
 *
 * @param req
 * @param maxChars		Longest body accepted. The declared `Content-Length`
 *						is checked before the body is read, then the text read.
 *
 * @category API
 */
export async function apiJsonBody(req: Request, maxChars: number): Promise<ApiJsonBodyResult> {
	const declared = Number(req.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > maxChars) {
		return {ok: false, code: 'body_too_large'};
	}

	let text: string;
	try {
		text = await req.text();
	} catch {
		return {ok: false, code: 'body_not_json'};
	}

	if (text.length > maxChars) {
		return {ok: false, code: 'body_too_large'};
	}

	if (text.trim().length === 0) {
		return {ok: true, value: {}};
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return {ok: false, code: 'body_not_json'};
	}

	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		return {ok: false, code: 'body_not_object'};
	}

	return {ok: true, value: parsed as Record<string, unknown>};
}
