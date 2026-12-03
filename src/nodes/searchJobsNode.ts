import { searchJobs } from "../tools/jobs/searchJobs";
import { normalizeJobs } from "../tools/jobs/normalizeJobs";
import { AgentState } from "../agent/state";
import { logger } from "../utils/logger";

export const searchJobsNode = async (state: typeof AgentState.State) => {
    const searchQuery = `${state.jobType} ${state.job} jobs in ${state.jobLocation}`
    const response = await searchJobs(searchQuery)

    const { jobs, dropped } = normalizeJobs(response?.data?.jobs);
    if (dropped > 0) {
        logger.warn({ dropped }, "dropped jobs with missing title or description");
    }
    if (jobs.length === 0) {
        throw new Error(`No usable jobs found for query: "${searchQuery}"`);
    }

    return {
        jobResults: jobs
    }
};
