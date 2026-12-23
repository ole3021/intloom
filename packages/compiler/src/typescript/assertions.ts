import { relative } from "node:path";
import type { ResolvedReference } from "../source/resolve.ts";
import type { SourcePackage } from "../source/package.ts";

export function entryAssertions(
  sdk: string,
  scratch: string,
  { entries, declaration, agent, migrations }: SourcePackage,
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
  for (const [i, [id, { entry, mapInput }]] of Object.entries(
    entries,
  ).entries()) {
    const field = declaration.entries ? ["entries", id] : ["entry"];
    addAssertion(
      field,
      `import * as mod${i} from ${sourceImport(entry)};`,
      `const entry${i} = mod${i}[${JSON.stringify(entry.export)}];`,
      `type Input${i} = typeof mod${i} extends { inputSchema: infer S extends SDK.LoomSchema } ? SDK.LoomSchemaOutput<S> : never;`,
    );
    const adapterField = declaration.entries
      ? [...field, "mapInput"]
      : ["mapInput"];
    if (mapInput)
      addAssertion(
        adapterField,
        `import * as adapter${i} from ${sourceImport(mapInput)};`,
        `const transform${i} = adapter${i}[${JSON.stringify(mapInput.export)}] satisfies (this: void, ...args: never[]) => unknown;`,
      );
    addAssertion(
      mapInput ? adapterField : field,
      `const checked${i}: SDK.CheckedEntry<typeof entry${i}, Input${i}${mapInput ? `, typeof transform${i}` : ""}> = entry${i}; void checked${i};`,
    );
  }
  if (agent)
    addAssertion(
      "agent",
      `import * as agentModule from ${sourceImport(agent)};`,
      `const mainAgent: SDK.AgentDefinition | {kind: "entry"; component: SDK.AgentDefinition} = agentModule[${JSON.stringify(agent.export)}]; void mainAgent;`,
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
