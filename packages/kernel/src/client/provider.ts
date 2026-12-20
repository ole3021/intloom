import { dataRoot, type DataOptions } from "../paths.ts";
import { providerKey } from "../providers/contracts.ts";
import { getConnection } from "../providers/store.ts";
import { authorizeProvider as authorize } from "../providers/auth.ts";
export async function authorizeProvider(
  input: DataOptions & {
    type: string;
    instance: string;
    action: "login" | "logout";
    stdin?: boolean;
  },
): Promise<void> {
  const root = await dataRoot(
    input.dataDir === undefined ? {} : { dataDir: input.dataDir },
  );
  const { connection } = getConnection(
    root,
    providerKey.parse({
      type: input.type,
      instance: input.instance,
    }),
  );
  return authorize(
    connection,
    input.action,
    input.stdin === undefined ? {} : { stdin: input.stdin },
  );
}
