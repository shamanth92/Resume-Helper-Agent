import * as z from "zod";
import type { JSearchJob } from "./types";

// JSearch returns null (or omits the field) for anything it does not know, e.g. logos and salary.
// Our state schema requires strings, so unknown values become "" and bad list items are dropped.
const text = z.preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.string());
const textList = z.preprocess(
    (v) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : undefined),
    z.array(z.string()).optional()
);

// e.g. { Qualifications: [...], Responsibilities: [...] }. JSearch v2 often returns {}.
const highlights = z.preprocess(
    (v) => {
        if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
        return Object.fromEntries(
            Object.entries(v).flatMap(([key, list]) =>
                Array.isArray(list)
                    ? [[key, list.filter((x): x is string => typeof x === "string" && x.trim() !== "")]]
                    : []
            )
        );
    },
    z.record(z.string(), z.array(z.string())).optional()
);

// Fields below job_apply_link are read by the UI (key, employment label, details dialog),
// so they must survive normalization: zod objects drop any key not listed here.
const JobSchema = z.object({
    job_id: text,
    job_title: text,
    employer_name: text,
    employer_logo: text,
    employer_website: text,
    job_employment_type: text,
    job_employment_types: textList,
    job_description: text,
    job_apply_link: text,
    job_location: text,
    job_salary_string: text,
    job_highlights: highlights,
    qualifications: textList,
    responsibilities: textList,
}).transform((job) => ({
    ...job,
    // Always an array, so `job_employment_types[0]` in the UI can never throw
    job_employment_types: job.job_employment_types?.length
        ? job.job_employment_types
        : job.job_employment_type ? [job.job_employment_type] : [],
}));

/**
 * Cleans raw JSearch results into jobs that satisfy our state schema.
 * Jobs without a title or description are dropped: they cannot be ranked or tailored against.
 */
export const normalizeJobs = (raw: unknown): { jobs: JSearchJob[]; dropped: number } => {
    const items = Array.isArray(raw) ? raw : [];
    const jobs: JSearchJob[] = [];
    for (const item of items) {
        const parsed = JobSchema.safeParse(item ?? {});
        if (parsed.success && parsed.data.job_title && parsed.data.job_description) {
            jobs.push(parsed.data);
        }
    }
    return { jobs, dropped: items.length - jobs.length };
};
