/**
 * Spec: `_specs/router-validation-main.md` is the authoritative definition
 * of the behavior of this validator. Functional divergence from it is a
 * defect in this file, not the spec. If this file fundamentally changes
 * shape or function, update the spec in the same change.
 */

import type {LogLike} from '@toreda/shared-types';
import {Schema, type SchemaData, builtinTypes, schemaFieldValueType} from '@toreda/verify';
import type {RouterContext} from './context';
import type {RouterHandler} from './handler';
import type {RouterValidatorContext} from './validator/context';
import {RouterValidatorDefaults} from './validator/defaults';
import type {RouterValidatorFailure} from './validator/failure';
import type {RouterValidatorField} from './validator/field';
import type {RouterValidatorHandler} from './validator/handler';
import type {RouterValidatorInit} from './validator/init';
import type {RouterValidatorOutcomes} from './validator/outcomes';
import type {RouterValidatorRoute} from './validator/route';
import type {RouterValidatorRouteErrorCode} from './validator/route/error/code';
import type {RouterValidatorRouteResult} from './validator/route/result';

/** Lowest and highest status a response schema applies to. */
const STATUS_CHECKED_MIN = 200;
const STATUS_CHECKED_MAX = 299;

/** Marks an array type in a field's type string, e.g. `string[]`. */
const ARRAY_SUFFIX = '[]';
/** Marks an optional type in a field's type string, e.g. `string?`. */
const OPTIONAL_SUFFIX = '?';

/** Type ids that match the absence of a value, not a value. */
const TYPE_NULL = 'null';
const TYPE_UNDEFINED = 'undefined';

/** Every type id verify checks itself. A child schema may not take one of these as its id. */
const BUILTIN_TYPES: ReadonlySet<string> = new Set<string>(builtinTypes());

type VerifySchema = Schema<unknown, SchemaData<unknown>, unknown>;

type Side = 'request' | 'response';

/** The failure code endings both sides share. */
type FailureKind =
	| 'body-missing'
	| 'body-unreadable'
	| 'json-malformed'
	| 'not-object'
	| 'key-undeclared'
	| 'array-mismatch'
	| 'schema-mismatch';

/** What the validator itself checks about one declared field, before verify runs. */
interface CompiledField {
	/** At least one of the field's types is an array type. */
	readonly arrays: boolean;
	/** At least one of the field's types is a single value, `null` and `undefined` aside. */
	readonly singles: boolean;
	/** The child schemas the field's types name. */
	readonly children: readonly CompiledSchema[];
}

/** One inline schema, built once: the verify schema and the validator's own field table. */
interface CompiledSchema {
	readonly schema: VerifySchema;
	readonly fields: ReadonlyMap<string, CompiledField>;
}

/** A check the validator makes itself failed at `path`. */
interface ShapeFailure {
	readonly kind: 'key-undeclared' | 'array-mismatch';
	readonly path: string;
}

type BodyResult =
	| {readonly ok: true; readonly bytes: Uint8Array}
	| {readonly ok: false; readonly kind: FailureKind | 'too-large'};

type CheckResult =
	| {readonly ok: true; readonly data: unknown}
	| {readonly ok: false; readonly kind: FailureKind; readonly detail: string | null};

/** A request body past the size limit. Only a request has this failure. */
interface TooLarge {
	readonly ok: false;
	readonly kind: 'too-large';
	readonly detail: null;
}

type RequestResult = CheckResult | TooLarge;

/**
 * Builds a request schema and a response schema for a route from inline
 * definitions, and wraps the route's handler so that a request that does
 * not match never reaches it and a response that does not match is never
 * sent. Schemas and verification are `@toreda/verify`'s.
 *
 * Created once per project. It holds no routes: `route` returns an ordinary
 * `RouterHandler` to register on a `RouterDispatcher` or a group. Every
 * refusal is answered by the caller's outcome handlers; no response body is
 * built here.
 *
 * @category Router
 */
