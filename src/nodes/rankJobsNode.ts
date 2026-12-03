import { AgentState } from "../agent/state";
import { doEmbeddings } from "../tools/embeddings";
import { cosineSimilarity } from "../tools/cosineSimilarity";

export const rankJobsNode = async (state: typeof AgentState.State) => {
    // The schema allows undefined entries; drop them so embedding indexes line up with jobs
    const jobs = (state.jobResults ?? []).filter((job): job is NonNullable<typeof job> => !!job);
    if (jobs.length === 0 || !state.resumeData) {
        throw new Error("Cannot rank jobs: no job results or resume data");
    }
    const { resumeEmbedding, jobEmbeddings } = await doEmbeddings(jobs, state.resumeData);

    const rankedJobs = jobs.map((job, i) => ({
        ...job,
        similarity: cosineSimilarity(resumeEmbedding, jobEmbeddings[i])
    }))
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, 3);

    return { rankedJobs };
};
