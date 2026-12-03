import * as z from "zod";

const shortText = (field: string) =>
    z.string({ error: `${field} is required` }).trim().min(1, `${field} is required`).max(200, `${field} is too long`);

export const MAX_RESUME_CHARS = 50_000;

export const startAgentSchema = z.object({
    resumeText: z.string({ error: "resumeText is required" })
        .trim()
        .min(1, "resumeText is required")
        .max(MAX_RESUME_CHARS, `resumeText must be at most ${MAX_RESUME_CHARS} characters`),
    job: shortText("job"),
    jobType: shortText("jobType"),
    jobLocation: shortText("jobLocation"),
});

export const threadIdSchema = z.string({ error: "threadId is required" })
    .trim()
    .min(1, "threadId is required")
    .max(200, "threadId is too long");

export const selectJobSchema = z.object({
    threadId: threadIdSchema,
    selectedJobIndex: z.number({ error: "selectedJobIndex must be a number" })
        .int("selectedJobIndex must be an integer")
        .min(1, "selectedJobIndex must be at least 1"),
});

export const statusQuerySchema = z.object({
    threadId: threadIdSchema,
});
