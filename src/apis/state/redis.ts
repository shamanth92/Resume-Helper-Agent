import Redis from "ioredis";
import { logger } from "../../utils/logger";

const redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
        const delay = Math.min(times * 50, 2000);
        return delay;
    },
    reconnectOnError(err) {
        const targetError = "READONLY";
        if (err.message.includes(targetError)) {
            return true;
        }
        return false;
    }
});

redis.on("error", (err) => {
    logger.error({ err }, "redis connection error");
});

redis.on("connect", () => {
    logger.info("connected to redis");
});

export default redis;