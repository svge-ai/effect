# This fork

This repository is a fork of [Effect-TS/effect](https://github.com/Effect-TS/effect). Upstream's licence (MIT, `LICENSE`) and credit are kept. It has two long-lived branches:

- `main` mirrors upstream's `main` untouched. It carries no commit of ours and is only ever fast-forwarded from Effect-TS/effect, by `.github/workflows/svge-sync-upstream-main.yml` (daily, or by hand). Upstream's workflows are disabled on this fork; only the sync runs.
- `svge-main`, the default branch, is upstream's release tag `effect@4.2.0` (`b16fde22dd`) plus the change below, as small commits on top. Projects that use this fork pin a full commit sha on `svge-main`.

A change offered upstream goes in a pull request from a topic branch cut from upstream's `main`.

## The change

**feat: give identity hashes their own Identity service.** Effect hashes some objects by reference rather than by their contents: functions, objects marked with `Equal.byReferenceUnsafe`, and typed arrays it can't read. That hash came from `Hash.random`, which draws from `Math.random`. Identities now have a service of their own:

- A new module, `Identity`. Its service, `Identity.Identity`, is a `Context.Reference` with one method, `nextUnsafe(): number`. Effect reads it from the running fiber's context (as `Redactable` reads the current fiber's context), and uses the default outside any fiber or wherever none is provided.
- The default is a counter shared by the whole program, spread over the 32-bit range by a multiplicative hash (`Math.imul(n, 0x9e3779b1)`). The same objects hashed in the same order get the same hashes in every run, and hashing by reference involves no randomness, so it also works in a realm without `Math.random`, such as a locked-down (SES) realm.
- `Identity.makeCounter()` makes a fresh counter, to provide per run (for example, per test). `Identity.gen` gives the next identity from the current source. A source built on `Random` could be provided as a Layer of its own; it is not included and is not the default.
- Users: `Hash.hash`'s reference hashing, Redis's by-reference values (`persistence/Redis.ts`) and Effect UI's explorer (`ui/internal/explore.ts`). Their hash is cached for the object's lifetime, as before, so equality and hashing by identity behave as before.
- **`Hash.random` is unchanged** and stays random, for code that wants a random hash.
- `Hash` doesn't import the `Identity` module (`Identity` imports `Context`, which imports `Hash`): the key, the default counter and the cached identity hash live in `Hash.ts` as internal exports, so no module joins the set every Effect program carries (`packages/tools/bundle/test/RuntimeBundles.test.ts`).

**Effect's own test, updated.** `packages/effect/test/Equal.test.ts`, "uses reference hashing after a structural hash was cached", mocked `Math.random` to fix the identity hash to 0. It now provides an `Identity` source that returns 0, which states the contract (the provided source decides the identity hash) rather than how it was implemented. `packages/effect/test/Hash.test.ts` adds: distinct and stable identity hashes from the default; a provided source decides the hash; a fresh counter repeats the same hashes for the same objects in the same order; `Math.random` is never called for an identity, inside a fiber or outside one; `Identity.gen` takes the next identity; and `Hash.random` stays random. Every other test is unchanged.

**fix: check for Date before using it on values of any kind.** A locked-down realm may leave `Date` out (an SES realm with no clock, for example). Effect's core checked every non-plain object against `Date` with a bare `instanceof Date`, which throws a `ReferenceError` where `Date` does not exist, so `Equal.equals` and `Hash.hash` failed on any class instance (an `Option`, for example), and with them the mounted runtime's comparison of a child component's props. Each such check now tests `typeof Date !== "undefined"` first, as upstream already does for `SharedArrayBuffer` in the same function: `internal/equal.ts` (`objectKind`, used by `Equal` and `Hash`), `Formatter.ts` (formatting any value), `Predicate.ts` (`isDate`, behind `Match.date` and `Filter.date`), `ui/Query.ts` (copying query data, including a read of `Date.prototype.getTime` when the module loads) and `ui/MessageLog.ts` (serialising any value). Where `Date` exists, nothing changes. `packages/effect/test/Equal.test.ts` checks that equality, hashing, `Predicate.isDate` and `Formatter.format` work on class instances in a realm without `Date`.

