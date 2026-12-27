# Router Dispatch — Main Spec

Root spec for the `router` domain, `dispatch` feature. Defines the required behavior of `RouterDispatcher` and its supporting types. Route matching itself is defined in `router-matching-main.md`; this spec builds on it and does not restate it.

> **This document is authoritative.** Any dispatcher functionality that functionally diverges from this spec is incorrect and out of spec — the code is wrong, not the spec, unless the spec is deliberately revised. If the dispatcher source files fundamentally change shape or function, this spec must be updated in the same change.

## Scope & Files

| Role | File |
| --- | --- |
| Dispatcher implementation | `src/router/dispatcher.ts` (`RouterDispatcher`) |
| Constructor input | `src/router/dispatcher/init.ts` (`RouterDispatcherInit`) |
| Outcome handlers | `src/router/dispatcher/outcomes.ts` (`RouterDispatcherOutcomes`) |
| Route handler | `src/router/handler.ts` (`RouterHandler`) |
| Route context | `src/router/context.ts` (`RouterContext`) |
| Preflight hook | `src/router/preflight.ts` (`RouterPreflight`) |
| Gate | `src/router/gate.ts` (`RouterGate`) |
| Route groups | `src/router/group.ts` (`RouterGroup`), `src/router/group/result.ts` (`RouterGroupResult`), `src/router/group/error/code.ts` (`RouterGroupErrorCode`), `src/router/group/add/methods/result.ts` (`RouterGroupAddMethodsResult`), `src/router/group/sink.ts` (`RouterGroupSink`) |
| Failure report | `src/router/dispatch/error.ts` (`RouterDispatchError`), `src/router/dispatch/error/code.ts` (`RouterDispatchErrorCode`) |
| Tests | `tests/router/dispatcher.spec.ts`, `tests/router/group.spec.ts` |
| Public exports | `src/index.ts` |

`RouterDispatcher` is dependency-free and safe in `WebWorker`, `Node`, and `Browser` environments. It uses only the standard `Request`, `Response` and `URL` globals.

## Core Contract

- `RouterDispatcher<TEnv>` owns one `Router` and turns a `Request` into a `Response`: `fetch(request, env): Promise<Response>`. `TEnv` is whatever the caller passes per request, such as a Worker's bindings.
- `fetch` **never throws and never rejects**. Every failure becomes a `Response` through the caller's handlers.
- The dispatcher builds **no response body**. Every response comes from a route handler, the preflight hook, or an outcome handler the caller supplied. The one exception is the last-resort fallback (see Failures), which has no body.
- `add(method, pattern, handler, gates?)` registers a route on the owned `Router`, with the same rules and the same `RouterAddResult`. It never throws. The caller decides whether a refused route stops startup.
- `gates` is an ordered list stored with the route (see Gates). It is copied at registration, so changing the caller's array afterwards changes nothing. Omitted, the route has no gates.

## Handler Signature

```
(req: Request, env: TEnv, route: RouterContext) => Promise<Response>
```

The request stays a standard `Request`. Everything the router adds is in `route`:

| Field | Value |
| --- | --- |
| `params` | The `RouterParams` of the match. Read with `route.params.get(name)`, which is `string \| undefined`. |
| `pattern` | The matched route's pattern exactly as registered (`router-matching-main.md`, Matching). |
| `url` | The request URL, parsed once by the dispatcher. Handlers read the query from `route.url.searchParams`. |

One context is built per matched request and passed to every gate and then the handler. No context exists for a request that does not match.

## Order of Steps

`fetch` runs these in order. The first step that produces a response ends the request.

| Order | Step | Result |
| --- | --- | --- |
| 1 | Parse `request.url` with `URL`. | A URL that does not parse goes to `pathInvalid` with `path-malformed`. |
| 2 | Run the preflight hook, if one was supplied. | A `Response` is sent as is. `undefined` continues to step 3. |
| 3 | `match(request.method, url.pathname)`. | One `RouterMatch` result. |
| 4 | On `found`: build the context and run the route's gates in order. | The first gate `Response` is sent as is. If every gate passes, step 5. |
| 4 | Not `found`: run the outcome handler for the `kind`. | The outcome handler's `Response`. |
| 5 | `found`, every gate passed: run the handler. | The handler's `Response`. |