export class RouterValidator<TEnv> {
	private readonly outcomes: RouterValidatorOutcomes<TEnv>;
	private readonly log: LogLike | null;
	private readonly maxRequestBytes: number;

	/**
	 * Never throws. A missing logger is reported by every `route` call as
	 * `route-log-invalid`, so the mistake is found at startup.
	 */
	constructor(init: RouterValidatorInit<TEnv>) {
		const safe: Partial<RouterValidatorInit<TEnv>> = RouterValidator.isRecord(init) ? init : {};

		// A missing `outcomes` is left as it is: the first refusal then throws
		// inside the wrapped handler, which the dispatcher reports.
		this.outcomes = safe.outcomes as RouterValidatorOutcomes<TEnv>;
		this.log = RouterValidator.isRecord(safe.log) ? safe.log : null;

		const max = safe.maxRequestBytes;
		this.maxRequestBytes =
			typeof max === 'number' && Number.isInteger(max) && max > 0 ? max : RouterValidatorDefaults.maxRequestBytes;
	}

	/**
	 * Builds the route's schemas and returns the handler to register in
	 * place of `handler`. The definition is read now and never again.
	 * Refusals are result values; never throws.
	 *
	 * @constraint `definition.request` and `definition.response` must each be
	 * a schema or `null`. A missing side is refused as `route-schema-missing`:
	 * it is never read as an opt-out.
	 */
	public route<TRequest = unknown>(
		definition: RouterValidatorRoute,
		handler: RouterValidatorHandler<TEnv, TRequest>
	): RouterValidatorRouteResult<TEnv> {
		const log = this.log;
		if (log === null) {
			return {ok: false, code: 'route-log-invalid'};
		}

		if (!RouterValidator.isRecord(definition)) {
			return {ok: false, code: 'route-definition-invalid'};
		}

		const name = definition.name;
		if (typeof name !== 'string' || name === '') {
			return {ok: false, code: 'route-name-invalid'};
		}

		if (definition.request === undefined || definition.response === undefined) {
			return {ok: false, code: 'route-schema-missing'};
		}

		const request = RouterValidator.compileSide(definition.request, `${name}.request`, log);
		if (typeof request === 'string') {
			return {ok: false, code: request};
		}

		const response = RouterValidator.compileSide(definition.response, `${name}.response`, log);
		if (typeof response === 'string') {
			return {ok: false, code: response};
		}

		if (typeof handler !== 'function') {
			return {ok: false, code: 'route-handler-invalid'};
		}

		const wrapped: RouterHandler<TEnv> = async (req, env, route) => {
			let input: unknown = null;

			if (request !== null) {
				const checked = await this.checkRequest(req, request, log);
				if (!checked.ok) {
					return this.outcomes.requestInvalid(
						req,
						RouterValidator.context(env, log, route, null),
						RouterValidator.failure('request', checked.kind, name, checked.detail)
					);
				}

				input = checked.data;
			}

			const ctx = RouterValidator.context(env, log, route, input);
			const answer: unknown = await handler(req, ctx as RouterValidatorContext<TEnv, TRequest>);

			// Anything but a `Response` goes back as it is, so the dispatcher
			// reports it as `handler-bad-return`.
			if (
				response === null ||
				!(answer instanceof Response) ||
				answer.status < STATUS_CHECKED_MIN ||
				answer.status > STATUS_CHECKED_MAX
			) {
				return answer as Response;
			}

			const checked = await RouterValidator.checkResponse(answer, response, log);
			if (!checked.ok) {
				return this.outcomes.responseInvalid(
					req,
					ctx,
					RouterValidator.failure('response', checked.kind, name, checked.detail)
				);
			}

			return answer;
		};

		return {ok: true, handler: wrapped};
	}

