import { readFile, writeFile, readdir } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { dirname, isAbsolute, resolve } from "node:path";
import {
  createScanner,
  getLeadingCommentRanges,
  SyntaxKind,
} from "typescript/unstable/ast";
import type { CompilerIssue } from "../contracts.ts";
import type { InputSchemaOwner } from "../components/inspect.ts";
import type { SourcePackage } from "../project/source.ts";
import {
  importPackageName,
  isWithin,
  selfReferenceIssue,
} from "../project/resolve.ts";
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
  project: SourcePackage,
  stage: string,
  publicEntry: string,
  declarations: ReadonlyMap<string, string>,
  diagnostics: CompilerIssue[],
) {
  const config = resolve(dirname(stage), "declaration-check.json");
  const declaration = resolve(stage, publicEntry);
  const consumer = resolve(dirname(stage), "entry-consumer.mts");
  const entrySource = project.entry.source;
  const packageName = JSON.stringify(project.package.name);
  const options = {
    ...compilerOptions,
    noEmit: true,
    types: project.dependencies.has("@types/node") ? ["node"] : [],
    skipLibCheck: false,
  };
  await writeFile(
    consumer,
    `import { ${project.entry.export} as selected } from ${packageName};\nvoid selected;\n`,
  );
  await writeFile(
    config,
    JSON.stringify({
      compilerOptions: {
        ...options,
        paths: { [project.package.name]: [declaration] },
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
      if (name === project.package.name) {
        diagnostics.push(
          selfReferenceIssue(source, specifier, "Declaration reference"),
        );
        continue;
      }
      if (!directive && isBuiltin(specifier)) {
        if (!project.dependencies.has("@types/node"))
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
            (key) => project.dependencies.get(key)?.name === owner,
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
  if (result.code === 0) return { checkInputSchema };
  for (const issue of typeScriptIssues(result, stage)) {
    const file =
      issue.file === consumer
        ? entrySource
        : issue.file && declarations.get(issue.file);
    diagnostics.push({
      code: issue.code,
      file: file ?? "package.json",
      message:
        issue.file === consumer
          ? `The public declaration must export '${project.entry.export}' as a value.`
          : `Invalid public declaration: ${issue.message}`,
      suggestion: file
        ? "Check the exported types and their dependencies in the source module."
        : "Check the installed type dependencies and their versions.",
    });
  }
  async function checkInputSchema(owner: InputSchemaOwner) {
    const path = {
      module: "inputSchema",
      entry: `${project.entry.export}.inputSchema`,
      exec: `${project.entry.export}.exec.inputSchema`,
    }[owner];
    await writeFile(
      consumer,
      [
        `import * as loom from ${packageName};`,
        `const schema = loom.${path};`,
        "if (schema !== undefined) schema.parse satisfies (input: unknown) => unknown;",
      ].join("\n"),
    );
    // The declarations already passed strict checking before definition loading.
    const result = await runTypeScript(config, stage, "--skipLibCheck");
    if (result.code === 0) return;
    for (const issue of typeScriptIssues(result, stage)) {
      if (issue.file !== consumer) {
        diagnostics.push(issue);
        continue;
      }
      diagnostics.push({
        code: issue.code,
        file: entrySource,
        message: `The public declaration must expose the input schema at '${path}'.`,
        suggestion:
          "Expose the input schema and its parse method in the exported entry type.",
      });
    }
  }
}
