import { ExecutionState } from "../agentTypes";
import redis from "../state/redis";
import { logger } from "../../utils/logger";

export class StateManager {
    private readonly EXECUTION_TTL = 24 * 60 * 60; // 24 hours in seconds (for Redis TTL)
    private readonly KEY_PREFIX = "execution:";
    private readonly CLAIM_PREFIX = "resume-claim:";

    constructor() {
        // No initialization needed - Redis handles persistence
    }

    private getKey(threadId: string): string {
        return `${this.KEY_PREFIX}${threadId}`;
    }

    async getState(threadId: string): Promise<ExecutionState | null> {
        try {
            const data = await redis.get(this.getKey(threadId));
            if (!data) return null;
            
            const state = JSON.parse(data);
            // Convert date strings back to Date objects
            return {
                ...state,
                startedAt: state.startedAt ? new Date(state.startedAt) : undefined,
                updatedAt: new Date(state.updatedAt)
            };
        } catch (error) {
            logger.error({ err: error, threadId }, "failed to read execution state");
            return null;
        }
    }

    async setState(threadId: string, state: ExecutionState): Promise<void> {
        try {
            const key = this.getKey(threadId);
            await redis.setex(key, this.EXECUTION_TTL, JSON.stringify(state));
        } catch (error) {
            logger.error({ err: error, threadId }, "failed to write execution state");
            throw error;
        }
    }

    /**
     * Atomically claims the right to resume a paused thread (Redis SET NX).
     * Exactly one concurrent caller gets `true`; everyone else gets `false`,
     * so a double-submit can never start the graph twice.
     */
    async claimResume(threadId: string): Promise<boolean> {
        const result = await redis.set(`${this.CLAIM_PREFIX}${threadId}`, "1", "EX", this.EXECUTION_TTL, "NX");
        return result === "OK";
    }

    async releaseResumeClaim(threadId: string): Promise<void> {
        await redis.del(`${this.CLAIM_PREFIX}${threadId}`);
    }

    async deleteState(threadId: string): Promise<boolean> {
        try {
            const result = await redis.del(this.getKey(threadId));
            return result > 0;
        } catch (error) {
            logger.error({ err: error, threadId }, "failed to delete execution state");
            return false;
        }
    }

    async cleanup(): Promise<void> {
        try {
            await redis.quit();
            logger.info("redis connection closed");
        } catch (error) {
            logger.error({ err: error }, "failed to close redis connection");
        }
    }

    // Helper method for backward compatibility with routes that expect a Map
    // This creates a temporary in-memory Map for the current request
    async getStatesMap(): Promise<Map<string, ExecutionState>> {
        // This is a compatibility layer - in practice, routes should use getState/setState directly
        // For now, return an empty Map since routes will use the StateManager methods
        return new Map<string, ExecutionState>();
    }
}
