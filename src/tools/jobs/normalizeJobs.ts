import * as z from "zod";
import type { JSearchJob } from "./types";

// JSearch returns null (or omits the field) for anything it does not know, e.g. logos and salary.
// Our state schema requires strings, so unknown values become "" and bad list items are dropped.
const text = z.preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.string());
const textList = z.preprocess(
    (v) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : undefined),
    z.array(z.string()).optional()
);

const JobSchema = z.object({
    job_title: text,
    employer_name: text,
    employer_logo: text,
    employer_website: text,
    job_employment_type: text,
    job_description: text,
    job_apply_link: text,
    job_location: text,
    job_salary_string: text,
    qualifications: textList,
    responsibilities: textList,
});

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
