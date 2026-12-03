export type AgentStatus = "running" | "parsing_resume" | "searching_jobs" | "gap_analysis" | "ranking_jobs" | "tailoring_resume" | "waiting_for_input" | "completed" | "failed";

export interface ExecutionState {
    status: AgentStatus;
    currentNode?: string;
    data: {
        resumeData?: any;
        jobResults?: any;
        rankedJobs?: any;
        selectedJob?: any;
        tailoredResume?: any;
        gapAnalysis?: any;
        /** S3 key of the generated resume. Never a URL: signed URLs are minted per request. */
        outputKey?: string;
    },
    error?: string;
    startedAt: Date;
    updatedAt: Date;
}