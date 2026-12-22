import { readFile, writeFile, readdir } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { dirname, isAbsolute, resolve } from "node:path";
import {
  createScanner,
  getLeadingCommentRanges,
  SyntaxKind,
} from "typescript/unstable/ast";
import type { CompilerIssue } from "../contracts.ts";
import type { Inspection } from "../components/inspect.ts";
import type { SourcePackage } from "../source/package.ts";
import {
  importPackageName,
  isWithin,
  selfReferenceIssue,
} from "../source/resolve.ts";
import { compilerOptions, runTypeScript } from "./program.ts";
import { typeScriptIssues } from "./diagnostics.ts";

function readReferences(
  root: string,
  explanation: string,
  files: ReadonlyMap<string, string>,
) {
  const graph = new Map<string, Map<string, Set<string>>>();
  let target: string | undefined;
  for (const line of explanation.split(/\r?\n/)) {
    if (/^\S/.test(line)) {
      target = /\.[cm]?tsx?$/.test(line) ? resolve(root, line) : undefined;
      if (target && files.has(target) && !graph.has(target))
        graph.set(target, new Map());
      continue;
    }
    if (!target) continue;
    const match =
      /^\s+(Imported|Type library referenced) via (["'])(.*?)\2 from file '(.*?)'(?: with packageId '.*')?$/.exec(
        line,
      );
    if (!match) continue;
    const [, kind, , specifier, from] = match;
    if (!specifier || !from) continue;
    const source = resolve(root, from);
    if (!files.has(source)) continue;
    const refs = graph.get(source) ?? new Map<string, Set<string>>();
    graph.set(source, refs);
    const key = kind === "Imported" ? specifier : `types:${specifier}`;
    const resolved = refs.get(key) ?? new Set<string>();
    resolved.add(target);
    refs.set(key, resolved);
  }
  return graph;
}

function declarationImports(text: string) {
  const scanner = createScanner(true, undefined, text);
  const imports = new Set<string>();
  let braces = 0;
  const templates: number[] = [];
  while (scanner.scan() !== SyntaxKind.EndOfFile) {
    let token = scanner.getToken();
    if (token === SyntaxKind.TemplateHead) templates.push(braces);
    else if (token === SyntaxKind.OpenBraceToken) braces++;
    else if (token === SyntaxKind.CloseBraceToken) {
      if (templates.at(-1) === braces) {
        token = scanner.reScanTemplateToken(false);
        if (token === SyntaxKind.TemplateTail) templates.pop();
      } else braces--;
    }
    if (
      token !== SyntaxKind.ImportKeyword &&
      token !== SyntaxKind.FromKeyword &&
      token !== SyntaxKind.RequireKeyword
    )
      continue;
    scanner.lookAhead(() => {
      let next = scanner.scan();
      if (
        (token === SyntaxKind.ImportKeyword ||
          token === SyntaxKind.RequireKeyword) &&
        next === SyntaxKind.OpenParenToken
      )
        next = scanner.scan();
      if (next === SyntaxKind.StringLiteral)
        imports.add(scanner.getTokenValue());
    });
  }
  return imports;
}

export async function checkDeclarations(
  sourcePackage: SourcePackage,
  stage: string,
  publicEntry: string,
  declarations: ReadonlyMap<string, string>,
  diagnostics: CompilerIssue[],
) {
  const config = resolve(dirname(stage), "declaration-check.json");
  const declaration = resolve(stage, publicEntry);
  const consumer = resolve(dirname(stage), "entry-consumer.mts");
  const entries = Object.entries(sourcePackage.entries).map(
    ([id, { entry }]) => ({
      id,
      ...entry,
      exposed: sourcePackage.declaration.entries ? id : entry.export,
    }),
  );
  const entrySource = entries[0]?.source ?? "loom.yaml";
  const packageName = JSON.stringify(sourcePackage.package.name);
  const options = {
    ...compilerOptions,
    noEmit: true,
    types: sourcePackage.dependencies.has("@types/node") ? ["node"] : [],
    skipLibCheck: false,
  };
  await writeFile(
    consumer,
    entries
      .map(
        ({ exposed }, i) =>
          `import { ${exposed} as selected${i} } from ${packageName}; void selected${i};\n`,
      )
      .join(""),
  );
  await writeFile(
    config,
    JSON.stringify({
      compilerOptions: {
        ...options,
        paths: { [sourcePackage.package.name]: [declaration] },
      },
      files: [consumer],
    }),
  );
  const result = await runTypeScript(config, stage, "--explainFiles");
  const references = readReferences(stage, result.output, declarations);
  const jsonFiles = new Set(
    (await readdir(stage, { recursive: true, withFileTypes: true }))
      .filter((item) => item.isFile() && item.name.endsWith(".json"))
      .map((item) => resolve(item.parentPath, item.name)),
  );
  jsonFiles.delete(resolve(stage, "package.json"));
  jsonFiles.delete(resolve(stage, "loom.json"));
  const external = new Map<string, Set<string>>();
  const owners = new Map<string, string | undefined>();
  async function ownerOf(file: string) {
    const start = dirname(file);
    if (owners.has(start)) return owners.get(start);
    let owner: string | undefined;
    for (let dir = start; dirname(dir) !== dir; dir = dirname(dir)) {
      try {
        const pkg: { name?: string } = JSON.parse(
          await readFile(resolve(dir, "package.json"), "utf8"),
        );
        if (pkg.name) {
          owner = pkg.name;
          break;
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    owners.set(start, owner);
    return owner;
  }

  for (const [file, source] of declarations) {
    const text = await readFile(file, "utf8");
    const imports = declarationImports(text);
    for (const comment of getLeadingCommentRanges(text, 0) ?? []) {
      if (comment.kind !== SyntaxKind.SingleLineCommentTrivia) continue;
      const directive =
        /^\/\/\/\s*<reference\s[^>]*?\b(types|path)\s*=\s*(["'])(.*?)\2/.exec(
          text.slice(comment.pos, comment.end),
        );
      if (!directive) continue;
      const specifier = directive[3] as string;
      if (directive[1] === "types") imports.add(`types:${specifier}`);
      else checkLocal(specifier, resolve(dirname(file), specifier));
    }
    function checkLocal(specifier: string, target: string) {
      const external = isAbsolute(specifier) || !isWithin(stage, target);
      if (external || !(declarations.has(target) || jsonFiles.has(target)))
        diagnostics.push({
          code: external ? "EXTERNAL_MODULE" : "MISSING_IMPORT",
          file: source,
          message: `Local declaration reference '${specifier}' must resolve to a delivered declaration or JSON data file.`,
          suggestion:
            "Reference a TypeScript module inside this Loom using a relative import.",
        });
    }
    for (const key of imports) {
      const directive = key.startsWith("types:");
      const specifier = directive ? key.slice(6) : key;
      if (specifier.startsWith(".") || isAbsolute(specifier)) {
        const target = resolve(dirname(file), specifier);
        checkLocal(
          specifier,
          /\.d\.m?ts$/.test(target)
            ? target
            : target.replace(/\.(m?)[jt]s$/, ".d.$1ts"),
        );
        continue;
      }
      const name = importPackageName(specifier);
      if (name === sourcePackage.package.name) {
        diagnostics.push(
          selfReferenceIssue(source, specifier, "Declaration reference"),
        );
        continue;
      }
      if (!directive && isBuiltin(specifier)) {
        if (!sourcePackage.dependencies.has("@types/node"))
          diagnostics.push({
            code: "UNDECLARED_DEPENDENCY",
            file: source,
            message: `Declaration import '${specifier}' requires '@types/node' as a consumer dependency.`,
            suggestion: "Add @types/node to dependencies in package.json.",
          });
        continue;
      }
      const keys = external.get(file) ?? new Set<string>();
      keys.add(key);
      external.set(file, keys);
    }
  }
  // Other modules must not introduce ambient types into the public consumer.
  const extra = [...external.keys()].filter((file) => !references.has(file));
  if (extra.length && result.code === 0) {
    const additional = resolve(dirname(stage), "other-declarations.json");
    await writeFile(
      additional,
      JSON.stringify({
        compilerOptions: { ...options, skipLibCheck: true },
        files: extra,
      }),
    );
    const resolved = await runTypeScript(additional, stage, "--explainFiles");
    if (resolved.code !== 0) {
      diagnostics.push(...typeScriptIssues(resolved, stage));
      return;
    }
    for (const [file, refs] of readReferences(
      stage,
      resolved.output,
      declarations,
    ))
      if (!references.has(file)) references.set(file, refs);
  }
  for (const [file, keys] of external) {
    const source = declarations.get(file) ?? entrySource;
    for (const key of keys) {
      const specifier = key.replace(/^types:/, "");
      const name = importPackageName(specifier);
      const targets = references.get(file)?.get(key);
      if (!targets) {
        if (result.code === 0)
          diagnostics.push({
            code: "MISSING_IMPORT",
            file: source,
            message: `Declaration reference '${specifier}' could not be resolved to types.`,
            suggestion:
              "Install the package providing these types and declare it in dependencies.",
          });
        continue;
      }
      const candidates = [
        name,
        `@types/${name.replace(/^@/, "").replace("/", "__")}`,
      ];
      for (const target of targets) {
        const owner = await ownerOf(target);
        if (
          owner &&
          candidates.some(
            (key) => sourcePackage.dependencies.get(key)?.name === owner,
          )
        )
          continue;
        diagnostics.push({
          code: "UNDECLARED_DEPENDENCY",
          file: source,
          message: `Declaration reference '${specifier}' requires '${owner ?? name}' as a consumer package dependency.`,
          suggestion: `Add '${owner ?? name}' or its referenced npm alias to dependencies in package.json.`,
        });
        break;
      }
    }
  }
  if (diagnostics.length) return;
  if (result.code === 0) return { checkSchemas };
  for (const issue of typeScriptIssues(result, stage)) {
    const entry = entries[Number(issue.line) - 1];
    const file =
      issue.file === consumer
        ? (entry?.source ?? entrySource)
        : issue.file && declarations.get(issue.file);
    diagnostics.push({
      code: issue.code,
      file: file ?? "package.json",
      message:
        issue.file === consumer
          ? `The public declaration must export '${entry?.exposed}' as a value.`
          : `Invalid public declaration: ${issue.message}`,
      suggestion: file
        ? "Check the exported types and their dependencies in the source module."
        : "Check the installed type dependencies and their versions.",
    });
  }
  async function checkSchemas(inspected: Inspection["entries"]) {
    const checks = entries.flatMap(({ id, exposed, source, module }, i) => {
      const owner = inspected[id]?.inputSchemaOwner;
      if (!owner) return [];
      const path = {
        module: "inputSchema",
        entry: `${exposed}.inputSchema`,
        component: `${exposed}.component.inputSchema`,
      }[owner];
      const specifier =
        owner === "module" && sourcePackage.declaration.entries
          ? JSON.stringify(`./package/${module.slice(2)}`)
          : packageName;
      const workflow = inspected[id]?.entryKind === "workflow";
      const paths = workflow
        ? [path, path.replace(/inputSchema$/, "outputSchema")]
        : [path];
      return paths.map((path, index) => {
        const key = `${i}_${index}`;
        return {
          source,
          path,
          field: index ? "output" : "input",
          statement: `import * as loom${key} from ${specifier}; const schema${key} = loom${key}.${path}; ${workflow ? "" : `if (schema${key} !== undefined) `}schema${key}.parse satisfies (input: unknown) => unknown;`,
        };
      });
    });
    if (!checks.length) return;
    await writeFile(consumer, checks.map((item) => item.statement).join("\n"));
    // The declarations already passed strict checking before definition loading.
    const result = await runTypeScript(config, stage, "--skipLibCheck");
    if (result.code === 0) return;
    for (const issue of typeScriptIssues(result, stage)) {
      const check = checks[Number(issue.line) - 1];
      if (issue.file !== consumer || !check) {
        diagnostics.push(issue);
        continue;
      }
      diagnostics.push({
        code: issue.code,
        file: check.source,
        message: `The public declaration must expose the ${check.field} schema at '${check.path}'.`,
        suggestion:
          "Expose the schema and its parse method in the exported entry type.",
      });
    }
  }
}
