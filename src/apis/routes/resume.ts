import { Router } from "express";
import { randomUUID } from "node:crypto";
import { checkResumable, resumeGraph, runGraph } from "../../agent/runner";
import { StateManager } from "../services/stateManager";
import { validate, getValidated } from "../middleware/validate";
import { getResumeDownloadUrl, resumeExists } from "../../tools/s3Storage";
import { startAgentSchema, selectJobSchema, statusQuerySchema } from "../schemas";
import { logger, threadLogger } from "../../utils/logger";

const markFailed = async (stateManager: StateManager, threadId: string, error: unknown) => {
    const currentState = await stateManager.getState(threadId);
    if (currentState) {
        await stateManager.setState(threadId, {
            ...currentState,
            status: "failed",
            error: error instanceof Error ? error.message : "Unknown error",
            updatedAt: new Date()
        });
    }
};

export const createResumeRoutes = (stateManager: StateManager) => {
    const router = Router();

    router.post("/startAgent", validate("body", startAgentSchema), async (_req, res) => {
        try {
            const { resumeText, job, jobType, jobLocation } = getValidated(res, startAgentSchema);

            const threadId = `resume-helper-${randomUUID()}`;

            await stateManager.setState(threadId, {
                status: "running",
                data: {},
                startedAt: new Date(),
                updatedAt: new Date()
            });

            // Start graph execution in background
            runGraph({
                resume: resumeText,
                job,
                jobType,
                jobLocation,
                threadId,
                stateManager
            }).catch(async (error) => {
                threadLogger(threadId).error({ err: error }, "agent run failed");
                // Update state to failed so polling endpoint can retrieve error
                await markFailed(stateManager, threadId, error);
            });

            res.status(202).json({
                threadId,
                message: "Agent started successfully"
            });
        } catch (error) {
            logger.error({ err: error }, "failed to start agent");
            res.status(500).json({
                error: "Failed to start agent",
                message: error instanceof Error ? error.message : "Unknown error"
            });
        }
    });

    router.get("/getAgentStatus", validate("query", statusQuerySchema), async (_req, res) => {
        const { threadId } = getValidated(res, statusQuerySchema);

        const state = await stateManager.getState(threadId);
        if (!state) {
            return res.status(404).json({
                error: "Thread not found"
            });
        }

        // Redis holds only the S3 key; sign a fresh URL for each poll so it never goes stale.
        // `outputPath` keeps its old name so existing clients keep working.
        const { outputKey, ...data } = state.data;
        if (state.status === "completed" && outputKey) {
            return res.json({
                ...state,
                data: { ...data, outputPath: await getResumeDownloadUrl(outputKey) }
            });
        }
        return res.json({ ...state, data });
    });

    // Stable link for the finished resume: redirects to a freshly signed S3 URL
    router.get("/download", validate("query", statusQuerySchema), async (_req, res) => {
        const { threadId } = getValidated(res, statusQuerySchema);

        const state = await stateManager.getState(threadId);
        if (!state) {
            return res.status(404).json({ error: "Thread not found" });
        }
        const outputKey = state.data.outputKey;
        if (state.status !== "completed" || !outputKey) {
            return res.status(409).json({ error: `Resume is not ready (status: ${state.status})` });
        }
        if (!(await resumeExists(outputKey))) {
            return res.status(410).json({ error: "This resume is no longer available. Please run the agent again." });
        }

        return res.redirect(await getResumeDownloadUrl(outputKey));
    });

    router.post("/selectJob", validate("body", selectJobSchema), async (_req, res) => {
        const { threadId, selectedJobIndex } = getValidated(res, selectJobSchema);

        // Confirm the thread is paused at job selection and the choice is in range
        const check = await checkResumable(threadId, selectedJobIndex, stateManager);
        if (!check.ok) {
            return res.status(check.status).json({ error: check.error });
        }

        // Atomically claim the resume: of any concurrent submits, only one proceeds
        if (!(await stateManager.claimResume(threadId))) {
            return res.status(409).json({ error: "A selection for this thread is already being processed" });
        }

        try {
            const currentState = await stateManager.getState(threadId);
            if (currentState) {
                await stateManager.setState(threadId, {
                    ...currentState,
                    status: "running",
                    updatedAt: new Date()
                });
            }
        } catch (error) {
            // Nothing started, so let the user try again
            await stateManager.releaseResumeClaim(threadId);
            throw error;
        }

        resumeGraph(threadId, selectedJobIndex, stateManager)
            .catch(async (error) => {
                threadLogger(threadId).error({ err: error }, "agent resume failed");
                await markFailed(stateManager, threadId, error);
            });

        return res.status(202).json({
            message: "Agent resumed successfully"
        });
    });

    return router;
};
