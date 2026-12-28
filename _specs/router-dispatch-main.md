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
| Route groups, sinks | `src/router/group/sinks.ts` (`RouterGroupSinks`) |
| Versions | `src/router/version.ts` (`RouterVersion`), `src/router/version/parse.ts` (`routerVersionParse`), `src/router/version/outcomes.ts` (`RouterVersionOutcomes`), `src/router/version/rule.ts` (`RouterVersionRule`) |
| Versioned groups | `src/router/versioned/group.ts` (`RouterVersionedGroup`), `src/router/versioned/group/init.ts` (`RouterVersionedGroupInit`), `src/router/versioned/group/result.ts` (`RouterVersionedGroupResult`), `src/router/versioned/group/add/result.ts` (`RouterVersionedGroupAddResult`), `src/router/versioned/group/sink.ts` (`RouterVersionedGroupSink`), `src/router/versioned/handler.ts` (`RouterVersionedHandler`) |
| Tests | `tests/router/dispatcher.spec.ts`, `tests/router/group.spec.ts`, `tests/router/version/parse.spec.ts`, `tests/router/versioned/group.spec.ts` |
| Public exports | `src/index.ts` |

`RouterDispatcher` is dependency-free and safe in `WebWorker`, `Node`, and `Browser` environments. It uses only the standard `Request`, `Response` and `URL` globals.

## Core Contract

- `RouterDispatcher<TEnv>` owns one `Router` and turns a `Request` into a `Response`: `fetch(request, env): Promise<Response>`. `TEnv` is whatever the caller passes per request, such as a Worker's bindings.
- `fetch` **never throws and never rejects**. Every failure becomes a `Response` through the caller's handlers.
- The dispatcher builds **no response body**. Every response comes from a route handler, the preflight hook, or an outcome handler the caller supplied. The one exception is the last-resort fallback (see Failures), which has no body.
- `add(method, pattern, handler, gates?)` registers a route on the owned `Router`, with the same rules and the same `RouterAddResult`. It never throws. The caller decides whether a refused route stops startup.
- `gates` is an ordered list stored with the route (see Gates). It is copied at registration, so changing the caller's array afterwards changes nothing. Omitted, the route has no gates. A gate list that is not an array, `null` included, is refused as `route-gates-invalid` (`RouterAddErrorCode`) and registers nothing: it is never read as no gates.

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
| `version` | The request's parsed version (`{major, minor}`) for a route of a versioned group; null for every other route. |

One context is built per matched request and passed to every gate and then the handler. No context exists for a request that does not match.

## Order of Steps

`fetch` runs these in order. The first step that produces a response ends the request.

| Order | Step | Result |
| --- | --- | --- |
| 1 | Parse `request.url` with `URL`. | A URL that does not parse goes to `pathInvalid` with `path-malformed`. |
| 2 | Run the preflight hook, if one was supplied. | A `Response` is sent as is. `undefined` continues to step 3. |
| 3 | `match(request.method, url.pathname)`. | One `RouterMatch` result. |
| 4a | On `found` for a route of a versioned group: the version check (see Versioned Groups). | A refused version goes to the group's version outcomes; a version with no handler goes to `notFound`. Otherwise the chosen handler is the route's handler for step 4b. |
| 4b | On `found`: build the context and run the route's gates in order. | The first gate `Response` is sent as is. If every gate passes, step 5. |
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
- A request that does not match runs no gate. A preflight answer runs no gate. A versioned route whose version is refused runs no gate.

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
| `group-versions-invalid` | A versioned group's served list is empty, holds something other than a version with whole numbers in range, or names a major twice. |

### Registering through a group

- `group.add(method, pattern, handler)` registers `prefix + pattern` through `dispatcher.add`, with the group's full gate list. It returns the `RouterAddResult`.
- The pattern must start with `/`; otherwise the result is `route-pattern-malformed`. Every other rule is checked by `Router.add` on the full path, so a limit counts the prefix too.
- The pattern `/` registers the prefix itself: `/social` plus `/` is `/social`. In a group with no prefix it registers `/`.
- A route registered twice, through the same group or through two groups whose full paths are the same, is `route-duplicate`.

