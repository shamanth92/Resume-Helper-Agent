import type { AgentStatus, ExecutionState } from "../apis/agentTypes";

/** The only part of StateManager the reporter needs (keeps it testable without Redis). */
export interface ExecutionStore {
    getState(threadId: string): Promise<ExecutionState | null>;
    setState(threadId: string, state: ExecutionState): Promise<void>;
}

type DataKey = keyof ExecutionState["data"];

interface NodeProgress {
    /** Status shown while this node runs. Undefined: reported by another event (see `interrupted`). */
    running?: AgentStatus;
    /** Graph-state fields this node produces that are mirrored into the API view. */
    outputs: DataKey[];
}

/** Graph order, so finishing one node can announce the next one as running. */
const FLOW = [
    "parseResume", "searchJobs", "rankJobs", "selectJob", "analyzeGap", "tailorResume", "generateDocument",
] as const;

export const NODE_PROGRESS: Record<(typeof FLOW)[number], NodeProgress> = {
    parseResume: { running: "parsing_resume", outputs: ["resumeData"] },
    searchJobs: { running: "searching_jobs", outputs: ["jobResults"] },
    rankJobs: { running: "ranking_jobs", outputs: ["rankedJobs"] },
    // "waiting_for_input" is set by the interrupt event, once the graph has actually paused
    selectJob: { outputs: ["selectedJob"] },
    analyzeGap: { running: "gap_analysis", outputs: ["gapAnalysis"] },
    tailorResume: { running: "tailoring_resume", outputs: ["tailoredResume"] },
    // No dedicated status, so clients keep seeing "tailoring_resume" until completion
    generateDocument: { outputs: ["outputKey"] },
};

type NodeName = keyof typeof NODE_PROGRESS;
const isNodeName = (name: string): name is NodeName => name in NODE_PROGRESS;

const INTERRUPT_KEY = "__interrupt__";

/**
 * Mirrors graph progress into the API-facing execution state (Redis).
 *
 * This is the only writer of that state while a run is in flight, so nodes stay
 * pure (state in, partial state out) and there are no concurrent read-modify-write
 * races. Feed it the chunks of `graph.stream(..., { streamMode: "updates" })`.
 */
export class ProgressReporter {
    constructor(private readonly store: ExecutionStore, private readonly threadId: string) {}

    /** Single place that merges a change into the stored state. */
    private async patch(change: Partial<Omit<ExecutionState, "data">> & { data?: ExecutionState["data"] }) {
        const current = await this.store.getState(this.threadId);
        if (!current) return;
        await this.store.setState(this.threadId, {
            ...current,
            ...change,
            data: { ...current.data, ...change.data },
            updatedAt: new Date(),
        });
    }

    async started(node: NodeName) {
        const running = NODE_PROGRESS[node].running;
        await this.patch({ currentNode: node, ...(running && { status: running }) });
    }

    async nodeCompleted(node: NodeName, update: Record<string, unknown> | null | undefined) {
        const data: ExecutionState["data"] = {};
        for (const key of NODE_PROGRESS[node].outputs) {
            const value = update?.[key];
            if (value !== undefined) (data as Record<string, unknown>)[key] = value;
        }

        const next = FLOW[FLOW.indexOf(node) + 1] as NodeName | undefined;
        const nextStatus = next && NODE_PROGRESS[next].running;
        await this.patch({
            data,
            ...(next && { currentNode: next }),
            ...(nextStatus && { status: nextStatus }),
        });
    }

    async interrupted() {
        await this.patch({ currentNode: "selectJob", status: "waiting_for_input" });
    }

    async completed() {
        await this.patch({ status: "completed" });
    }

    async failed(error: unknown) {
        await this.patch({ status: "failed", error: error instanceof Error ? error.message : "Unknown error" });
    }

    /**
     * Handles one "updates" chunk: `{ nodeName: output }` per finished node, or
     * `{ __interrupt__: [...] }` when the graph pauses. Returns true if it paused.
     */
    async handleChunk(chunk: Record<string, unknown>): Promise<boolean> {
        let paused = false;
        for (const [key, value] of Object.entries(chunk)) {
            if (key === INTERRUPT_KEY) {
                await this.interrupted();
                paused = true;
            } else if (isNodeName(key)) {
                await this.nodeCompleted(key, value as Record<string, unknown> | null | undefined);
            }
        }
        return paused;
    }
}
