import { StateGraph, StateSchema, START, END, MemorySaver, Command, interrupt } from "@langchain/langgraph";
import * as z from "zod";
import { ProgressReporter, ExecutionStore } from "../../agent/progress";
import type { ExecutionState } from "../../apis/agentTypes";

/**
 * Runs a stub graph (the real node names, no LLM) through LangGraph's real streaming,
 * with an in-memory checkpointer and store, and checks what the reporter writes.
 * No OpenAI, Redis or Postgres needed.
 */
const State = new StateSchema({
    resumeData: z.any().optional(),
    jobResults: z.any().optional(),
    rankedJobs: z.any().optional(),
    selectedJob: z.any().optional(),
    gapAnalysis: z.any().optional(),
    tailoredResume: z.any().optional(),
    outputKey: z.string().optional(),
});

const graph = new StateGraph(State)
    .addNode("parseResume", () => ({ resumeData: { name: "Jane" } }))
    .addNode("searchJobs", () => ({ jobResults: [{ t: "a" }, { t: "b" }] }))
    .addNode("rankJobs", () => ({ rankedJobs: [{ t: "a" }, { t: "b" }] }))
    .addNode("selectJob", (state) => {
        const choice = interrupt({ message: "pick" });
        return { selectedJob: (state.rankedJobs as any[])[choice - 1] };
    })
    .addNode("analyzeGap", () => ({ gapAnalysis: { ok: true } }))
    .addNode("tailorResume", () => ({ tailoredResume: { summary: "s" } }))
    .addNode("generateDocument", () => ({ outputKey: "resumes/t/tailored_resume.docx" }))
    .addEdge(START, "parseResume")
    .addEdge("parseResume", "searchJobs")
    .addEdge("searchJobs", "rankJobs")
    .addEdge("rankJobs", "selectJob")
    .addEdge("selectJob", "analyzeGap")
    .addEdge("analyzeGap", "tailorResume")
    .addEdge("tailorResume", "generateDocument")
    .addEdge("generateDocument", END)
    .compile({ checkpointer: new MemorySaver() });

// In-memory store that also records every write, so the order of statuses can be asserted
const threadId = "t-1";
const db = new Map<string, ExecutionState>();
const history: string[] = [];
const store: ExecutionStore = {
    async getState(id) { return db.get(id) ? structuredClone(db.get(id)!) : null; },
    async setState(id, state) {
        db.set(id, structuredClone(state));
        history.push(`${state.status}@${state.currentNode ?? "-"}`);
    },
};
db.set(threadId, { status: "running", data: {}, startedAt: new Date(), updatedAt: new Date() });

let failures = 0;
const check = (condition: boolean, name: string) => {
    console.log(`${condition ? "✓" : "✗"} ${name}`);
    if (!condition) failures++;
};

const drive = async (input: unknown): Promise<boolean> => {
    const reporter = new ProgressReporter(store, threadId);
    let paused = false;
    const stream = await graph.stream(input as never, { configurable: { thread_id: threadId }, streamMode: "updates" });
    for await (const chunk of stream) {
        if (await reporter.handleChunk(chunk as Record<string, unknown>)) paused = true;
    }
    if (!paused) await reporter.completed();
    return paused;
};

async function main() {
    // --- First leg: start, run until the interrupt ---
    await new ProgressReporter(store, threadId).started("parseResume");
    const paused = await drive({});
    let state = db.get(threadId)!;

    check(paused, "stream reports the interrupt");
    check(state.status === "waiting_for_input" && state.currentNode === "selectJob", "paused state is waiting_for_input at selectJob");
    check(state.data.resumeData?.name === "Jane", "parse output mirrored to data.resumeData");
    check(state.data.jobResults?.length === 2, "search output mirrored to data.jobResults");
    check(state.data.rankedJobs?.length === 2, "rank output mirrored to data.rankedJobs");
    check(history.join(" > ") === [
        "parsing_resume@parseResume", // started
        "searching_jobs@searchJobs", // parseResume done
        "ranking_jobs@rankJobs",     // searchJobs done
        "ranking_jobs@selectJob",    // rankJobs done (status unchanged: selectJob has none)
        "waiting_for_input@selectJob" // interrupt
    ].join(" > "), `status sequence before pause is correct (${history.join(" > ")})`);

    const before = history.length;

    // --- Second leg: resume with the user's choice ---
    const pausedAgain = await drive(new Command({ resume: 2 }));
    state = db.get(threadId)!;

    check(!pausedAgain, "resumed run does not pause again");
    check(state.status === "completed", "run ends as completed");
    check(state.data.selectedJob?.t === "b", "selection mirrored to data.selectedJob");
    check(state.data.gapAnalysis?.ok === true, "gap analysis mirrored");
    check(state.data.tailoredResume?.summary === "s", "tailored resume mirrored");
    check(state.data.outputKey === "resumes/t/tailored_resume.docx", "output key mirrored to data.outputKey");
    check(state.data.rankedJobs?.length === 2, "earlier data survives the later writes");
    check(history.slice(before).join(" > ") === [
        "gap_analysis@analyzeGap",        // selectJob done
        "tailoring_resume@tailorResume",  // analyzeGap done
        "tailoring_resume@generateDocument", // tailorResume done (no new status)
        "tailoring_resume@generateDocument", // generateDocument done
        "completed@generateDocument",
    ].join(" > "), `status sequence after resume is correct (${history.slice(before).join(" > ")})`);

    // --- Failure reporting ---
    await new ProgressReporter(store, threadId).failed(new Error("boom"));
    state = db.get(threadId)!;
    check(state.status === "failed" && state.error === "boom", "failed() records the error message");

    // --- Missing thread: reporter must not throw or invent state ---
    await new ProgressReporter(store, "missing").started("parseResume");
    check(!db.has("missing"), "reporting for an unknown thread is a no-op");

    if (failures > 0) {
        console.error(`\n${failures} check(s) failed`);
        process.exit(1);
    }
    console.log("\n✅ Progress reporter verified against real LangGraph streaming");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
