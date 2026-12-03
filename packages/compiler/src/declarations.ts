import { readFile, stat, writeFile } from "node:fs/promises";
import { findPackageJSON, isBuiltin } from "node:module";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  createScanner,
  getLeadingCommentRanges,
  SyntaxKind,
} from "typescript/unstable/ast";
import type { CompilerIssue } from "./contracts.ts";
import type { Project } from "./project/read.ts";
import {
  importPackageName,
  isWithin,
  packagePath,
  selfReferenceIssue,
} from "./project/resolve.ts";
import { runTypeScript, typeScriptIssues } from "./typescript.ts";

function readReferences(
  root: string,
  explanation: string,
  files: ReadonlySet<string>,
) {
  type Targets = Map<string, Set<string>>;
  const graph = new Map<string, { imports: Targets; types: Targets }>();
  let target: string | undefined;
  for (const line of explanation.split(/\r?\n/)) {
    if (/^\S/.test(line)) {
      target = /\.[cm]?tsx?$/.test(line) ? resolve(root, line) : undefined;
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
    const refs = graph.get(source) ?? {
      imports: new Map<string, Set<string>>(),
      types: new Map<string, Set<string>>(),
    };
    graph.set(source, refs);
    const targets = kind === "Imported" ? refs.imports : refs.types;
    const resolved = targets.get(specifier) ?? new Set<string>();
    resolved.add(target);
    targets.set(specifier, resolved);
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
  project: Project,
  stage: string,
  publicEntry: string,
  declarations: ReadonlyMap<string, string>,
  explanation: string,
  diagnostics: CompilerIssue[],
) {
  const dependencies = {
    ...project.package.dependencies,
    ...project.package.optionalDependencies,
    ...project.package.peerDependencies,
  };
  const references = readReferences(
    project.root,
    explanation,
    new Set(declarations.values()),
  );
  const delivered = new Map(
    Array.from(declarations, ([file, source]) => [source, file]),
  );
  const inferred: { file: string; source: string; specifier: string }[] = [];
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

  async function checkProvider(
    source: string,
    specifier: string,
    targets: Iterable<string> | undefined,
  ) {
    const name = importPackageName(specifier);
    if (name === project.package.name) {
      diagnostics.push(
        selfReferenceIssue(source, specifier, "Declaration reference"),
      );
      return;
    }
    const candidates = [
      name,
      `@types/${name.replace(/^@/, "").replace("/", "__")}`,
    ];
    if (!targets) {
      diagnostics.push({
        code: "MISSING_IMPORT",
        file: source,
        message: `Public declaration reference '${specifier}' could not be resolved to types`,
      });
      return;
    }
    for (const target of targets) {
      const owner = await ownerOf(target);
      if (
        !owner ||
        !candidates.some(
          (key) =>
            Object.hasOwn(dependencies, key) &&
            (key === owner ||
              dependencies[key] === `npm:${owner}` ||
              dependencies[key]?.startsWith(`npm:${owner}@`)),
        )
      ) {
        diagnostics.push({
          code: "UNDECLARED_DEPENDENCY",
          file: source,
          message: `Public declaration reference '${specifier}' requires ${owner ? `'${owner}' (or its referenced npm alias)` : "its type provider"} as a consumer package dependency`,
        });
        return;
      }
    }
  }

  for (const [file, source] of declarations) {
    const refs = references.get(source);
    const text = await readFile(file, "utf8");
    const checkLocalTarget = async (specifier: string, target: string) => {
      if (isAbsolute(specifier) || !isWithin(stage, target)) {
        diagnostics.push({
          code: "EXTERNAL_MODULE",
          file: source,
          message: `Local declaration reference '${specifier}' escapes the built package`,
        });
        return;
      }
      const info = await stat(target).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      });
      if (!info?.isFile())
        diagnostics.push({
          code: "MISSING_IMPORT",
          file: source,
          message: `Local declaration reference '${specifier}' is missing from the built package`,
        });
    };
    let rewritten = text;
    for (const comment of getLeadingCommentRanges(text, 0) ?? []) {
      if (comment.kind !== SyntaxKind.SingleLineCommentTrivia) continue;
      const directive =
        /^\/\/\/\s*<reference\s[^>]*?\b(types|path)\s*=\s*(["'])(.*?)\2/.exec(
          text.slice(comment.pos, comment.end),
        );
      if (!directive) continue;
      const specifier = directive[3] as string;
      if (directive[1] === "path") {
        const target = resolve(dirname(file), specifier);
        // tsc can emit a preserved directive relative to the original declaration outside the stage.
        const original = /\.d\.[cm]?ts$/.test(source)
          ? resolve(dirname(source), specifier)
          : target;
        const packaged = delivered.get(original);
        if (!isAbsolute(specifier) && packaged && packaged !== target) {
          const end =
            comment.pos +
            (rewritten.length - text.length) +
            directive[0].length -
            1;
          rewritten =
            rewritten.slice(0, end - specifier.length) +
            packagePath(relative(dirname(file), packaged)) +
            rewritten.slice(end);
        } else await checkLocalTarget(specifier, target);
      } else {
        const targets = refs?.types.get(specifier);
        if (targets && specifier.startsWith(".")) {
          for (const target of targets)
            await checkLocalTarget(
              specifier,
              resolve(stage, relative(project.root, target)),
            );
        } else {
          await checkProvider(source, specifier, targets);
        }
      }
    }
    if (rewritten !== text) await writeFile(file, rewritten);
    for (const specifier of declarationImports(text)) {
      if (isBuiltin(specifier)) {
        if (!Object.hasOwn(dependencies, "@types/node"))
          diagnostics.push({
            code: "UNDECLARED_DEPENDENCY",
            file: source,
            message: `Public declaration import '${specifier}' requires '@types/node' as a consumer package dependency`,
          });
      } else if (specifier.startsWith(".") || isAbsolute(specifier)) {
        const target = resolve(dirname(file), specifier);
        await checkLocalTarget(
          specifier,
          /\.d\.[cm]?ts$/.test(target)
            ? target
            : target.replace(/\.([cm]?)[jt]s$/, ".d.$1ts"),
        );
      } else {
        const targets = refs?.imports.get(specifier);
        if (!targets && !/\.d\.[cm]?ts$/.test(source))
          inferred.push({ file, source, specifier });
        else await checkProvider(source, specifier, targets);
      }
    }
  }
  const config = resolve(dirname(stage), "declaration-check.json");
  if (inferred.length) {
    // Inferred imports may also belong to modules outside the public entry graph.
    const files = new Set(inferred.map(({ file }) => file));
    await writeFile(
      config,
      JSON.stringify({
        compilerOptions: {
          module: "NodeNext",
          types: [],
          noEmit: true,
          skipLibCheck: true,
        },
        files: [...files],
      }),
    );
    const result = await runTypeScript(config, stage, "--explainFiles");
    if (result.code !== 0) {
      diagnostics.push(...typeScriptIssues(result, stage));
      return;
    }
    const emitted = readReferences(stage, result.output, files);
    for (const { file, source, specifier } of inferred)
      await checkProvider(
        source,
        specifier,
        emitted.get(file)?.imports.get(specifier),
      );
  }
  if (diagnostics.length) return;
  const types: string[] = [];
  if (Object.hasOwn(dependencies, "@types/node")) {
    try {
      if (findPackageJSON("@types/node", pathToFileURL(config)))
        types.push("node");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ERR_MODULE_NOT_FOUND")
        throw error;
    }
  }
  await writeFile(
    config,
    JSON.stringify({
      compilerOptions: {
        module: "NodeNext",
        target: "ES2022",
        lib: ["ES2022", "DOM"],
        types,
        strict: true,
        exactOptionalPropertyTypes: true,
        noEmit: true,
        skipLibCheck: false,
      },
      files: [resolve(stage, publicEntry)],
    }),
  );
  const result = await runTypeScript(config, stage);
  if (result.code === 0) return;
  for (const issue of typeScriptIssues(result, stage)) {
    const { file } = issue;
    const source =
      file && isWithin(stage, file)
        ? (declarations.get(file) ??
          resolve(project.root, relative(stage, file)))
        : undefined;
    // Positions in emitted declarations need not match the author's source.
    const generated = source && !/\.d\.[cm]?ts$/.test(source);
    diagnostics.push({
      ...(generated ? { code: issue.code } : issue),
      file: source ?? file ?? resolve(project.root, "package.json"),
      message: `Invalid public declaration: ${issue.message}`,
      suggestion: source
        ? "Correct the type or re-export in the source or handwritten declaration. If stripInternal removed a required type, remove its @internal tag or stop using it in the public API."
        : "Check that the installed type dependencies and their versions support this public API.",
    });
  }
}
