import { AgentState, TailorOutputSchema, TailoredResumeSchema } from "../agent/state";
import { mergeTailoredResume } from "../tools/mergeTailoredResume";
import { model } from "../config/model";
import { TailorResumePrompt } from "../prompts/tailorResumePrompt";
import { withRetry } from "../utils/retry";
import { logger } from "../utils/logger";

export const tailorResumeNode = async (state: typeof AgentState.State) => {
    const resumeData = state.resumeData;
    const selectedJob = state.selectedJob;
    const gapAnalysis = state.gapAnalysis;

    if (!resumeData || !selectedJob || !gapAnalysis) {
        throw new Error("Cannot tailor resume: missing resume data, selected job, or gap analysis");
    }

    const llmOutput = await withRetry(async () => {
        const structuredTailoredResume = model.withStructuredOutput(TailorOutputSchema);
        const result = await structuredTailoredResume.invoke(TailorResumePrompt(resumeData, selectedJob, gapAnalysis));
        return TailorOutputSchema.parse(result);
    }, { label: "Tailoring resume" });

    // Titles, companies, dates and education come from the original; the model's output is
    // limited to skills the resume really has and figures that really appear in it.
    const { tailored, warnings } = mergeTailoredResume(resumeData, llmOutput, state.resume);
    warnings.forEach((warning) => logger.warn({ warning }, "tailoring guard"));

    return {
        tailoredResume: TailoredResumeSchema.parse(tailored)
    };
};