	/** Reads the request body within the size limit, then checks it against the request schema. */
	private async checkRequest(req: Request, built: CompiledSchema, log: LogLike): Promise<RequestResult> {
		const body = await RouterValidator.readRequest(req, this.maxRequestBytes);
		if (!body.ok) {
			return {ok: false, kind: body.kind, detail: null};
		}

		return RouterValidator.check(body.bytes, built, log);
	}

	/**
	 * The request body's bytes. A `Content-Length` above the limit is refused
	 * before any byte is read; otherwise reading stops as soon as the limit
	 * is passed, whatever the headers say.
	 */
	private static async readRequest(req: Request, max: number): Promise<BodyResult> {
		if (req.bodyUsed) {
			return {ok: false, kind: 'body-unreadable'};
		}

		const stream = req.body;
		if (stream === null) {
			return {ok: false, kind: 'body-missing'};
		}

		const declared = req.headers.get('content-length');
		if (declared !== null && /^\d+$/.test(declared) && Number(declared) > max) {
			return {ok: false, kind: 'too-large'};
		}

		const chunks: Uint8Array[] = [];
		let total = 0;

		try {
			const reader = stream.getReader();
			for (;;) {
				const {done, value} = await reader.read();
				if (done) {
					break;
				}

				total += value.byteLength;
				if (total > max) {
					// Best effort: the refusal does not depend on the cancel.
					void reader.cancel().catch(() => undefined);
					return {ok: false, kind: 'too-large'};
				}

				chunks.push(value);
			}
		} catch {
			return {ok: false, kind: 'body-unreadable'};
		}

		if (total === 0) {
			return {ok: false, kind: 'body-missing'};
		}

		const bytes = new Uint8Array(total);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.byteLength;
		}