### Several methods

- `group.addMethods(methods, pattern, handler)` registers one route per method, in list order, with the same pattern, handler, and gates. There is no "any method" route.
- It returns `{ok: true}`, or `{ok: false, method, code}` for the first refusal. Registration stops there; methods before it **stay registered**. A project that throws at startup on any refusal never runs with the partial set.
- An empty list is `{ok: false, method: null, code: 'route-methods-empty'}`.
- A list that is not an array is `{ok: false, method: null, code: 'route-methods-invalid'}`. It never throws.
- A method listed twice is refused on its second registration as `route-duplicate`.

## Versioned Groups

The version rules follow `spaceblocks/_specs/api/api-decisionlog.md` D-9. A versioned group's paths carry a version **after the group**: `/<prefix>/v<major>.<minor>/<route>`, such as `/catalog/v1.0/search`. There is no version at the root of the path. Each group has its own version line, so one group's change never moves another group's paths. A group with no version is a plain route group.

### Version format

`routerVersionParse(segment)` returns `{major, minor}` or null. It never throws.

- `v`, then the major, then `.`, then the minor. Lowercase `v` only.
- Each number is decimal digits, with no leading zero except `0` itself, at most `RouterDefaults.maxVersionDigits` (3) digits.
- Anything else is malformed: `V1.0`, `1.0`, `v1`, `v1.0.0`, `v01.0`, `v1.00`, `v+1.0`, `v1.`, `v.0`, `v1000.0`.

The segment has already passed the path rules as a request path segment (`router-matching-main.md`, Path Rules), so the parser only ever sees `A-Z a-z 0-9 . _ ~ -`, at most 64 characters.

### Creating a versioned group

- `dispatcher.versionedGroup(prefix, init)` creates a top-level versioned group. `group.versionedGroup(prefix, init)` creates one inside a plain group, after its prefix and gates. A versioned group has no child groups.
- `init.served` lists the versions the group serves: one `{major, minor}` per served major, holding that major's highest minor. `[{major: 1, minor: 2}]` serves `v1.0`, `v1.1` and `v1.2`. It must be non-empty, with whole numbers from 0 to 999 and no major twice; otherwise `group-versions-invalid`. It is copied.
- `init.latest` is optional: the version a request for `latest` runs (see The `latest` segment). It must be a version the group serves, a served major with a minor at or below that major's served minor; any other value, `null` included, is `group-latest-invalid`. It is copied.
- `init.outcomes` supplies the response for each refused version (`RouterVersionOutcomes`). There are no defaults.
- `init.gates` is optional and joins the parent's gates as for a plain group.
- The prefix names the group and is required: `''` and `/` are refused as `group-prefix-malformed`. Otherwise the prefix rules of a plain group apply, alone and joined.
- Each returns `{ok: true, group}` or `{ok: false, code}`. Neither throws.

### Registering a versioned route

`group.add(method, pattern, since, handler)` registers the handler a route runs from version `since` on.

- The route is registered on the router as `/<prefix>/:version<pattern>`; the pattern `/` registers `/<prefix>/:version`. The pattern must start with `/`, otherwise `route-pattern-malformed`.
- **One router entry per route, whatever the number of versions.** The first `add` of a method and pattern adds the route to the router. Each later `add` of the same method and pattern with another version only adds a handler beside the earlier ones; old handlers stay. So the 128-route limit counts routes, not versions.
- `since` must be a version the group serves: a served major, and a minor at or below that major's served minor. Otherwise `route-version-unserved`. A value that is not a version with whole numbers from 0 to 999 is `route-version-invalid`.
- The same method, pattern and version twice is `route-version-duplicate`.
- Every other refusal is the `RouterAddErrorCode` of the first registration. A route's own `:version` parameter, or one in the prefix, is `route-param-duplicate`. A versioned route and a plain route that match the same paths are `route-duplicate`; for example `/catalog/:version/:titleId` beside a plain `/catalog/:a/:b`.

