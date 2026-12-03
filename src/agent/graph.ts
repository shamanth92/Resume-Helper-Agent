import { StateGraph, START, END, BaseCheckpointSaver } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { AgentState } from "./state";
import { logger } from "../utils/logger";
import {
    parseResumeNode,
    searchJobsNode,
    rankJobsNode,
    selectJobNode,
    analyzeGapNode,
    tailorResumeNode,
    generateDocumentNode
} from "../nodes";

/**
 * Builds the agent graph with the given checkpointer.
 * Exported separately so tests can use an in-memory saver.
 */
export const buildGraph = (checkpointer: BaseCheckpointSaver) =>
    new StateGraph(AgentState)
        .addNode("parseResume", parseResumeNode)
        .addNode("searchJobs", searchJobsNode)
        .addNode("rankJobs", rankJobsNode)
        .addNode("selectJob", selectJobNode)
        .addNode("analyzeGap", analyzeGapNode)
        .addNode("tailorResume", tailorResumeNode)
        .addNode("generateDocument", generateDocumentNode)
        .addEdge(START, "parseResume")
        .addEdge("parseResume", "searchJobs")
        .addEdge("searchJobs", "rankJobs")
        .addEdge("rankJobs", "selectJob")
        .addEdge("selectJob", "analyzeGap")
        .addEdge("analyzeGap", "tailorResume")
        .addEdge("tailorResume", "generateDocument")
        .addEdge("generateDocument", END)
        .compile({ checkpointer });

type AgentGraph = ReturnType<typeof buildGraph>;

let checkpointer: PostgresSaver | null = null;
let graphPromise: Promise<AgentGraph> | null = null;

const initGraph = async (): Promise<AgentGraph> => {
    const connString = process.env.DATABASE_URL;
    if (!connString) {
        throw new Error("DATABASE_URL is required for the Postgres checkpointer");
    }

    const saver = PostgresSaver.fromConnString(connString);
    // Creates the checkpoint tables on first run and applies migrations (idempotent).
    await saver.setup();
    checkpointer = saver;
    logger.info("postgres checkpointer ready");

    return buildGraph(saver);
};

/**
 * Returns the shared graph, creating it (and the Postgres checkpointer) on first use.
 * Checkpoints live in Postgres, so a paused run survives restarts and works across instances.
 */
export const getGraph = (): Promise<AgentGraph> => {
    if (!graphPromise) {
        graphPromise = initGraph().catch((error) => {
            graphPromise = null; // allow a later call to retry
            throw error;
        });
    }
    return graphPromise;
};

export const closeGraph = async (): Promise<void> => {
    await checkpointer?.end();
    checkpointer = null;
    graphPromise = null;
};
