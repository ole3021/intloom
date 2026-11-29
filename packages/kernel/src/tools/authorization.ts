import type { LoomInput, ProcessInput } from "@intloom/loom-sdk";
import { isWithin, projectConfigFile, resolvePath } from "../paths.ts";
import { LoomError } from "../errors.ts";
import type {
  AuthorizationAnswer,
  AuthorizationRequest,
} from "../runs/contracts.ts";

export class Authorization {
  readonly #grants: AuthorizationRequest[] = [];
  constructor(
    private readonly options: {
      dataDir: string;
      workDir: string;
      tempDir: string;
      installationDir: string;
      input: Pick<LoomInput, "files" | "folders">;
      project?: { directory: string; configuration: string };
      ask: (
        executionId: string,
        request: AuthorizationRequest,
        signal: AbortSignal,
      ) => Promise<AuthorizationAnswer>;
    },
  ) {}

  async path(
    executionId: string,
    path: string,
    operation: "read" | "write" | "create" | "remove",
    signal: AbortSignal,
    followFinal = true,
  ): Promise<string> {
    signal.throwIfAborted();
    const { workDir, tempDir, dataDir, installationDir, input, project } =
      this.options;
    const target = await resolvePath(path, workDir, followFinal);
    const managed =
      isWithin(tempDir, target) ||
      (isWithin(dataDir, workDir) && isWithin(workDir, target));
    const ownPackage = isWithin(installationDir, target);
    if (
      (isWithin(dataDir, target) &&
        !managed &&
        !(operation === "read" && ownPackage)) ||
      (operation !== "read" && (isWithin(target, dataDir) || ownPackage)) ||
      (operation === "create" && !isWithin(workDir, target))
    ) {
      throw new LoomError(
        "authorization",
        `File operation is outside the permitted area: ${target}`,
      );
    }
    const readable =
      operation === "read" &&
      (ownPackage ||
        input.files?.includes(target) ||
        input.folders?.some((root) => isWithin(root, target)));
    const projectConfiguration =
      project !== undefined &&
      (target === project.configuration ||
        target === projectConfigFile(project.directory));
    const projectDefault =
      project !== undefined &&
      isWithin(project.directory, target) &&
      (operation === "read" ||
        (operation === "write" && !projectConfiguration));
    if (
      (operation !== "create" || projectConfiguration) &&
      !managed &&
      !readable &&
      !projectDefault
    ) {
      const action =
        operation === "create" || (operation === "remove" && !project)
          ? "write"
          : operation;
      const request = {
        kind: "path",
        path: target,
        operation: action,
      } as const;
      if (
        !this.#grants.some(
          (grant) =>
            grant.kind === "path" &&
            grant.operation === action &&
            isWithin(grant.path, target),
        )
      ) {
        await this.approve(executionId, request, signal);
      }
    }
    signal.throwIfAborted();
    return target;
  }

  async command(
    executionId: string,
    input: ProcessInput,
    signal: AbortSignal,
  ): Promise<ProcessInput> {
    const cwd = await resolvePath(input.cwd, this.options.workDir);
    const request: AuthorizationRequest = {
      kind: "command",
      command: input.command,
      args: input.args,
      cwd,
      ...(input.env === undefined
        ? {}
        : {
            env: Object.fromEntries(
              Object.entries(input.env).sort(([a], [b]) => a.localeCompare(b)),
            ),
          }),
    };
    if (
      !this.#grants.some(
        (grant) =>
          grant.kind === "command" &&
          JSON.stringify(grant) === JSON.stringify(request),
      )
    )
      await this.approve(executionId, request, signal);
    signal.throwIfAborted();
    return { ...input, cwd };
  }

  private async approve(
    executionId: string,
    request: AuthorizationRequest,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    const answer = await this.options.ask(executionId, request, signal);
    signal.throwIfAborted();
    if (answer === "deny")
      throw new LoomError(
        "authorization",
        request.kind === "path"
          ? `Access denied: ${request.operation} ${request.path}`
          : `Command denied: ${request.command}`,
      );
    if (answer === "run") this.#grants.push(request);
  }
}
