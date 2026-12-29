import type {ApiResponderInit} from './responder/init';
import type {ApiResponseArgs} from './response/args';

/** Statuses that must not carry a body. */
const NULL_BODY_STATUSES: readonly number[] = [204, 205, 304];

/**
 * Builds every response an API returns, so all of them share one shape.
 * One method per status an API commonly answers with, plus `respond` for
 * any other.
 *
 * An error is reported by its HTTP status and by a machine-readable error
 * code in a response header. The header is listed in
 * `Access-Control-Expose-Headers` so a browser can read it cross-origin.
 * Callers decide what to do from the code, never from the message.
 *
 * Uses only `Response` and `Headers`, which `WebWorker`, `Node` and
 * `Browser` environments all provide.
 *
 * @category API
 */
export class ApiResponder {
	public readonly errorCodeHeader: string;
	public readonly errorMsgHeader: string;
	private readonly defaultHeaders: Readonly<Record<string, string>>;

	constructor(init?: ApiResponderInit) {
		this.errorCodeHeader = typeof init?.errorCodeHeader === 'string' ? init.errorCodeHeader : 'x-error-code';
		this.errorMsgHeader = typeof init?.errorMsgHeader === 'string' ? init.errorMsgHeader : 'x-error-msg';
		this.defaultHeaders = init?.defaultHeaders ? {...init.defaultHeaders} : {};
	}

	/**
	 * Builds a response with any status.
	 */
	public respond(status: number, args: ApiResponseArgs = {}): Response {
		const headers = new Headers(this.defaultHeaders);

		let body: string | Uint8Array<ArrayBuffer> | null = null;
		if (!NULL_BODY_STATUSES.includes(status)) {
			if (typeof args.body === 'string') {
				body = args.body;
			} else if (args.body instanceof Uint8Array) {
				// Copied, so the response never shares a buffer the caller may reuse
				// (a pooled `ByteWriter`), and never a `SharedArrayBuffer`.
				body = new Uint8Array(args.body);
				headers.set('Content-Type', 'application/octet-stream');
			} else if (typeof args.body === 'object' && args.body !== null) {
				body = JSON.stringify(args.body);
				headers.set('Content-Type', 'application/json; charset=utf-8');
			}
		}

		const exposed: string[] = [];

		if (typeof args.errorCode === 'string') {
			headers.set(this.errorCodeHeader, args.errorCode);
			exposed.push(this.errorCodeHeader);
		}

		if (typeof args.errorMsg === 'string') {
			headers.set(this.errorMsgHeader, args.errorMsg);
			exposed.push(this.errorMsgHeader);
		}

		if (exposed.length > 0) {
			headers.set('Access-Control-Expose-Headers', exposed.join(', '));
		}

		if (args.headers) {
			for (const [key, value] of Object.entries(args.headers)) {
				headers.set(key, value);
			}
		}

		return new Response(body, {status, statusText: args.statusText, headers});
	}

	/**
	 * Reads the error code from a response this responder built. `null` when
	 * the response carries none.
	 */
	public errorCodeOf(res: Response): string | null {
		return res.headers.get(this.errorCodeHeader);
	}

	/** 200: request succeeded. */
	public success(args?: ApiResponseArgs): Response {
		return this.respond(200, args);
	}

	/** 201: the resource targeted by the request was created. */
	public created(args?: ApiResponseArgs): Response {
		return this.respond(201, args);
	}

	/** 204: request succeeded and there is no body to return. */
	public noContent(args?: ApiResponseArgs): Response {
		return this.respond(204, args);
	}

	/** 400: the request can't be processed as submitted. */
	public badRequest(args?: ApiResponseArgs): Response {
		return this.respond(400, args);
	}

	/** 401: the request carries no verified identity. */
	public unauthorized(args?: ApiResponseArgs): Response {
		return this.respond(401, args);
	}

	/** 403: the identity is verified but may not perform the action. */
	public forbidden(args?: ApiResponseArgs): Response {
		return this.respond(403, args);
	}

	/** 404: no route or resource matches the request. */
	public notFound(args?: ApiResponseArgs): Response {
		return this.respond(404, args);
	}

	/** 405: the path exists, but not under the request's method. */
	public methodNotAllowed(args?: ApiResponseArgs): Response {
		return this.respond(405, args);
	}

	/** 409: the request conflicts with the current state of the resource. */
	public conflict(args?: ApiResponseArgs): Response {
		return this.respond(409, args);
	}

	/** 422: the request is well formed but a value in it fails validation. */
	public unprocessable(args?: ApiResponseArgs): Response {
		return this.respond(422, args);
	}

	/** 429: the caller exceeded a rate limit. */
	public tooManyRequests(args?: ApiResponseArgs): Response {
		return this.respond(429, args);
	}

	/** 500: the server failed while handling the request. */
	public serverInternal(args?: ApiResponseArgs): Response {
		return this.respond(500, args);
	}

	/** 503: the server isn't able to handle requests right now. */
	public serviceUnavailable(args?: ApiResponseArgs): Response {
		return this.respond(503, args);
	}
}
