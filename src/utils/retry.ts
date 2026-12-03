import { ZodError } from "zod";
import { logger } from "./logger";

const RETRYABLE_STATUS = new Set([408, 409, 429]);
const RETRYABLE_CODES = new Set([
    "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EPIPE",
    "ECONNABORTED", "ERR_NETWORK", // axios timeout / network failure
]);
const RETRYABLE_NAMES = new Set([
    "OutputParserException", "APIConnectionError", "APIConnectionTimeoutError", "AbortError", "TimeoutError",
]);

/**
 * Whether an error is worth retrying: malformed/invalid structured LLM output,
 * rate limits, 5xx responses and network failures. Auth, bad-request and other
 * 4xx errors will not succeed on retry, so they fail immediately.
 */
export const isRetryableError = (error: unknown): boolean => {
    if (error instanceof ZodError) return true;
    if (typeof error !== "object" || error === null) return false;

    const err = error as { name?: string; status?: number; code?: string };
    if (typeof err.status === "number") {
        return err.status >= 500 || RETRYABLE_STATUS.has(err.status);
    }
    if (err.code && RETRYABLE_CODES.has(err.code)) return true;
    return !!err.name && RETRYABLE_NAMES.has(err.name);
};

interface RetryOptions {
    label: string;
    maxAttempts?: number;
    baseDelayMs?: number;
}

// `new Error(msg, { cause })` needs the ES2022 lib; attach it manually for ES2020.
const withCause = (error: Error, cause: unknown): Error => {
    (error as Error & { cause?: unknown }).cause = cause;
    return error;
};

const sleep =(ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Runs `fn`, retrying transient failures with exponential backoff.
 * Throws a descriptive error once attempts are exhausted or a non-retryable
 * error occurs, so the caller (and the graph runner) can mark the run as failed.
 */
export const withRetry = async <T>(
    fn: (attempt: number) => Promise<T>,
    { label, maxAttempts = 3, baseDelayMs = 1000 }: RetryOptions
): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
        try {
            logger.debug({ label, attempt, maxAttempts }, "attempt");
            return await fn(attempt);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const retryable = isRetryableError(error);

            if (error instanceof ZodError) {
                logger.warn({ label, attempt, issues: error.issues.map((i) => ({ path: i.path.join("."), code: i.code })) }, "validation error");
            } else {
                logger.warn({ label, attempt, err: error }, "attempt failed");
            }

            if (!retryable) {
                throw withCause(new Error(`${label} failed (non-retryable): ${message}`), error);
            }
            if (attempt >= maxAttempts) {
                throw withCause(new Error(`${label} failed after ${maxAttempts} attempts: ${message}`), error);
            }

            const delayMs = baseDelayMs * 2 ** (attempt - 1);
            logger.info({ label, delayMs }, "retrying");
            await sleep(delayMs);
        }
    }
};