		return {ok: true, bytes};
	}

	/** Checks a 2xx response's body against the response schema. Reads a clone: the response itself is untouched. */
	private static async checkResponse(
		res: Response,
		built: CompiledSchema,
		log: LogLike
	): Promise<CheckResult> {
		if (res.bodyUsed) {
			return {ok: false, kind: 'body-unreadable', detail: null};
		}

		if (res.body === null) {
			return {ok: false, kind: 'body-missing', detail: null};
		}

		let bytes: Uint8Array;
		try {
			bytes = new Uint8Array(await res.clone().arrayBuffer());
		} catch {
			return {ok: false, kind: 'body-unreadable', detail: null};
		}

		if (bytes.byteLength === 0) {
			return {ok: false, kind: 'body-missing', detail: null};
		}

		return RouterValidator.check(bytes, built, log);
	}

	/**
	 * Checks one body, in order: valid UTF-8 JSON, an object, no undeclared
	 * key and no array mismatch, then verify. On success `data` holds the
	 * declared fields and nothing else.
	 */
	private static async check(bytes: Uint8Array, built: CompiledSchema, log: LogLike): Promise<CheckResult> {
		let parsed: unknown;
		try {
			parsed = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
		} catch {
			return {ok: false, kind: 'json-malformed', detail: null};
		}

		if (!RouterValidator.isRecord(parsed)) {
			return {ok: false, kind: 'not-object', detail: null};
		}

		const shape = RouterValidator.shapeFailure(parsed, built, '');
		if (shape !== null) {
			return {ok: false, kind: shape.kind, detail: shape.path};
		}

		try {
			const data = parsed as SchemaData<unknown>;
			const verified = await built.schema.verifyAndTransform({data, base: log});
			if (!verified.ok()) {
				return {ok: false, kind: 'schema-mismatch', detail: verified.errorCode()};
			}

			return {ok: true, data: verified.data};
		} catch {
			// Fails closed: an error while checking is never a match.
			return {ok: false, kind: 'schema-mismatch', detail: null};
		}
	}

	/**
	 * The two checks verify does not make. It ignores a key its schema does
	 * not declare, and it ignores the array marker of a type: a `string`
	 * field accepts an array of strings and a `string[]` field a single
	 * string. Returns the first failure, or null.
	 */
	private static shapeFailure(
		data: Record<string, unknown>,
		compiled: CompiledSchema,
		prefix: string
	): ShapeFailure | null {
		for (const key of Object.keys(data)) {
			if (!compiled.fields.has(key)) {
				return {kind: 'key-undeclared', path: `${prefix}${key}`};
			}
		}

		for (const [name, field] of compiled.fields) {
			const value = Object.prototype.hasOwnProperty.call(data, name) ? data[name] : undefined;
			// Whether a missing or null value is allowed is verify's to decide.
			if (value === undefined || value === null) {
				continue;
			}

			const path = `${prefix}${name}`;
			if (Array.isArray(value)) {
				if (!field.arrays) {
					return {kind: 'array-mismatch', path};
				}

				for (let i = 0; i < value.length; i++) {
					const failure = RouterValidator.childFailure(value[i], field, `${path}.[${i}]`);
					if (failure !== null) {
						return failure;
					}
				}

				continue;
			}

			if (!field.singles) {
				return {kind: 'array-mismatch', path};
			}

			const failure = RouterValidator.childFailure(value, field, path);
			if (failure !== null) {
				return failure;
			}
		}

		return null;
	}

	/**
	 * Checks an object value against the child schemas its field names. It
	 * passes when it passes for one of them; otherwise the first child's
	 * failure is returned. A value that is not an object is left to verify.
	 */
	private static childFailure(value: unknown, field: CompiledField, path: string): ShapeFailure | null {
		if (field.children.length === 0 || !RouterValidator.isRecord(value)) {
			return null;
		}

		let first: ShapeFailure | null = null;
		for (const child of field.children) {
			const failure = RouterValidator.shapeFailure(value, child, `${path}.`);
			if (failure === null) {
				return null;
			}

			first = first ?? failure;
		}

		return first;
	}

	/** One side of a definition: null for an opt-out, the built schema, or the code that refuses it. */
	private static compileSide(
		schema: unknown,
		name: string,
		log: LogLike
	): CompiledSchema | RouterValidatorRouteErrorCode | null {
		if (schema === null) {
			return null;
		}

		return RouterValidator.compile(schema, name, log, new Set<object>());
	}

	/**
	 * Checks one inline schema and builds it, children first. Returns the
	 * built schema, or the code of the first check that failed.
	 *
	 * @param ancestors		The schemas this one is nested in, so a schema that
	 *						holds itself is refused and never recursed into.
	 */
	private static compile(
		definition: unknown,
		name: string,
		log: LogLike,
		ancestors: Set<object>
	): CompiledSchema | RouterValidatorRouteErrorCode {
		if (!RouterValidator.isRecord(definition) || ancestors.has(definition)) {
			return 'route-schema-invalid';
		}

		const fields: unknown = definition.fields;
		const children: unknown = definition.children;
		if (!Array.isArray(fields) || (children !== undefined && !RouterValidator.isRecord(children))) {
			return 'route-schema-invalid';
		}

		const copied: RouterValidatorField[] = [];
		for (const field of fields as unknown[]) {
			const copy = RouterValidator.copyField(field);
			if (copy === null) {
				return 'route-schema-invalid';
			}

			copied.push(copy);
		}

		if (copied.length === 0) {
			return 'route-schema-empty';
		}

		const names = new Set<string>();
		for (const field of copied) {
			if (names.has(field.name as string)) {
				return 'route-schema-field-duplicate';
			}

			names.add(field.name as string);
		}

		const childIds = children === undefined ? [] : Object.keys(children);
		for (const id of childIds) {
			if (id === '' || BUILTIN_TYPES.has(id) || id.endsWith(ARRAY_SUFFIX) || id.endsWith(OPTIONAL_SUFFIX)) {
				return 'route-schema-child-invalid';
			}
		}

		const compiledChildren = new Map<string, CompiledSchema>();
		ancestors.add(definition);
		for (const id of childIds) {
			const child = RouterValidator.compile((children as Record<string, unknown>)[id], `${name}.${id}`, log, ancestors);
			if (typeof child === 'string') {
				ancestors.delete(definition);
				return child;
			}

			compiledChildren.set(id, child);
		}

		ancestors.delete(definition);

		const compiledFields = new Map<string, CompiledField>();
		for (const field of copied) {
			const compiled = RouterValidator.compileField(field, compiledChildren);
			if (compiled === null) {
				return 'route-schema-type-unknown';
			}

			compiledFields.set(field.name as string, compiled);
		}

		const schemas: Record<string, VerifySchema> = {};
		for (const [id, child] of compiledChildren) {
			schemas[id] = child.schema;
		}

		try {
			const schema: VerifySchema = new Schema<unknown, SchemaData<unknown>, unknown>({
				name,
				fields: copied,
				base: log,
				custom: {schemas}
			});

			return {schema, fields: compiledFields};
		} catch {
			return 'route-schema-invalid';
		}
	}

	/**
	 * A copy of one field definition, or null when it is not an object with a
	 * non-empty string `name` and `types` that is a string or a non-empty
	 * array of strings.
	 */
	private static copyField(field: unknown): RouterValidatorField | null {
		if (!RouterValidator.isRecord(field)) {
			return null;
		}

		const name = field.name;
		if (typeof name !== 'string' || name === '') {
			return null;
		}

		const types = field.types;
		if (typeof types === 'string') {
			return {...field, name, types};
		}

		if (!Array.isArray(types) || types.length === 0 || !types.every((type) => typeof type === 'string')) {
			return null;
		}

		return {...field, name, types: (types as string[]).slice()};
	}

	/**
	 * What the validator checks about one field, or null when one of its
	 * types is neither a verify built-in type nor a child of its schema. The
	 * type string is read with verify's own parser, so a type is known here
	 * exactly when verify will know it.
	 */
	private static compileField(
		field: RouterValidatorField,
		children: ReadonlyMap<string, CompiledSchema>
	): CompiledField | null {
		const types = typeof field.types === 'string' ? [field.types] : field.types;
		const named: CompiledSchema[] = [];
		let arrays = false;
		let singles = false;

		for (const type of types) {
			const parsed = schemaFieldValueType(type);
			if (parsed === null) {
				return null;
			}

			let id: string = parsed.typeId;
			const child = children.get(id);
			if (child === undefined && !BUILTIN_TYPES.has(id)) {
				return null;
			}

			if (child !== undefined && !named.includes(child)) {
				named.push(child);
			}

			// verify keeps the array marker in the id of an optional built-in
			// array type, such as `string[]?`.
			let array = parsed.mustBeArray;
			if (id.endsWith(ARRAY_SUFFIX)) {
				array = true;
				id = id.slice(0, -ARRAY_SUFFIX.length);
			}

			if (array) {
				arrays = true;
			} else if (id !== TYPE_NULL && id !== TYPE_UNDEFINED) {
				singles = true;
			}
		}

		return {arrays, singles, children: named};
	}

	private static context<TEnv>(
		env: TEnv,
		log: LogLike,
		route: RouterContext,
		input: unknown
	): RouterValidatorContext<TEnv, never> {
		return Object.freeze({env, log, route, input}) as RouterValidatorContext<TEnv, never>;
	}

	private static failure(
		side: Side,
		kind: FailureKind | 'too-large',
		name: string,
		detail: string | null
	): RouterValidatorFailure {
		return {side, code: `${side}-${kind}` as RouterValidatorFailure['code'], name, detail};
	}

	/** True for an object that is not null and not an array. */
	private static isRecord(value: unknown): value is Record<string, unknown> {
		return typeof value === 'object' && value !== null && !Array.isArray(value);
	}
}
