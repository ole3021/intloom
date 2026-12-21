import { packageIdentitySchema } from "@intloom/loom-sdk/framework";
import { z } from "zod";

// The control route must stay usable when a client cannot decode business responses.
export const kernelControlVersion = 1;
export const controlPrefix = `/control/v${kernelControlVersion}/`;
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const releaseSchema = z.strictObject({
  kernelVersion: packageIdentitySchema.shape.version,
  buildId: digest,
  runtimeId: digest,
});
export type KernelRelease = z.infer<typeof releaseSchema>;
export const handoffSchema = z.strictObject({
  upgradeId: z.uuid(),
  target: releaseSchema,
});
export type KernelHandoff = z.infer<typeof handoffSchema>;
export const affectedRunSchema = z.strictObject({
  runId: z.uuid(),
  name: z.string().min(1),
  kind: z.enum(["code", "agent", "workflow"]),
  action: z.enum(["pause", "terminate", "wait"]),
  step: z.string().optional(),
  needsEnvironment: z.boolean().optional(),
});
export type AffectedRun = z.infer<typeof affectedRunSchema>;
export const impactSchema = z.strictObject({
  runs: affectedRunSchema.array(),
  busy: z.boolean(),
});
export const upgradeRequestSchema = handoffSchema.extend({
  approved: affectedRunSchema.array(),
});
export type UpgradeRequest = z.infer<typeof upgradeRequestSchema>;
export const upgradeReportSchema = z.strictObject({
  upgradeId: z.uuid(),
  resumed: z.array(z.uuid()),
  paused: z.array(z.strictObject({ runId: z.uuid(), message: z.string() })),
});
export type UpgradeReport = z.infer<typeof upgradeReportSchema>;
export const stopRequestSchema = z.strictObject({ force: z.boolean() });
export const stopResultSchema = z.strictObject({
  status: z.enum(["stopped", "confirmation-required"]),
});
export const upgradeResultSchema = z.strictObject({
  status: z.literal("stopped"),
  upgradeId: z.uuid(),
});

export type KernelUpgradePlan = {
  readonly instanceId: string;
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly legacy: boolean;
  readonly runs: readonly AffectedRun[];
  readonly busy: boolean;
};
