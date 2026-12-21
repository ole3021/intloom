import { relative } from "node:path";
import type { ResolvedReference } from "../project/resolve.ts";
import type { SourcePackage } from "../project/source.ts";

export function entryAssertions(
  sdk: string,
  scratch: string,
  { entries, manifest, agent, migrations }: SourcePackage,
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
  for (const [i, [id, { entry, fromEntryInput }]] of Object.entries(
    entries,
  ).entries()) {
    const field = manifest.entries ? ["entries", id] : ["entry"];
    addAssertion(
      field,
      `import * as mod${i} from ${sourceImport(entry)};`,
      `const entry${i} = mod${i}[${JSON.stringify(entry.export)}];`,
      `type Input${i} = typeof mod${i} extends { inputSchema: infer S extends SDK.LoomSchema } ? SDK.LoomSchemaOutput<S> : never;`,
    );
    const adapterField = manifest.entries
      ? [...field, "fromEntryInput"]
      : ["fromEntryInput"];
    if (fromEntryInput)
      addAssertion(
        adapterField,
        `import * as adapter${i} from ${sourceImport(fromEntryInput)};`,
        `const transform${i} = adapter${i}[${JSON.stringify(fromEntryInput.export)}] satisfies (this: void, ...args: never[]) => unknown;`,
      );
    addAssertion(
      fromEntryInput ? adapterField : field,
      `const checked${i}: SDK.CheckedEntry<typeof entry${i}, Input${i}${fromEntryInput ? `, typeof transform${i}` : ""}> = entry${i}; void checked${i};`,
    );
  }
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
