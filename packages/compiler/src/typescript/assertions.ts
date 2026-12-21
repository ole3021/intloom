import { relative } from "node:path";
import type { ResolvedReference } from "../project/resolve.ts";

export function entryAssertions(
  sdk: string,
  scratch: string,
  entry: ResolvedReference,
  agent: ResolvedReference | undefined,
  fromEntryInput: ResolvedReference | undefined,
  migrations: Readonly<Record<string, ResolvedReference>>,
) {
  const sourceImport = (ref: ResolvedReference) =>
    JSON.stringify(relative(scratch, ref.source).replaceAll("\\", "/"));
  const lines = [`import type * as SDK from ${JSON.stringify(sdk)};`];
  const assertionFields = new Map<number, string[]>();
  function addAssertion(field: string | string[], ...statements: string[]) {
    for (const statement of statements) {
      lines.push(statement);
      assertionFields.set(
        lines.length,
        typeof field === "string" ? [field] : field,
      );
    }
  }
  addAssertion(
    "entry",
    `import * as entryModule from ${sourceImport(entry)};`,
    `const entry = entryModule[${JSON.stringify(entry.export)}];`,
    "type PublicInput = typeof entryModule extends { inputSchema: infer S extends SDK.LoomSchema } ? SDK.LoomSchemaOutput<S> : never;",
  );
  if (fromEntryInput)
    addAssertion(
      "fromEntryInput",
      `import * as adapter from ${sourceImport(fromEntryInput)};`,
      `const transform = adapter[${JSON.stringify(fromEntryInput.export)}] satisfies (this: void, ...args: never[]) => unknown;`,
      "const checked: SDK.CheckedEntry<typeof entry, PublicInput, typeof transform> = entry; void checked;",
    );
  else
    addAssertion(
      "entry",
      "const checked: SDK.CheckedEntry<typeof entry, PublicInput> = entry; void checked;",
    );
  if (agent)
    addAssertion(
      "agent",
      `import * as agentModule from ${sourceImport(agent)};`,
      `const mainAgent: SDK.AgentDefinition | {kind: "entry"; exec: SDK.AgentDefinition} = agentModule[${JSON.stringify(agent.export)}]; void mainAgent;`,
    );
  for (const [index, [version, reference]] of Object.entries(
    migrations,
  ).entries())
    addAssertion(
      ["migrations", version],
      `import * as m${index} from ${sourceImport(reference)};`,
      `const step${index}: SDK.MigrationDefinition = m${index}[${JSON.stringify(reference.export)}]; void step${index};`,
    );
  return { source: lines.join("\n"), assertionFields };
}