The path given to `match` is the parsed URL's `pathname`. The `URL` parser has already resolved dot segments and left every other escape percent-encoded, so an encoded character still fails the path rules. The query string and fragment never reach `match`.

The method is passed as `request.method`, unchanged. The `Request` constructor uppercases only `DELETE`, `GET`, `HEAD`, `OPTIONS`, `POST` and `PUT`; any other method in lowercase, such as `patch`, reports `method-unsupported`.

### Preflight

The hook is `(req, env) => Response | undefined`, sync or async. It runs after the URL parses and **before** matching, so it answers without the path being matched. Its purpose is to answer every `OPTIONS` request without registering an `OPTIONS` route beside each route, which would spend the route limit. A path that fails the path rules still reaches the hook; only a URL that does not parse at all is refused first.

### Gates

A gate is `(req, env, route) => Response | undefined`, sync or async. It receives the same context the handler will.

- A route's gates are the list given to `add` for it. They are stored with the route, so whether a gate runs depends only on the route that matched, never on the order in which routes were registered.
- Gates run one at a time, in list order, after the match and before the handler. A later gate never starts before an earlier one settles.
- The first gate to return a `Response` stops the request: that `Response` is sent, and no later gate and no handler runs.
- `undefined` is a pass. Every other value, `null` included, is not: it fails closed as `gate-bad-return`.
- A gate that throws or rejects fails closed as `gate-threw`. A throw is never a pass.
- A request that does not match runs no gate. A preflight answer runs no gate.

## Route Groups

A group is a path prefix plus a gate list. It replaces a base path, a nested router, and a wildcard mount: every route is registered on the dispatcher's one `Router` with its full path, so the 128-route limit counts every route of every group.

### Creating a group

- `dispatcher.group(prefix, gates?)` creates a top-level group. `group.group(prefix, gates?)` creates a child.
- Each returns `{ok: true, group}` or `{ok: false, code}` (`RouterGroupErrorCode`). Neither throws.
- A child's prefix follows its parent's: the full prefix is `parent.prefix + prefix`.
- A child's gates run after its parent's: the full list is the parent's gates, then the child's. Groups nest to any depth.
- The gate list is copied when the group is created. A gate list that is not an array is refused (`group-gates-invalid`), never read as no gates.
- A group's `prefix` and `gates` are read-only and hold the full values, parents included.

### Prefix rules

A prefix is either `''`, a group that adds gates only, or a path with at least one segment that passes the path rules of a pattern (`router-matching-main.md`, Path Rules), parameters allowed. `/` alone is refused, so "no prefix" has one spelling.

The prefix is checked alone, then joined to the parent's prefix and checked again, so `/a` and `b` never join into `/ab`, and a joined prefix past a limit is refused.

| Code | Cause |
| --- | --- |
| `group-prefix-malformed` | Path rule 1 or 4 failed, or the prefix is `/`. |
| `group-prefix-too-long` | Path rule 2 failed. |
| `group-prefix-too-many-segments` | Path rule 3 failed. |
| `group-prefix-bad-segment` | Path rule 5 or 6 failed, or a parameter name is invalid. |
| `group-gates-invalid` | The gate list is not an array. |

### Registering through a group

- `group.add(method, pattern, handler)` registers `prefix + pattern` through `dispatcher.add`, with the group's full gate list. It returns the `RouterAddResult`.
- The pattern must start with `/`; otherwise the result is `route-pattern-malformed`. Every other rule is checked by `Router.add` on the full path, so a limit counts the prefix too.
- The pattern `/` registers the prefix itself: `/social` plus `/` is `/social`. In a group with no prefix it registers `/`.
- A route registered twice, through the same group or through two groups whose full paths are the same, is `route-duplicate`.

### Several methods

