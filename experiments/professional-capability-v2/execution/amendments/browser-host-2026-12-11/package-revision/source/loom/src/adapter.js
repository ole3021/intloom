import { code } from '@intloom/loom-sdk';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
const absolutePath = z.string().min(1).refine(isAbsolute, 'Expected an absolute filesystem path');
export const inputSchema = z.object({
    caseId: z.literal('C'),
    workspace: absolutePath,
    logs: absolutePath,
    model: z.string().min(1).default('gpt-6.2-astra'),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']).default('xhigh'),
    taskText: z.string().optional(),
    browserPath: absolutePath.optional(),
    smoke: z.boolean().optional(),
    gitCommits: z.boolean(),
});
const checkSchema = z.object({ passed: z.boolean(), exit_code: z.number().int() });
const reviewSchema = z.object({
    accepted: z.boolean(),
    scores: z.object({ professional: z.number().min(0).max(5).nullable(), visual: z.number().min(0).max(5).nullable(), usability: z.number().min(0).max(5).nullable() }),
    defects: z.array(z.object({ severity: z.enum(['critical', 'major', 'minor']), description: z.string(), evidence: z.string() })),
    requestedChanges: z.array(z.string()),
});
const summarySchema = z.object({ case_id: z.literal('C'), workspace: absolutePath, iterations: z.number().int(), internal_acceptance: reviewSchema, evaluations: z.array(reviewSchema) });
const smokeSchema = z.object({ case_id: z.literal('C'), execution_type: z.literal('real_model_smoke'), phase: z.string().nullable() });
const outputSchema = z.union([summarySchema, smokeSchema]);
export function invocation(phase) {
    return code({
        inputSchema,
        outputSchema,
        async fn(input, context) {
            if (context.mode === 'chat')
                throw new Error('This capability requires a Run');
            context.signal.throwIfAborted();
            const inputFile = join(context.tempDir, 'harness-' + (phase ?? 'full') + '.input.json');
            await context.fs.write({ path: inputFile, content: JSON.stringify(input) });
            const script = fileURLToPath(new URL('../resources/harness/main.mjs', import.meta.url));
            const args = [script, '--input', inputFile];
            if (phase)
                args.push('--phase', phase);
            const receipt = await context.process.run({
                command: process.execPath,
                args,
                cwd: input.workspace,
                maxOutputBytes: 1024 * 1024,
            });
            if (receipt.status !== 'exited' || receipt.exitCode !== 0) {
                throw new Error('Professional harness failed (' + receipt.status + ', exit ' + receipt.exitCode + '); inspect ' + input.logs);
            }
            if (receipt.truncated)
                throw new Error('Professional harness result exceeded the process output limit');
            const finalLine = receipt.stdout.trim().split(/\r?\n/).at(-1);
            if (!finalLine)
                throw new Error('Professional harness returned no summary');
            return JSON.parse(finalLine);
        },
    });
}
//# sourceMappingURL=adapter.js.map