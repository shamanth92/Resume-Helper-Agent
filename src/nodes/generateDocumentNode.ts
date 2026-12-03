import type { RunnableConfig } from "@langchain/core/runnables";
import { getThreadId } from "../agent/runContext";
import { Packer } from "docx";
import { buildResumeDocument } from "../tools/buildResumeDocument";
import { AgentState } from "../agent/state";
import { uploadResume } from "../tools/s3Storage";
import { logger } from "../utils/logger";

export const generateDocumentNode = async (state: typeof AgentState.State, runConfig?: RunnableConfig) => {
    const threadId = getThreadId(runConfig);
    if (!threadId) {
        throw new Error("Cannot generate document: missing thread id");
    }
    if (!state.tailoredResume || !state.resumeData) {
        throw new Error("Cannot generate document: missing tailored resume or resume data");
    }
    if (!state.tailoredResume.summary && state.tailoredResume.experience.length === 0) {
        throw new Error("Cannot generate document: tailored resume is empty");
    }

    logger.info({ threadId }, "building resume document")
    const formattedResume = buildResumeDocument(state.tailoredResume, state.resumeData);
    const buffer = await Packer.toBuffer(formattedResume);

    // Only the S3 key is kept. Signed URLs expire, so the API signs a fresh one on each request.
    const outputKey = await uploadResume(threadId, buffer);

    logger.info({ threadId, outputKey }, "resume document uploaded")
    return { outputKey }
}
