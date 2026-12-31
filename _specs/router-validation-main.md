# Router Validation — Main Spec

Root spec for the `router` domain, `validation` feature. Defines the required behavior of `RouterValidator` and its supporting types: a per-route helper that builds a request schema and a response schema from inline definitions, and refuses any request or response that does not match. Dispatch is defined in `router-dispatch-main.md`; this spec builds on it and does not restate it.

> **This document is authoritative.** Any validator functionality that functionally diverges from this spec is incorrect and out of spec — the code is wrong, not the spec, unless the spec is deliberately revised. If the validator source files fundamentally change shape or function, this spec must be updated in the same change.

## Scope & Files

| Role | File |
| --- | --- |
| Validator implementation | `src/router/validator.ts` (`RouterValidator`) |
| Constructor input | `src/router/validator/init.ts` (`RouterValidatorInit`) |
| Declared limits | `src/router/validator/defaults.ts` (`RouterValidatorDefaults`) |
| Outcome handlers | `src/router/validator/outcomes.ts` (`RouterValidatorOutcomes`) |
| Per-route definition | `src/router/validator/route.ts` (`RouterValidatorRoute`) |
| Inline schema | `src/router/validator/schema.ts` (`RouterValidatorSchema`), `src/router/validator/field.ts` (`RouterValidatorField`) |
| Validated handler | `src/router/validator/handler.ts` (`RouterValidatorHandler`) |
| Handler context | `src/router/validator/context.ts` (`RouterValidatorContext`) |
| Registration result | `src/router/validator/route/result.ts` (`RouterValidatorRouteResult`), `src/router/validator/route/error/code.ts` (`RouterValidatorRouteErrorCode`) |
| Failure report | `src/router/validator/failure.ts` (`RouterValidatorFailure`), `src/router/validator/failure/code.ts` (`RouterValidatorFailureCode`) |
| Tests | `tests/router/validator.spec.ts` |
| Public exports | `src/index.ts` |

## Dependency

`RouterValidator` uses `@toreda/verify` for schemas and verification. toolbox is an internal package of reusable Toreda tools, not a public release (Owner, 2026-12-30), so it may depend on another Toreda package where that avoids writing the same code twice.

- `@toreda/verify` is a dependency of toolbox, with that package's own peers. The validator is exported from `src/index.ts` like every other router type.
- Only the files under `src/router/validator` import `@toreda/verify`. `Router`, `RouterDispatcher` and the groups do not import it or any validator file, and their own specs still hold: they are dependency-free.
- The validator writes no schema logic of its own where verify has it: field types, optional and nullable fields, arrays, child schemas and rules are verify's, with verify's meaning. This spec defines only what the validator adds around them.
- It stays safe in `WebWorker`, `Node` and `Browser` environments, and uses only the standard `Request`, `Response` and stream globals beside verify.
- It holds nothing project-specific: the environment type, the logger, the outcome responses and every schema come from the caller.

## Core Contract

- `RouterValidator<TEnv>` is created once per project with the outcome handlers that answer a refused request or response. It holds no routes.
- `validator.route(definition, handler)` builds the route's schemas and returns a `RouterHandler<TEnv>` that wraps `handler`. The returned handler is registered like any other: `dispatcher.add`, `group.add`, `group.addMethods`, or a versioned group's `add`. The dispatcher is unchanged and does not know a route is validated.
- **Schemas are inline.** A route's request and response schemas are written in its definition, beside the route. No schema class and no file per schema is needed, and none is created.
- **Schemas are built once**, when `route` is called. No schema is built while a request is answered. The definition is read at that time only: changing the caller's objects afterwards changes nothing.
- A request that does not match its schema never reaches the handler. A response that does not match its schema is never sent.
- The validator builds **no response body**. Every refusal is answered by an outcome handler the caller supplied.
- `route` **never throws**. Every refused definition is a result value with its own code. The caller decides whether it stops startup.
- A route that is not wrapped by `route` is not validated at all.

## Per-Route Definition

`RouterValidatorRoute`:

| Field | Value |
| --- | --- |
| `name` | A non-empty string that names the route in failure details, such as `friends.list`. The schemas are named `<name>.request` and `<name>.response`. |
| `request` | A `RouterValidatorSchema`, or `null` to opt out. |
| `response` | A `RouterValidatorSchema`, or `null` to opt out. |

### Opting out

- A route may opt out of the request schema, the response schema, or both. Each side is independent.
- Opting out is written as `null`. Both keys are required: a missing or `undefined` side is refused as `route-schema-missing`, never read as an opt-out. Leaving a side unvalidated is then a visible choice in the route's definition.
- With `request: null`, the validator does not read the request body and `ctx.input` is `null`.
- With `response: null`, the handler's response is returned as is and its body is not read.
- With both `null`, the wrapper only calls the handler.