### The `latest` segment

A versioned group may name one of its served versions as its latest: `init.latest`. A request whose version segment is the word `latest` (`RouterDefaults.latestSegment`, lowercase only) is then answered exactly as a request for that version: `/catalog/latest/search` is `/catalog/v1.1/search` when the group's latest is `v1.1`.

- **The project decides what latest is.** It is the latest released version, not the highest served: a group may serve `v1.2` for testing while `latest` stays `v1.1`. Moving `latest` is a change to `init.latest` and nothing else.
- A client that wants whatever is current asks for `latest`; a client that needs one version asks for it by number. Both reach the same handlers.
- A group with no `init.latest` has no `latest` segment: the word is malformed, as any other word.
- `Latest`, `LATEST` and any other spelling are malformed.
- `route.version` is the resolved version, never a marker for `latest`. `route.params.get('version')` is the segment as sent, `latest`.
- `latest` passes checks 2 to 4 below as its resolved version. A route with no handler at or below that version in its major is `notFound`, so a route added at `v1.2` is not found at `latest` until `latest` reaches `v1.2`.

### The version check

For a `found` match on a versioned route, the dispatcher runs these before any gate, the parent groups' gates included, so a bad version is refused before any credential is read:

| Order | Check | Result when it fails |
| --- | --- | --- |
| 1 | The `:version` segment is `latest` and the group has a latest version, or it parses. | `outcomes.malformed(req, env, segment)`. |
| 2 | The group serves the request's major. | `outcomes.majorUnsupported(req, env, version)`. |
| 3 | The request's minor is at or below the group's minor for that major. | `outcomes.minorUnsupported(req, env, version)`. |
| 4 | The route has a handler for this major with a version at or below the request's. | The dispatcher's `notFound(req, env)`. |

The handler run is the one with the **highest version at or below the request's, within the request's major**. A route added at `v1.2` is not found at `v1.0` and `v1.1`. A handler registered at `v1.0` and not replaced serves `v1.0` to the group's current `v1.Y`. A handler of another major never serves.

Then the route's gates run, and the chosen handler, as for any route. `route.version` is the request's version; `route.pattern` is the registered pattern, `:version` included. A version outcome that throws or returns no `Response` is `outcome-threw` or `outcome-bad-return`, with no context.

What each refusal returns is the project's choice. For asgard, D6 of `router-features-todo.md` sets: malformed is 404; a major no longer served gets the client-update error; a minor above the group's own is 404.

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

catalog = dispatcher.versionedGroup('/catalog', {served: [{major: 1, minor: 2}], outcomes: versionOutcomes})
catalog.add('GET', '/search', {major: 1, minor: 0}, searchV10)      -> registers GET /catalog/:version/search
catalog.add('GET', '/search', {major: 1, minor: 2}, searchV12)      -> ok; no new router entry
catalog.add('GET', '/trending', {major: 1, minor: 1}, trending)     -> registers GET /catalog/:version/trending
catalog.add('GET', '/x', {major: 2, minor: 0}, x)                   -> route-version-unserved

fetch(GET https://h/catalog/v1.1/search)   -> searchV10, route.version {major: 1, minor: 1}
fetch(GET https://h/catalog/v1.2/search)   -> searchV12
fetch(GET https://h/catalog/v1.0/trending) -> outcomes.notFound(req, env)
fetch(GET https://h/catalog/v1.3/search)   -> versionOutcomes.minorUnsupported(req, env, {major: 1, minor: 3})
fetch(GET https://h/catalog/v2.0/search)   -> versionOutcomes.majorUnsupported(req, env, {major: 2, minor: 0})
fetch(GET https://h/catalog/v01.0/search)  -> versionOutcomes.malformed(req, env, 'v01.0')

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
