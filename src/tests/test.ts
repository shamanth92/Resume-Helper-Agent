import "dotenv/config"; // must be first: loads .env before other modules read process.env
import { MemorySaver } from "@langchain/langgraph";
import { buildGraph } from "../agent/graph";

// Tests use an in-memory checkpointer so no Postgres is needed
const graph = buildGraph(new MemorySaver());

async function testPhase1() {
    const result = await graph.invoke({
         resume: "John Doe\nSoftware Engineer\n...",
        job: "Software Engineer",
        jobType: "Full-time",
        jobLocation: "Remote",
    });
    
    console.log('Final State: ', result);
}

testPhase1();