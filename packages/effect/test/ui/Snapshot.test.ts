import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema, Scope } from "effect"
import { Command, Component, Renderer, UiSchema } from "effect/ui"
import { Locator, TestHost } from "effect/ui/testing"
import { Counter } from "./fixtures/components.ts"

const provideHost = <A, E, R>(effect: Effect.Effect<A, E, R>) => effect.pipe(Effect.provide(TestHost.layer()))

const textOf = (node: TestHost.TestNode): string =>
  "text" in node && typeof node.text === "string"
    ? node.text
    : (node as TestHost.TestElement).children.map(textOf).join("")

/** Clicks the first button whose text is exactly [text] under [container]. */
const click = (container: TestHost.TestElement, text: string) => {
  const find = (node: TestHost.TestNode): TestHost.TestElement | undefined => {
    if ("children" in node) {
      if ((node as TestHost.TestElement).tag === "button" && textOf(node) === text) return node as TestHost.TestElement
      for (const child of (node as TestHost.TestElement).children) {
        const found = find(child)
        if (found) return found
      }
    }
    return undefined
  }
  return Locator.fire(find(container)!, "click")
}

// A parent with a title of its own and two keyed counters, each keeping its own count.
const ParentMessage = UiSchema.TaggedEnum({ Renamed: { title: Schema.String } })
const Parent = Component.define({
  name: "Parent",
  model: Schema.Struct({ title: Schema.String }),
  message: ParentMessage
}).make({
  init: () => ({ title: "counts" }),
  update: { Renamed: ($, { title }) => $.evolve({ title }) },
  view: (h, model) =>
    h.el(
      "div",
      h.el("p", model.title),
      Counter(h, { key: "a", props: { initial: 0 } }),
      Counter(h, { key: "b", props: { initial: 10 } })
    )
})

describe("Renderer.snapshot and mount's state", () => {
  it.effect("a tree mounted from a snapshot starts where the snapshotted one was, children included", () =>
    provideHost(Effect.gen(function*() {
      const testHost = yield* TestHost.TestHost
      const first = testHost.host.createElement("#first", {}) as TestHost.TestElement
      const scope = yield* Scope.make()
      const root = yield* Renderer.mount(Parent, {}, first).pipe(Scope.provide(scope))
      yield* TestHost.settle
      root.send(ParentMessage.Renamed({ title: "kept" }))
      click(first, "+")
      click(first, "+")
      yield* TestHost.settle
      const before = textOf(first)
      assert.strictEqual(before, "kept-2+-10+")

      const state = yield* Renderer.snapshot(root)
      assert.deepStrictEqual(state["/Parent"], { title: "kept" })
      assert.deepStrictEqual(state["/Parent/Counter[a]"], { count: 2 })
      assert.deepStrictEqual(state["/Parent/Counter[b]"], { count: 10 })
      // The state is plain data: it survives JSON.
      const shipped = JSON.parse(JSON.stringify(state))
      yield* Scope.close(scope, { _tag: "Success", value: undefined } as never)

      const second = testHost.host.createElement("#second", {}) as TestHost.TestElement
      const again = yield* Renderer.mount(Parent, {}, second, { state: shipped })
      yield* TestHost.settle
      assert.strictEqual(textOf(second), before)
      assert.deepStrictEqual(again.model(), { title: "kept" })
      // The restored tree carries on from there.
      click(second, "+")
      yield* TestHost.settle
      assert.strictEqual(textOf(second), "kept-3+-10+")
    })))

  it.effect("an instance whose saved state doesn't decode starts from init, and the rest is restored", () =>
    provideHost(Effect.gen(function*() {
      const testHost = yield* TestHost.TestHost
      const container = testHost.host.createElement("#app", {}) as TestHost.TestElement
      yield* Renderer.mount(Parent, {}, container, {
        state: {
          "/Parent": { title: "kept" },
          "/Parent/Counter[a]": { count: "not a number" },
          "/Parent/Counter[b]": { count: 4 }
        }
      })
      yield* TestHost.settle
      assert.strictEqual(textOf(container), "kept-0+-4+")
    })))

  it.effect("a mount without state starts from init", () =>
    provideHost(Effect.gen(function*() {
      const testHost = yield* TestHost.TestHost
      const container = testHost.host.createElement("#app", {}) as TestHost.TestElement
      yield* Renderer.mount(Parent, {}, container)
      yield* TestHost.settle
      assert.strictEqual(textOf(container), "counts-0+-10+")
    })))

  it.effect("a restored instance's init Commands still run, as in hydration", () =>
    provideHost(Effect.gen(function*() {
      const testHost = yield* TestHost.TestHost
      let ran = 0
      const Ping = Command.make("Ping", {}, () => Effect.sync(() => void ran++))
      const Pinging = Component.define({
        name: "Pinging",
        model: Schema.Struct({ n: Schema.Number }),
        message: Schema.Never
      }).make({
        init: ($) => $.set({ n: 0 }).run(Ping.make()),
        update: ($) => $.model,
        view: (h, model) => h.el("span", String(model.n))
      })
      const container = testHost.host.createElement("#app", {}) as TestHost.TestElement
      yield* Renderer.mount(Pinging, {}, container, { state: { "/Pinging": { n: 5 } } })
      yield* TestHost.settle
      assert.strictEqual(textOf(container), "5")
      assert.strictEqual(ran, 1)
    })))
})
