# Router Matching — Main Spec

Root spec for the `router` domain, `matching` feature. Defines the required behavior of `Router` and its supporting types.

> **This document is authoritative.** Any router functionality that functionally diverges from this spec is incorrect and out of spec — the code is wrong, not the spec, unless the spec is deliberately revised. If the router source files fundamentally change shape or function, this spec must be updated in the same change.

## Scope & Files

| Role | File |
| --- | --- |
| Router implementation | `src/router.ts` (`Router`) |
| Declared limits | `src/router/defaults.ts` (`RouterDefaults`) |
| Methods | `src/router/method.ts` (`RouterMethod`, `routerMethods`) |
| Match result | `src/router/match.ts` (`RouterMatch`) |
| Parameter values | `src/router/params.ts` (`RouterParams`) |
| Registration result | `src/router/add/result.ts` (`RouterAddResult`), `src/router/add/error/code.ts` (`RouterAddErrorCode`) |
| Parameter marker | `src/router/param/prefix.ts` (`routerParamPrefix`) |
| Path rules | `src/router/path/split.ts` (`routerPathSplit`), `src/router/path/split/result.ts` (`RouterPathSplitResult`), `src/router/path/error/code.ts` (`RouterPathErrorCode`) |
| Stored route | `src/router/entry.ts` (`RouterEntry`, internal) |
| Tests | `tests/router.spec.ts`, `tests/router/path/split.spec.ts` |
| Public exports | `src/index.ts` |

`Router` is a dependency-free class safe in `WebWorker`, `Node`, and `Browser` environments. It replaces small routing packages such as `itty-router` for the one job a serverless request handler needs: mapping a method and a path to a handler.

## Core Contract

- `Router<THandler>` matches a method and a path to a handler and does nothing else. It reads no body, headers, or query string, builds no response, and never calls the handler. `THandler` is whatever the caller stores per route.
- `add` and `match` **never throw**. Every failure is a result value with its own code.
- Every path is treated as hostile input. It is checked against the declared limits before it is compared with any route.
- Nothing is percent-decoded. A segment holding any character outside the allowed set is rejected, so an encoded separator or dot segment can never reach a handler.
- Matching is case sensitive on the path and on the method. Methods are uppercase.
- A trailing separator is not ignored: `/a/` is malformed, not `/a`.

## Declared Limits

`RouterDefaults`, applied to patterns and to request paths alike.

| Limit | Value |
| --- | --- |
| `maxPathLength` | 256 characters |
| `maxSegments` | 8 |
| `maxSegmentLength` | 64 characters |
| `maxRoutes` | 128 per router |
| `maxVersionDigits` | 3, per number of a route version. Not used by `Router`; see `router-dispatch-main.md`, Versioned Groups. |

## Path Rules

`routerPathSplit(path, allowParams)` applies these in order. The first failure is the result.

| Order | Check | Code |
| --- | --- | --- |
| 1 | The path is a string that starts with `/` | `path-malformed` |
| 2 | The path is no longer than `maxPathLength` | `path-too-long` |
| 3 | The path has no more than `maxSegments` segments | `path-too-many-segments` |
| 4 | No segment is empty (no `//`, no trailing `/`) | `path-malformed` |
| 5 | No segment is longer than `maxSegmentLength` | `path-bad-segment` |
| 6 | Every segment holds only `A-Z a-z 0-9 . _ ~ -`; a request path segment may also hold `:` after its first character | `path-bad-segment` |

Checks 4 to 6 run per segment, in order, so the first failing segment decides the code. The root path `/` is valid and has no segments.

When `allowParams` is true (a route pattern), a segment may instead be a parameter: `:` followed by a name that starts with a letter and holds only letters and digits. When it is false (a request path), a segment may hold `:` anywhere but its first character, so ids such as `tmdb:movie:550` reach a parameter as written, while a request segment can never start like a parameter marker (`/item/:itemId` is still `path-bad-segment`). A pattern's literal segment may not hold `:` at all (`/a:b` is `route-pattern-bad-segment`). A request value is only ever compared with literal segments or captured by a parameter; it is never read as a parameter name. (Owner, 2026-12-27: asgard's catalog titleIds hold `:`.)

## Registration

`add(method, pattern, handler)` returns `{ok: true}` or `{ok: false, code}`. One code per cause:

| Code | Cause |
| --- | --- |
| `route-method-unsupported` | The method is not one of `routerMethods`. |
| `route-limit-reached` | The router already holds `maxRoutes` routes. |
| `route-pattern-malformed` | Path rule 1 or 4 failed for the pattern. |
| `route-pattern-too-long` | Path rule 2 failed. |
| `route-pattern-too-many-segments` | Path rule 3 failed. |
| `route-pattern-bad-segment` | Path rule 5 or 6 failed, or a parameter name is invalid. |
| `route-param-duplicate` | Two parameters in one pattern share a name. |
| `route-duplicate` | A route with the same method already matches exactly the same paths. Two patterns that differ only in the name of a parameter are duplicates. |
| `route-gates-invalid` | Never returned by `Router.add`. `RouterDispatcher.add` returns it for a gate list that is not an array (`router-dispatch-main.md`). |

The same path may be registered under different methods.

## Matching

`match(method, pathname)` returns exactly one of:

| `kind` | Meaning | Extra fields |
| --- | --- | --- |
| `found` | A route matched. | `handler`, `pattern`, `params` |
| `not-found` | No route has this path under any method. | |
| `method-not-allowed` | The path matches routes under other methods only. | `allowed`: those methods |
| `method-unsupported` | The method is not one of `routerMethods`. | |
| `path-invalid` | A path rule failed. | `code`: the `RouterPathErrorCode` |

Rules:

- The path is validated before the method, so an invalid path reports `path-invalid` whatever the method.
- A literal route wins over a parameter route for the same path.
- Among parameter routes that match, the first registered wins.
- `pattern` is the matched route's pattern exactly as it was passed to `add`, for a literal or a parameter route alike.
- `params` maps each parameter name to its segment, as written. It is empty for a literal route.

## Reference Example

```
router.add('POST', '/sign-in', a)
router.add('GET', '/item/:itemId/detail', b)
router.add('GET', '/item/first/detail', c)

match('POST', '/sign-in')            -> found, handler a, pattern '/sign-in', no params
match('GET',  '/item/second/detail') -> found, handler b, pattern '/item/:itemId/detail', params {itemId: 'second'}
match('GET',  '/item/first/detail')  -> found, handler c, pattern '/item/first/detail'
match('GET',  '/sign-in')            -> method-not-allowed, allowed ['POST']
match('GET',  '/nope')               -> not-found
match('TRACE','/sign-in')            -> method-unsupported
match('GET',  '/sign-in/')           -> path-invalid, path-malformed
match('GET',  '/sign%2Din')          -> path-invalid, path-bad-segment
match('GET',  '/item/tmdb:movie:550/detail') -> found, handler b, params {itemId: 'tmdb:movie:550'}
match('GET',  '/item/:x/detail')     -> path-invalid, path-bad-segment
```
