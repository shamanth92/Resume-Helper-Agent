import { AgentState } from "../agent/state";
import { interrupt } from "@langchain/langgraph";

export const selectJobNode = async (state: typeof AgentState.State) => {
    // Pauses the graph. The runner sees the interrupt event and reports "waiting_for_input".
    const humanSelectedJob = interrupt({
        message: "Please select a job to tailor your resume for",
        options: state.rankedJobs?.map((job, i) => ({
            value: i + 1,  // Use 1-based indexing (1, 2, 3)
            label: job?.job_title
        }))
    });

    const chosenJob = Number.isInteger(humanSelectedJob)
        ? state.rankedJobs?.[humanSelectedJob - 1]  // Convert back to 0-based for array access
        : undefined;
    if (!chosenJob) {
        throw new Error(`Invalid job selection: ${JSON.stringify(humanSelectedJob)}`);
    }

    return { selectedJob: chosenJob };
};
