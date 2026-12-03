import pino from "pino";

const MAX_ERROR_MESSAGE_CHARS = 500;

/**
 * Errors are logged as type, truncated message, status/code and stack. Messages from LLM output
 * parsers can embed the model's raw output (which holds resume content), so they are capped.
 * The cause chain, request configs and response bodies are deliberately not logged.
 */
const serializeError = (error: unknown) => {
    if (!(error instanceof Error)) {
        return { message: String(error).slice(0, MAX_ERROR_MESSAGE_CHARS) };
    }
    const err = error as Error & { status?: number; code?: string };
    return {
        type: err.name,
        message: err.message.length > MAX_ERROR_MESSAGE_CHARS
            ? `${err.message.slice(0, MAX_ERROR_MESSAGE_CHARS)}…[truncated]`
            : err.message,
        ...(err.status !== undefined && { status: err.status }),
        ...(err.code !== undefined && { code: err.code }),
        // err.stack starts with the full, untruncated message, so keep only the "at ..." frames
        stack: err.stack
            ?.split("\n")
            .filter((line) => line.trimStart().startsWith("at "))
            .join("\n"),
    };
};

/**
 * Structured JSON logger. Log metadata (ids, counts, durations, statuses), never content:
 * resume text, parsed resume data and tailored output must not be passed to it.
 * `redact` is a safety net for fields that slip in, not a substitute for that rule.
 */
export const createLogger = (destination?: pino.DestinationStream) =>
    pino({
        level: process.env.LOG_LEVEL || (process.env.NODE_ENV === "test" ? "silent" : "info"),
        base: undefined, // no pid/hostname noise
        timestamp: pino.stdTimeFunctions.isoTime,
        serializers: { err: serializeError },
        redact: {
            paths: [
                "*.resume", "*.resumeText", "*.resumeData", "*.tailoredResume",
                "*.email", "*.phone", "*.contact",
                "*.apiKey", "*.authorization", "*.cookie",
                'headers["x-rapidapi-key"]', "headers.authorization", "headers.cookie",
            ],
            censor: "[REDACTED]",
        },
    }, destination);

export const logger = createLogger();

/** Logger bound to one agent run, so every line for a run can be found by its threadId. */
export const threadLogger = (threadId: string) => logger.child({ threadId });