### Inline schema

`RouterValidatorSchema`:

| Field | Value |
| --- | --- |
| `fields` | The schema's fields: a non-empty array of verify's `SchemaFieldData` (`name`, `types`, optional `defaultValue` and `rules`). Passed to verify unchanged. |
| `children` | Optional. Nested object types, by type id: each value is another `RouterValidatorSchema`. A field refers to one by using its id as a type, such as `types: ['address']` or `types: ['address[]']`. |

- A child schema is built once, as a verify `Schema`, and registered as a custom schema type of its parent. Children nest to any depth, and a child sees only its own `children`.
- A schema describes a JSON object. A body that is an array, a string, a number, a boolean or `null` at its top level never matches.
- **Undeclared keys do not match.** A key the schema does not declare, at the top level or in any child object, is a mismatch. verify ignores such keys, so the validator checks them itself against the definition, before verify runs.
- **An array matches only an array type.** verify 0.13 does not apply the `[]` marker: it accepts an array for a `string` field and a single string for a `string[]` field. The validator checks this itself, before verify runs: an array value needs at least one type that ends in `[]`, and any other value needs at least one type that does not, `null` and `undefined` aside. The elements, and whether `null` or a missing value is allowed, stay verify's to check.
- A field that names more than one child type accepts an object whose keys fit any one of them.
- An optional field is written with the `undefined` type, such as `types: ['address', 'undefined']`. verify's `?` suffix does not work on a child type, so `address?` and `address[]?` are refused at registration as `route-schema-type-unknown`.

## Registration

`route(definition, handler)` returns `{ok: true, handler}` or `{ok: false, code}` (`RouterValidatorRouteErrorCode`). The checks run in this order; the first failure is the result. Checks 4 to 8 run on the request schema, then the response schema, children included.

| Order | Code | Cause |
| --- | --- | --- |
| 0 | `route-log-invalid` | The validator was built with no logger (see Logging). |
| 1 | `route-definition-invalid` | The definition is not an object. |
| 2 | `route-name-invalid` | `name` is not a non-empty string. |
| 3 | `route-schema-missing` | `request` or `response` is missing or `undefined`. |
| 4 | `route-schema-invalid` | A schema is not an object, `fields` is not an array, `children` is given and is not an object, a field is not an object with a non-empty string `name` and `types` that is a string or a non-empty array of strings, or a schema holds itself as a child at any depth. |
| 5 | `route-schema-empty` | `fields` is empty. A route with nothing to check opts out with `null`. |
| 6 | `route-schema-field-duplicate` | Two fields of one schema share a name. |
| 7 | `route-schema-child-invalid` | A child's type id is empty, is the name of a verify built-in type, or ends in `[]` or `?`. |
| 8 | `route-schema-type-unknown` | A field names a type that is neither a verify built-in type nor one of the schema's own `children`. The type string is read with verify's own parser, so a type is known here exactly when verify knows it. |
| 9 | `route-handler-invalid` | `handler` is not a function. |

Check 8 exists so that a mistake in a definition is found at startup. Without it, verify would report the unknown type on the first request, and a caller would be blamed for the route's own error.

## Handler Signature

```
(req: Request, ctx: RouterValidatorContext<TEnv, TRequest>) => Promise<Response>
```

Every validated route's handler (`RouterValidatorHandler<TEnv, TRequest>`) takes the request and one `ctx` object. The request stays a standard `Request`; everything else the handler is given is in `ctx`. A later addition is a new field of `ctx`, never a new argument.

| Field | Value |
| --- | --- |
| `env` | The `TEnv` the dispatcher passed for this request, unchanged. |
| `log` | The validator's logger, `init.log` (see Logging). The same object for every request. |
| `route` | The dispatcher's `RouterContext` for this request, unchanged: `params`, `pattern`, `url`, `version` (`router-dispatch-main.md`, Handler Signature). |
| `input` | The verified request body: a plain object that holds the declared fields and nothing else. `null` when the route opted out of the request schema. |

- One `ctx` is built per request by the wrapped handler. Its fields are read-only.
- `TRequest` is supplied by the caller: `validator.route<TRequest>(...)`. The validator does not derive a type from the schema, so the type and the schema must be kept the same by the route's author.
- With a request schema, the validator has read the body: `req.bodyUsed` is true in the handler, and the handler takes its data from `ctx.input`. The request is not cloned.
- Gates are not changed by this spec. A gate keeps the dispatcher's signature, `(req, env, route)`, and runs before the wrapped handler, so it runs before any validation.

## Order of Steps