What the same search found and left alone, because it is reached only by asking for the wall clock, for timers or for randomness, which such a realm withholds on purpose: the default `Clock` (`Date.now`, `performance.now`, `setTimeout`), `DateTime`, `Cron`, the default `Random` and `Hash.random` (`Math.random`), the default schedulers (whose timer fallback is already caught), and the browser-only `ui/html` and `ui/kit` modules. One more is a matter for the realm's host rather than for Effect: `Effect.log` builds a `Date` for its loggers (`internal/effect.ts`, the Logger's `date`), so a host without `Date` provides no loggers.

**feat(ui): save a mounted tree and mount it again where it left off, on any host.** `Renderer.snapshot(root)` returns a mounted tree's state: each instance's Model (and query results), encoded with its own Schemas and keyed by its path, in the shape a server render already ships. `Renderer.mount` takes that state as its `state` option and mounts the tree from it: each instance whose path the state holds starts from its saved Model instead of from `init`, and an instance whose saved state does not decode starts from `init`, as in hydration. Nothing is adopted from the container, so this works on a host with no DOM. Both are thin wrappers over code Effect UI already has: the server render's snapshot and serialiser, and hydration with no nodes to adopt. As in hydration, a restored instance's `init` Commands still run. `packages/effect/test/ui/Snapshot.test.ts` checks a round trip of a tree with stateful children, a saved state that does not decode, a mount without state, and the `init` Commands.

**test: run the CLI completion tests one at a time.** `packages/effect/test/cli/completions/completions.test.ts` replays its completion scripts in real shells with `spawnSync` and `execFileSync` (Bash on a pseudo-terminal, and PowerShell where `pwsh` is installed, as on GitHub's Ubuntu runners). Those calls block the event loop while the shell starts. The repository runs tests concurrently (`sequence.concurrent` in `vitest.config.ts`), so a blocked replay counted against the 5-second timeout of every test started beside it, in any suite of the file: on a runner where `pwsh` took 5.3 seconds to start, two tests that only build and read a script string timed out. Each suite in that file now passes `{ concurrent: false }`. No package code changes, and every test is unchanged.

**Tests that fail here and on upstream's tag alike.** In this machine's environment, four tests fail on `effect@4.2.0` itself as they do with this change, and are accepted as environmental: three in `packages/effect/test/cli/completions/completions.test.ts` ("Bash completions": "completes paths containing spaces as one argument", "keeps an expandable or quoted directory as typed", "completes subcommand names containing a colon"), which depend on the machine's bash and readline, and one in `packages/ui/devtools/test/DevToolsServer.test.ts` ("refuses browser origins on /mcp and foreign origins on the WebSocket routes").

## Releases

`.github/workflows/svge-effect-release.yml`, on `svge-main` only, builds `packages/effect` at a full commit SHA on `svge-main`, runs the package's tests and packs it, then attaches the tarball to a GitHub release named `effect-v<version>-svge.<sha>`, with its sha512 and sha256. It is run by hand, and a release is never replaced. Node and pnpm are fetched by the workflow and checked against digests written in it, because the organization allows only inline steps or its own copies of actions. A project pins the release's tarball by URL, with its sha512 in its lockfile.

## Moving to a later upstream point

```sh
git remote add upstream https://github.com/Effect-TS/effect.git   # once
git fetch upstream --tags
git switch svge-main
git rebase <new upstream release tag or commit>
pnpm install
pnpm vitest run packages/effect/test/Hash.test.ts packages/effect/test/Equal.test.ts packages/tools/bundle/test/RuntimeBundles.test.ts
pnpm vitest run --project effect
```

The rebased `svge-main` is force-pushed once its tests pass. Before that, tag the old head (for example `svge-2026-12-13`), so a project that pins it can still fetch it until the project moves its pin.
