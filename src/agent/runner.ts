import { Command } from "@langchain/langgraph";
import { getGraph } from "./graph";
import { ProgressReporter } from "./progress";
import { StateManager } from "../apis/services/stateManager";
import { threadLogger } from "../utils/logger";

const buildConfig = (threadId: string) => ({
    configurable: { thread_id: threadId },
    // One event per finished node, plus an event when the graph pauses at an interrupt
    streamMode: "updates" as const,
});

/**
 * Drives the graph and reports progress. Nodes know nothing about Redis or HTTP:
 * every status/data write for a run in flight happens here, via the reporter.
 * Returns true if the run paused for human input, false if it ran to completion.
 */
const streamAndReportProgress = async (
    input: unknown,
    threadId: string,
    stateManager: StateManager
): Promise<boolean> => {
    const reporter = new ProgressReporter(stateManager, threadId);

    try {
        const graph = await getGraph();
        let paused = false;

        const stream = await graph.stream(input as never, buildConfig(threadId));
        for await (const chunk of stream) {
            if (await reporter.handleChunk(chunk as Record<string, unknown>)) {
                paused = true;
            }
        }

        if (!paused) {
            await reporter.completed();
        }
        return paused;
    } catch (error) {
        threadLogger(threadId).error({ err: error }, "agent run failed");
        await reporter.failed(error);
        throw error;
    }
};

export const runGraph = async (initialState: {
    resume: string;
    job: string;
    jobType: string;
    jobLocation: string;
    threadId: string;
    stateManager: StateManager;
}) => {
    const { threadId, stateManager, ...input } = initialState;
    threadLogger(threadId).info("agent run started");

    // The first node starts immediately, so announce it before the first event arrives
    await new ProgressReporter(stateManager, threadId).started("parseResume");

    const paused = await streamAndReportProgress(input, threadId, stateManager);
    threadLogger(threadId).info({ paused }, paused ? "agent paused for job selection" : "agent run completed");
    return { paused };
};

export type ResumeCheck =
    | { ok: true }
    | { ok: false; status: 400 | 404 | 409; error: string };

/**
 * Verifies a thread can be resumed with the given selection: its checkpoint
 * exists in Postgres, it is paused at job selection, and the choice is in range.
 */
export const checkResumable = async (
    threadId: string,
    selectedJobIndex: unknown,
    stateManager: StateManager
): Promise<ResumeCheck> => {
    const execution = await stateManager.getState(threadId);
    if (!execution) {
        return { ok: false, status: 404, error: "Thread not found" };
    }
    if (execution.status !== "waiting_for_input") {
        return { ok: false, status: 409, error: `Thread is not waiting for a selection (status: ${execution.status})` };
    }

    const graph = await getGraph();
    const snapshot = await graph.getState({ configurable: { thread_id: threadId } });
    if (!snapshot?.next?.includes("selectJob")) {
        return { ok: false, status: 404, error: "No paused checkpoint found for this thread" };
    }

    const jobCount = snapshot.values?.rankedJobs?.length ?? 0;
    if (!Number.isInteger(selectedJobIndex) || (selectedJobIndex as number) < 1 || (selectedJobIndex as number) > jobCount) {
        return { ok: false, status: 400, error: `selectedJobIndex must be an integer between 1 and ${jobCount}` };
    }

    return { ok: true };
};

export const resumeGraph = async (
    threadId: string,
    selectedJobIndex: number,
    stateManager: StateManager
) => {
    threadLogger(threadId).info({ selectedJobIndex }, "agent run resumed");

    const paused = await streamAndReportProgress(new Command({ resume: selectedJobIndex }), threadId, stateManager);
    threadLogger(threadId).info({ paused }, paused ? "agent paused again" : "agent run completed");
    return { paused };
};