- `group.addMethods(methods, pattern, handler)` registers one route per method, in list order, with the same pattern, handler, and gates. There is no "any method" route.
- It returns `{ok: true}`, or `{ok: false, method, code}` for the first refusal. Registration stops there; methods before it **stay registered**. A project that throws at startup on any refusal never runs with the partial set.
- An empty list is `{ok: false, method: null, code: 'route-methods-empty'}`.
- A method listed twice is refused on its second registration as `route-duplicate`.

## Outcome Handlers

The caller supplies one handler per outcome in `RouterDispatcherOutcomes` at construction. There are no defaults.

| Match `kind` | Outcome handler | Extra argument |
| --- | --- | --- |
| `not-found` | `notFound(req, env)` | |
| `method-not-allowed` | `methodNotAllowed(req, env, allowed)` | The methods the path is registered under. |
| `method-unsupported` | `methodUnsupported(req, env)` | |
| `path-invalid` | `pathInvalid(req, env, code)` | The `RouterPathErrorCode`. |
| URL does not parse | `pathInvalid(req, env, 'path-malformed')` | |
| A step failed | `error(req, env, error)` | A `RouterDispatchError`. |

Each may return a `Response` or a promise of one.

## Failures

Every failure goes to the `error` outcome handler as a `RouterDispatchError`: `{code, cause, context}`. `cause` is the thrown value or the value returned in place of a `Response`. `context` is the route context when the failure came from a gate or a handler, otherwise null.

| Code | Cause |
| --- | --- |
| `preflight-threw` | The preflight hook threw or its promise rejected. |
| `preflight-bad-return` | The preflight hook returned something other than a `Response` or `undefined`. |
| `gate-threw` | A gate threw or its promise rejected. No later gate and no handler runs. |
| `gate-bad-return` | A gate returned something other than a `Response` or `undefined`. No later gate and no handler runs. |
| `handler-threw` | The route handler threw or its promise rejected. |
| `handler-bad-return` | The route handler returned something other than a `Response`. A plain object is **not** turned into JSON. |
| `outcome-threw` | An outcome handler other than `error` threw or its promise rejected. |
| `outcome-bad-return` | An outcome handler other than `error` returned something other than a `Response`. |

If the `error` handler itself throws, rejects, or returns something other than a `Response`, `fetch` answers with a bodyless `500`. It is never called a second time for its own failure.

The dispatcher does not log. Logging, and keeping request bodies and secrets out of logs, belong to the caller's handlers.

## Reference Example

```
const dispatcher = new RouterDispatcher<Env>({outcomes, preflight})
dispatcher.add('GET', '/item/:itemId', getItem, [requireSession])

dispatcher.group('', [requirePassport])             -> ok, group app (gates only, no prefix)
app.group('/social', [requireRegistered])           -> ok, group social
social.add('GET', '/friends', listFriends)          -> registers GET /social/friends, gates [requirePassport, requireRegistered]
social.addMethods(['GET', 'POST'], '/', socialRoot) -> registers GET /social and POST /social, same gates
dispatcher.group('/')                               -> group-prefix-malformed

fetch(GET     https://h/item/a1?x=1) -> requireSession(req, env, route) returns undefined,
                                       then getItem(req, env, {params {itemId: 'a1'}, pattern '/item/:itemId', url})
requireSession returns a 401         -> that 401; getItem does not run
requireSession throws                -> outcomes.error(req, env, {code: 'gate-threw', cause, context}); getItem does not run
fetch(OPTIONS https://h/item/a1)     -> preflight's Response; no match
fetch(POST    https://h/item/a1)     -> outcomes.methodNotAllowed(req, env, ['GET'])
fetch(GET     https://h/nope)        -> outcomes.notFound(req, env)
fetch(PROPFIND https://h/item/a1)    -> outcomes.methodUnsupported(req, env)
fetch(GET     https://h/item/a%201)  -> outcomes.pathInvalid(req, env, 'path-bad-segment')
getItem throws                       -> outcomes.error(req, env, {code: 'handler-threw', cause, context})
outcomes.error throws                -> bodyless 500
```
