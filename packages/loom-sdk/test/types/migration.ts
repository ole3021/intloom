import { migration } from "../../src/index.ts";

migration({
  async up(store) {
    const old = await store.get("old");
    if (old !== undefined) await store.set("new", old);
    await store.delete("old");
    // @ts-expect-error Only the shared Store is available.
    await store.get("secret", { scope: "run" });
  },
  async validate(store) {
    // @ts-expect-error Verification can only read.
    await store.delete("new");
    return (await store.get("old")) === undefined;
  },
});

// @ts-expect-error A migration must supply the transformation.
migration({ validate: () => true });
// @ts-expect-error A validation result must indicate success or failure.
migration({ up() {}, validate() {} });
