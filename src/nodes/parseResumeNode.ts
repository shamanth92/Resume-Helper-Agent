import { model } from "../config/model";
import { ParseResumePrompt } from "../prompts/parseResumePrompt";
import { AgentState, ResumeSchema } from "../agent/state";
import { withRetry } from "../utils/retry";

export const parseResumeNode = async (state: typeof AgentState.State) => {
    const validatedData = await withRetry(async () => {
        const structuredResume = model.withStructuredOutput(ResumeSchema);
        const parsedResume = await structuredResume.invoke(ParseResumePrompt(state.resume));
        return ResumeSchema.parse(parsedResume);
    }, { label: "Parsing resume" });

    // Apply fallbacks for missing/empty fields
    return {
        resumeData: {
            contact: {
                name: validatedData.contact?.name || "Unknown",
                email: validatedData.contact?.email || "",
                phone: validatedData.contact?.phone || "",
                location: validatedData.contact?.location || "",
            },
            experience: validatedData.experience || [],
            education: validatedData.education || [],
            skills: validatedData.skills || [],
        }
    };
};
