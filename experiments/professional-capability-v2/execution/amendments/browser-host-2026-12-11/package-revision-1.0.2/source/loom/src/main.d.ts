export { inputSchema } from './adapter.js';
declare const _default: {
    readonly inputSchema: import("zod").ZodObject<{
        caseId: import("zod").ZodLiteral<"C">;
        workspace: import("zod").ZodString;
        logs: import("zod").ZodString;
        model: import("zod").ZodDefault<import("zod").ZodString>;
        effort: import("zod").ZodDefault<import("zod").ZodEnum<{
            high: "high";
            low: "low";
            max: "max";
            medium: "medium";
            ultra: "ultra";
            xhigh: "xhigh";
        }>>;
        taskText: import("zod").ZodOptional<import("zod").ZodString>;
        browserPath: import("zod").ZodOptional<import("zod").ZodString>;
        smoke: import("zod").ZodOptional<import("zod").ZodBoolean>;
        gitCommits: import("zod").ZodBoolean;
    }, import("zod/v4/core").$strip>;
    readonly outputSchema: import("zod").ZodUnion<readonly [import("zod").ZodObject<{
        case_id: import("zod").ZodLiteral<"C">;
        workspace: import("zod").ZodString;
        iterations: import("zod").ZodNumber;
        internal_acceptance: import("zod").ZodObject<{
            accepted: import("zod").ZodBoolean;
            scores: import("zod").ZodObject<{
                professional: import("zod").ZodNullable<import("zod").ZodNumber>;
                visual: import("zod").ZodNullable<import("zod").ZodNumber>;
                usability: import("zod").ZodNullable<import("zod").ZodNumber>;
            }, import("zod/v4/core").$strip>;
            defects: import("zod").ZodArray<import("zod").ZodObject<{
                severity: import("zod").ZodEnum<{
                    critical: "critical";
                    major: "major";
                    minor: "minor";
                }>;
                description: import("zod").ZodString;
                evidence: import("zod").ZodString;
            }, import("zod/v4/core").$strip>>;
            requestedChanges: import("zod").ZodArray<import("zod").ZodString>;
        }, import("zod/v4/core").$strip>;
        evaluations: import("zod").ZodArray<import("zod").ZodObject<{
            accepted: import("zod").ZodBoolean;
            scores: import("zod").ZodObject<{
                professional: import("zod").ZodNullable<import("zod").ZodNumber>;
                visual: import("zod").ZodNullable<import("zod").ZodNumber>;
                usability: import("zod").ZodNullable<import("zod").ZodNumber>;
            }, import("zod/v4/core").$strip>;
            defects: import("zod").ZodArray<import("zod").ZodObject<{
                severity: import("zod").ZodEnum<{
                    critical: "critical";
                    major: "major";
                    minor: "minor";
                }>;
                description: import("zod").ZodString;
                evidence: import("zod").ZodString;
            }, import("zod/v4/core").$strip>>;
            requestedChanges: import("zod").ZodArray<import("zod").ZodString>;
        }, import("zod/v4/core").$strip>>;
    }, import("zod/v4/core").$strip>, import("zod").ZodObject<{
        case_id: import("zod").ZodLiteral<"C">;
        execution_type: import("zod").ZodLiteral<"real_model_smoke">;
        phase: import("zod").ZodNullable<import("zod").ZodString>;
    }, import("zod/v4/core").$strip>]>;
    readonly fn: (this: void, input: {
        caseId: "C";
        workspace: string;
        logs: string;
        model: string;
        effort: "high" | "low" | "max" | "medium" | "ultra" | "xhigh";
        taskText?: string | undefined;
        browserPath?: string | undefined;
        smoke?: boolean | undefined;
        gitCommits: boolean;
    }, context: import("@intloom/loom-sdk").CodeContext) => Promise<any>;
} & {
    readonly kind: "code";
};
export default _default;
