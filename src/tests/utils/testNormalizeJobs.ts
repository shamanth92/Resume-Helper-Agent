import { normalizeJobs } from "../../tools/jobs/normalizeJobs";
import { JobResultsSchema } from "../../agent/state";

let failures = 0;
const check = (ok: boolean, name: string) => {
    console.log(`${ok ? "✓" : "✗"} ${name}`);
    if (!ok) failures++;
};

const raw = [
    { job_title: " Engineer ", employer_name: "Acme", employer_logo: null, employer_website: null,
      job_employment_type: "FULLTIME", job_description: "Build things", job_apply_link: "https://a.b",
      job_location: null, job_salary_string: null, qualifications: ["TS", null, 5, " "], responsibilities: null },
    { job_title: "No description", job_description: null },
    { job_title: null, job_description: "x" },
    null,
    "garbage",
];

const { jobs, dropped } = normalizeJobs(raw);
check(jobs.length === 1 && dropped === 4, "keeps usable job, drops 4 unusable");
check(jobs[0].job_title === "Engineer", "trims strings");
check(jobs[0].employer_logo === "" && jobs[0].job_salary_string === "", "null fields become empty strings");
check(JSON.stringify(jobs[0].qualifications) === '["TS"]', "bad list items removed");
check(jobs[0].responsibilities === undefined, "null list becomes undefined");
check(JobResultsSchema.safeParse(jobs[0]).success, "result satisfies the state schema");
check(normalizeJobs(undefined).jobs.length === 0, "non-array input yields no jobs");

// Fields the UI reads must survive normalization
const full = normalizeJobs([{
    job_id: "abc", job_title: "Dev", job_description: "d", job_employment_type: "Full-time",
    job_employment_types: ["FULLTIME", "CONTRACTOR"],
    job_highlights: { Qualifications: ["TS", 5], Responsibilities: ["Build"], Junk: "nope" },
}]).jobs[0];
check(full.job_id === "abc", "job_id is kept");
check(JSON.stringify(full.job_employment_types) === '["FULLTIME","CONTRACTOR"]', "job_employment_types is kept");
check(JSON.stringify(full.job_highlights) === '{"Qualifications":["TS"],"Responsibilities":["Build"]}', "job_highlights kept, bad entries dropped");
check(JobResultsSchema.safeParse(full).success, "job with highlights satisfies the state schema");

const bare = normalizeJobs([{ job_title: "Dev", job_description: "d", job_employment_type: "Full-time", job_highlights: {} }]).jobs[0];
check(JSON.stringify(bare.job_employment_types) === '["Full-time"]', "employment types fall back to the single type");
check(JSON.stringify(bare.job_highlights) === "{}", "empty highlights stay an empty object");
const none = normalizeJobs([{ job_title: "Dev", job_description: "d" }]).jobs[0];
check(Array.isArray(none.job_employment_types) && none.job_employment_types.length === 0, "employment types is always an array");

if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
console.log("\n✅ Job normalization verified");