The wrapped handler runs these in order. The first step that produces a response ends the request.

| Order | Step | Result |
| --- | --- | --- |
| 1 | Request schema present: read the body, within the size limit. | Too large, unreadable or missing goes to `requestInvalid`. |
| 2 | Parse the body as JSON and check it is an object. | A failure goes to `requestInvalid`. |
| 3 | Check for undeclared keys and array mismatches, then verify against the request schema. | A mismatch goes to `requestInvalid`. |
| 4 | Run the handler with `ctx`. | The handler's return value. |
| 5 | Response schema present and the response is checked (see Response): read a clone of its body, parse it, check it and verify it. | A failure goes to `responseInvalid`. The handler's response is dropped. |
| 6 | Return the handler's response. | The same `Response` object, unchanged. |

Steps 1 to 3 are skipped with `request: null`. Step 5 is skipped with `response: null`.

### Request

- **Size.** The body may be at most `maxRequestBytes` bytes: `RouterValidatorDefaults.maxRequestBytes` (65,536) unless `init.maxRequestBytes` sets another whole number above 0. A `Content-Length` above the limit is refused before any byte is read. Otherwise the body is read as a stream and reading stops as soon as the limit is passed, so a body is never held past the limit whatever its headers say.
- **Encoding.** The bytes are decoded as UTF-8. Bytes that are not valid UTF-8 are `request-json-malformed`.
- **Content type.** The `Content-Type` header is not read. A body is judged by whether it parses. A project that requires a content type checks it in a gate.
- **Method.** The validator does not know the route's method. A request with no body, such as a `GET`, is `request-body-missing` on a route with a request schema; such a route opts out.
- Only the body is validated. Path parameters, the query string and headers are outside this spec.

### Response

- The response schema applies to a `Response` with a status from 200 to 299. Any other status is returned unchecked: a handler's own error responses have the project's error format, not the route's.
- A checked response must have a JSON object body. A status with no body, such as 204, does not match; a route that answers it opts out.
- The body is read from `response.clone()`. The handler's `Response` is returned untouched when it matches: same object, status, headers and bytes. The validator never rewrites, strips or re-serializes a body.
- There is no size limit on a response body. The handler is the project's own code.
- A return value that is not a `Response` is returned as is, unchecked, so the dispatcher reports it as `handler-bad-return`.

## Outcome Handlers

The caller supplies both handlers in `RouterValidatorOutcomes` at construction. There are no defaults.

| Outcome handler | Called when |
| --- | --- |
| `requestInvalid(req, ctx, failure)` | The request failed step 1, 2 or 3. The handler has not run. |
| `responseInvalid(req, ctx, failure)` | The handler's response failed step 5. |

Each returns a `Response` or a promise of one, which is sent in place of the handler's. `ctx` is the request's `RouterValidatorContext`, the same `env`, `log` and `route` the handler is given. For `requestInvalid`, `ctx.input` is always `null`: nothing was verified. For `responseInvalid`, it is the `input` the handler ran with.

`RouterValidatorFailure` is `{side, code, name, detail}`:

| Field | Value |
| --- | --- |
| `side` | `'request'` or `'response'`. |
| `code` | A `RouterValidatorFailureCode`. |
| `name` | The route definition's `name`. |
| `detail` | For a schema mismatch from verify, verify's error code, which names the schema, the field path and the cause. For an undeclared key or an array mismatch, the path of the first one found, such as `admin`, `receiver.role` or `items.[1].extra`. Otherwise `null`. |

| Code | Cause |
| --- | --- |
| `request-too-large` | The body is longer than `maxRequestBytes`. |
| `request-body-missing` | The request has no body, or an empty one. |
| `request-body-unreadable` | Reading the body failed or the body was already used. |
| `request-json-malformed` | The body is not valid UTF-8 or does not parse as JSON. |
| `request-not-object` | The body parsed to something other than an object. |
| `request-key-undeclared` | The body holds a key its schema does not declare. |
| `request-array-mismatch` | A field holds an array where none of its types is an array type, or a single value where every type is. |
| `request-schema-mismatch` | verify refused the body. |
| `response-body-missing` | The response has no body, or an empty one. |
| `response-body-unreadable` | Reading the cloned body failed or the body was already used. |
| `response-json-malformed` | The body is not valid UTF-8 or does not parse as JSON. |
| `response-not-object` | The body parsed to something other than an object. |
| `response-key-undeclared` | The body holds a key its schema does not declare. |
| `response-array-mismatch` | A field holds an array where none of its types is an array type, or a single value where every type is. |
| `response-schema-mismatch` | verify refused the body. |

