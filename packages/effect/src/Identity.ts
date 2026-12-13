/**
 * The source of identities: the numbers Effect gives objects it hashes by
 * reference rather than by their contents (functions, objects marked with
 * `Equal.byReferenceUnsafe`, typed arrays it can't read).
 *
 * The default source is a counter shared by the whole program: every new
 * identity gets the next value, spread over the 32-bit range, so the same
 * objects hashed in the same order get the same hashes in every run, and no
 * randomness is involved. Provide another source to choose the values, for
 * example a fresh counter for each run of a test.
 *
 * Effect reads the source from the running fiber, and uses the default outside
 * any fiber. `Hash.random` is unrelated: it stays a random hash.
 *
 * @stability unstable
 * @since 4.2.1
 */
import * as Context from "./Context.ts"
import * as Effect from "./Effect.ts"
import * as Hash from "./Hash.ts"

/**
 * A source of identities.
 *
 * @stability unstable
 * @category models
 * @since 4.2.1
 */
export interface Identity {
  /** A new identity, a 32-bit integer. */
  nextUnsafe(): number
}

/**
 * The identity source, a counter shared by the whole program unless one is
 * provided.
 *
 * **Example** (Choosing the identities in a run)
 *
 * ```ts import.meta.vitest
 * import { Effect, Equal, Hash, Identity } from "effect"
 *
 * const program = Effect.sync(() => Hash.hash(Equal.byReferenceUnsafe({})))
 * const run = () => Effect.runSync(program.pipe(Effect.provideService(Identity.Identity, Identity.makeCounter())))
 *
 * run() === run() // => true
 * ```
 *
 * @stability unstable
 * @category services
 * @since 4.2.1
 */
export const Identity: Context.Reference<Identity> = Context.Reference<Identity>(Hash.identityKey, {
  defaultValue: () => Hash.defaultIdentity
})

/**
 * A new counter: its identities are the same sequence as every other
 * counter's, starting from the first.
 *
 * @stability unstable
 * @category constructors
 * @since 4.2.1
 */
export const makeCounter: () => Identity = Hash.makeIdentityCounter

/**
 * A new identity from the current source.
 *
 * @stability unstable
 * @category constructors
 * @since 4.2.1
 */
export const gen: Effect.Effect<number> = Effect.withFiber((fiber) =>
  Effect.succeed(fiber.getRef(Identity).nextUnsafe())
)
