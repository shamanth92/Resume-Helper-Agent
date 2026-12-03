import { model } from "../config/model";
import { AnalyzeGapPrompt } from "../prompts/analyzeGapPrompt";
import { AgentState, GapAnalysisSchema } from "../agent/state";
import { withRetry } from "../utils/retry";

export const analyzeGapNode = async (state: typeof AgentState.State) => {
    const parsedResume = state.resumeData;
    const selectedJob = state.selectedJob;

    if (!parsedResume || !selectedJob) {
        throw new Error("Cannot analyze gaps: missing resume data or selected job");
    }

    const validatedData = await withRetry(async () => {
        const structuredAnalyzeGap = model.withStructuredOutput(GapAnalysisSchema);
        const resumeGapAnalysis = await structuredAnalyzeGap.invoke(AnalyzeGapPrompt(parsedResume, selectedJob));
        return GapAnalysisSchema.parse(resumeGapAnalysis);
    }, { label: "Analyzing gaps" });

    // Apply fallbacks for missing/empty fields
    return {
        gapAnalysis: {
            matchingSkills: validatedData.matchingSkills || [],
            missingSkills: validatedData.missingSkills || [],
            keywordsToAdd: validatedData.keywordsToAdd || [],
            experienceAlignment: validatedData.experienceAlignment || "",
        }
    };
};
