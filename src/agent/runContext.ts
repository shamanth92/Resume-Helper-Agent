import type { RunnableConfig } from "@langchain/core/runnables";

/** The thread this run belongs to (set as `thread_id` by the runner). */
export const getThreadId = (config?: RunnableConfig): string | undefined =>
    config?.configurable?.thread_id as string | undefined;
