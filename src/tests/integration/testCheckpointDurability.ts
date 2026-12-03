import "dotenv/config";
import { StateGraph, StateSchema, START, END, Command, interrupt } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import * as z from "zod";

/**
 * Proves a paused run survives a "server restart": pause at an interrupt using one
 * PostgresSaver, discard it, then resume from a brand-new saver + graph instance.
 * No OpenAI / JSearch calls. Requires DATABASE_URL (see docker-compose.yml).
 */
const State = new StateSchema({
    answer: z.string().optional(),
});

const buildTinyGraph = (saver: PostgresSaver) =>
    new StateGraph(State)
        .addNode("ask", () => {
            const choice = interrupt({ message: "pick one" });
            return { answer: `chose:${choice}` };
        })
        .addEdge(START, "ask")
        .addEdge("ask", END)
        .compile({ checkpointer: saver });

const assert = (condition: boolean, message: string) => {
    if (!condition) throw new Error(`FAILED: ${message}`);
    console.log(`✓ ${message}`);
};

async function main() {
    const connString = process.env.DATABASE_URL;
    if (!connString) throw new Error("DATABASE_URL is not set");

    const config = { configurable: { thread_id: `durability-${Date.now()}` } };

    // "Instance 1": run until the interrupt, then shut down
    const saverA = PostgresSaver.fromConnString(connString);
    await saverA.setup();
    const paused: any = await buildTinyGraph(saverA).invoke({}, config);
    assert(!!paused.__interrupt__, "run paused at interrupt");
    await saverA.end();

    // "Instance 2": fresh saver and graph, as after a restart
    const saverB = PostgresSaver.fromConnString(connString);
    const graphB = buildTinyGraph(saverB);
    const snapshot = await graphB.getState(config);
    assert(snapshot.next.includes("ask"), "new instance sees the paused checkpoint");

    const result: any = await graphB.invoke(new Command({ resume: 2 }), config);
    assert(result.answer === "chose:2", "new instance resumed and finished the run");

    await saverB.deleteThread(config.configurable.thread_id);
    await saverB.end();
    console.log("\n✅ Checkpoint durability verified");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
