import { z } from 'zod';
export declare const inputSchema: z.ZodObject<{
    caseId: z.ZodLiteral<"C">;
    workspace: z.ZodString;
    logs: z.ZodString;
    model: z.ZodDefault<z.ZodString>;
    effort: z.ZodDefault<z.ZodEnum<{
        high: "high";
        low: "low";
        max: "max";
        medium: "medium";
        ultra: "ultra";
        xhigh: "xhigh";
    }>>;
    taskText: z.ZodOptional<z.ZodString>;
    browserPath: z.ZodOptional<z.ZodString>;
    smoke: z.ZodOptional<z.ZodBoolean>;
    gitCommits: z.ZodBoolean;
}, z.core.$strip>;
export declare function invocation(phase?: 'initializer' | 'foundation' | 'advanced' | 'hardening'): {
    readonly inputSchema: z.ZodObject<{
        caseId: z.ZodLiteral<"C">;
        workspace: z.ZodString;
        logs: z.ZodString;
        model: z.ZodDefault<z.ZodString>;
        effort: z.ZodDefault<z.ZodEnum<{
            high: "high";
            low: "low";
            max: "max";
            medium: "medium";
            ultra: "ultra";
            xhigh: "xhigh";
        }>>;
        taskText: z.ZodOptional<z.ZodString>;
        browserPath: z.ZodOptional<z.ZodString>;
        smoke: z.ZodOptional<z.ZodBoolean>;
        gitCommits: z.ZodBoolean;
    }, z.core.$strip>;
    readonly outputSchema: z.ZodUnion<readonly [z.ZodObject<{
        case_id: z.ZodLiteral<"C">;
        workspace: z.ZodString;
        iterations: z.ZodNumber;
        internal_acceptance: z.ZodObject<{
            accepted: z.ZodBoolean;
            scores: z.ZodObject<{
                professional: z.ZodNullable<z.ZodNumber>;
                visual: z.ZodNullable<z.ZodNumber>;
                usability: z.ZodNullable<z.ZodNumber>;
            }, z.core.$strip>;
            defects: z.ZodArray<z.ZodObject<{
                severity: z.ZodEnum<{
                    critical: "critical";
                    major: "major";
                    minor: "minor";
                }>;
                description: z.ZodString;
                evidence: z.ZodString;
            }, z.core.$strip>>;
            requestedChanges: z.ZodArray<z.ZodString>;
        }, z.core.$strip>;
        evaluations: z.ZodArray<z.ZodObject<{
            accepted: z.ZodBoolean;
            scores: z.ZodObject<{
                professional: z.ZodNullable<z.ZodNumber>;
                visual: z.ZodNullable<z.ZodNumber>;
                usability: z.ZodNullable<z.ZodNumber>;
            }, z.core.$strip>;
            defects: z.ZodArray<z.ZodObject<{
                severity: z.ZodEnum<{
                    critical: "critical";
                    major: "major";
                    minor: "minor";
                }>;
                description: z.ZodString;
                evidence: z.ZodString;
            }, z.core.$strip>>;
            requestedChanges: z.ZodArray<z.ZodString>;
        }, z.core.$strip>>;
    }, z.core.$strip>, z.ZodObject<{
        case_id: z.ZodLiteral<"C">;
        execution_type: z.ZodLiteral<"real_model_smoke">;
        phase: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>]>;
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
