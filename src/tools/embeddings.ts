import { OpenAIEmbeddings } from "@langchain/openai";
import { withRetry } from "../utils/retry";

// text-embedding-3-small accepts 8191 tokens per input. Dense text can approach ~2 chars/token,
// so 12,000 chars stays safely under the limit. The start of a posting (title, summary,
// requirements) is what matters for matching, so cutting the tail loses little.
const MAX_EMBED_CHARS = 12_000;

const truncate = (text: string) => text.length > MAX_EMBED_CHARS ? text.slice(0, MAX_EMBED_CHARS) : text;

interface JobText {
    job_title?: string;
    employer_name?: string;
    job_description?: string;
}

export const doEmbeddings = async (jobResults: JobText[], resumeData: unknown) => {
    const embeddings = new OpenAIEmbeddings({
        model: "text-embedding-3-small",
    });

    // One batched request for the resume and every job, instead of one request per job.
    const inputs = [
        truncate(JSON.stringify(resumeData)),
        ...jobResults.map((job) =>
            truncate(`${job.job_title} at ${job.employer_name}. ${job.job_description}`)
        ),
    ];

    const vectors = await withRetry(() => embeddings.embedDocuments(inputs), { label: "Embeddings" });
    if (vectors.length !== inputs.length) {
        throw new Error(`Embeddings returned ${vectors.length} vectors for ${inputs.length} inputs`);
    }

    const [resumeEmbedding, ...jobEmbeddings] = vectors;
    return { resumeEmbedding, jobEmbeddings };
}
