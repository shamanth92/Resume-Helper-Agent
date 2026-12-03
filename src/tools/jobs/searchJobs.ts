import axios from "axios";
import { JSearchResponse } from "./types";
import { withRetry } from "../../utils/retry";

const JSEARCH_URL = "https://jsearch.p.rapidapi.com/search-v2";
const REQUEST_TIMEOUT_MS = 30_000;

export const searchJobs = async (jobQuery: string): Promise<JSearchResponse> => {
    const apiKey = process.env.JSEARCH_API_KEY;
    const apiHost = process.env.JSEARCH_API_HOST;
    if (!apiKey || !apiHost) {
        throw new Error("Job search is not configured: JSEARCH_API_KEY / JSEARCH_API_HOST missing");
    }

    return withRetry(async () => {
        try {
            const response = await axios.get<JSearchResponse>(JSEARCH_URL, {
                // axios encodes each value, so user text can never add or override parameters
                params: { query: jobQuery, page: 1, num_pages: 1, country: "us", date_posted: "week" },
                headers: { "x-rapidapi-key": apiKey, "x-rapidapi-host": apiHost },
                timeout: REQUEST_TIMEOUT_MS,
            });
            return response.data;
        } catch (error) {
            // Re-throw without the request config, which contains the API key headers
            const err = error as { isAxiosError?: boolean; code?: string; message?: string; response?: { status?: number } };
            if (err?.isAxiosError) {
                const status = err.response?.status;
                const reason = status ? `HTTP ${status}` : err.code ?? err.message;
                const sanitized = new Error(`JSearch request failed: ${reason}`) as Error & { status?: number; code?: string };
                sanitized.status = status;
                sanitized.code = err.code;
                throw sanitized;
            }
            throw error;
        }
    }, { label: "Job search" });
};