- `detail` holds names and types, never a field's value. A request or response body is never placed in a failure.
- What each refusal returns is the project's choice. A request failure is the caller's fault and a response failure is the server's. A response failure's `detail` describes the server's own data and should not be sent to the caller.

## Failures

The wrapped handler is a `RouterHandler`, so the dispatcher's failure rules (`router-dispatch-main.md`, Failures) cover it. The validator adds no failure path of its own and no fallback response.

- A handler that throws or rejects is not caught: the dispatcher reports `handler-threw`.
- An outcome handler that throws or rejects is not caught either, and is reported as `handler-threw`. One that returns something other than a `Response` is reported as `handler-bad-return`.
- A throw from verify during a check is treated as that side's `schema-mismatch`, with `detail` null. It fails closed: an error while checking is never a match.

## Logging

verify requires a logger for every schema and every check. `init.log` is required: a `LogLike` (`@toreda/shared-types`), the shape any compatible logger meets. The validator names no logger package and creates no logger.

- **The logger is created once, by the project, during its API setup**, with the rest of that setup, and handed to the validator at construction. The validator never creates, replaces or resolves a logger while a request is answered.
- `init.log` is the one logger the validator uses: it is given to every schema when `route` builds it, passed to verify for every check, and is `ctx.log` for every handler and outcome handler.
- An `init.log` that is missing, or not an object, makes every `route` call fail as `route-log-invalid`. The constructor does not throw.
- verify writes a line at error level for a mismatch. Those lines hold error codes, field names and type names.
- The validator itself logs nothing. Reporting a refusal, and keeping bodies and secrets out of logs, belong to the caller's handlers and outcome handlers.

## Reference Example

```
const validator = new RouterValidator<Env>({outcomes: {requestInvalid, responseInvalid}, log})

validator.route<InviteCreateInput>(
	{
		name: 'invite.create',
		request: {
			fields: [
				{name: 'streamId', types: 'string'},
				{name: 'note', types: ['string', 'undefined']},
				{name: 'receiver', types: 'receiver'}
			],
			children: {
				receiver: {fields: [{name: 'id', types: 'string'}, {name: 'type', types: 'string'}]}
			}
		},
		response: {
			fields: [{name: 'inviteId', types: 'string'}, {name: 'expiry', types: ['string', 'null']}]
		}
	},
	createInvite
)                                                   -> {ok: true, handler}
social.add('POST', '/invite', handler)              -> registered as any route

validator.route({name: 'ping', request: null, response: null}, ping)   -> ok; ping runs with ctx.input null
validator.route({name: 'x', request: null}, x)                         -> route-schema-missing
validator.route({name: 'x', request: {fields: []}, response: null}, x) -> route-schema-empty
validator.route({name: 'x', request: {fields: [{name: 'a', types: 'adress'}]}, response: null}, x)
                                                                       -> route-schema-type-unknown

POST {"streamId":"s1","receiver":{"id":"u2","type":"user"}}
    -> createInvite(req, {env, log, route, input: {streamId: 's1', receiver: {id: 'u2', type: 'user'}}})
POST {"streamId":"s1","receiver":{"id":"u2","type":"user"},"admin":true}
    -> requestInvalid(req, {env, log, route, input: null}, {side: 'request', code: 'request-key-undeclared', name: 'invite.create', detail: 'admin'})
POST {"streamId":7,"receiver":{"id":"u2","type":"user"}}
    -> requestInvalid(..., {code: 'request-schema-mismatch', detail: <verify's code for streamId>}); createInvite does not run
POST {"streamId":["s1"],"receiver":{"id":"u2","type":"user"}}
    -> requestInvalid(..., {code: 'request-array-mismatch', detail: 'streamId'})
POST [1,2]                       -> requestInvalid(..., {code: 'request-not-object'})
POST {"streamId":                -> requestInvalid(..., {code: 'request-json-malformed'})
POST with a 70,000-byte body     -> requestInvalid(..., {code: 'request-too-large'}); the body is not parsed
POST with no body                -> requestInvalid(..., {code: 'request-body-missing'})

createInvite returns 200 {"inviteId":"i1","expiry":null}                  -> that Response, unchanged
createInvite returns 200 {"inviteId":"i1","expiry":null,"secret":"k"}     -> responseInvalid(..., {side: 'response', code: 'response-key-undeclared', detail: 'secret'})
createInvite returns 200 {"inviteId":"i1"}                                -> responseInvalid(..., {code: 'response-schema-mismatch'})
createInvite returns 409 {"error":"invite_exists"}                        -> that Response, unchecked
createInvite throws                                                       -> the dispatcher's outcomes.error, 'handler-threw'
requestInvalid throws                                                     -> the dispatcher's outcomes.error, 'handler-threw'
```
