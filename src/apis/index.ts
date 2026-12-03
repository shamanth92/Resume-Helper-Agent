// Must be the first import: ES imports are hoisted, so this guarantees .env is loaded
// before any module (redis, model, ...) reads process.env.
import "dotenv/config";

import express from "express";
import cors from "cors";
import { config, validateEnv } from "../config/env";

// Validate environment variables after loading
validateEnv();

import { StateManager } from "./services/stateManager";
import { getGraph, closeGraph } from "../agent/graph";
import { createResumeRoutes } from "./routes/resume";
import { requestLogger } from "./middleware/requestLogger";
import { errorHandler } from "./middleware/errorHandler";
import { logger } from "../utils/logger";

const app = express();

// Initialize state manager
const stateManager = new StateManager();

// Middleware
app.use(cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:3001',
    credentials: true
}));

app.use(express.json());
app.use(requestLogger);

// Health check endpoint
app.get("/health", (_req, res) => {
    res.json({ 
        status: "ok", 
        timestamp: new Date().toISOString(),
        environment: config.nodeEnv
    });
});

// Routes
app.use("/api/resume", createResumeRoutes(stateManager));

// Error handling middleware (must be last)
app.use(errorHandler);

// Connect the Postgres checkpointer before accepting traffic, so a bad DATABASE_URL fails at boot
await getGraph();

const server = app.listen(config.port, () => {
    logger.info({ port: config.port, environment: config.nodeEnv }, "server listening");
});

// Graceful shutdown
const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;

const shutdown = (reason: string, exitCode: number) => {
    if (shuttingDown) {
        return; // a second signal or error while already shutting down
    }
    shuttingDown = true;
    logger.info({ reason }, 'shutting down gracefully');

    // Hard stop if connections or cleanup hang, so the process can never get stuck
    setTimeout(() => {
        logger.error({ timeoutMs: SHUTDOWN_TIMEOUT_MS }, 'shutdown timed out, forcing exit');
        process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();

    server.close(async () => {
        await Promise.allSettled([stateManager.cleanup(), closeGraph()]);
        logger.info('server closed');
        process.exit(exitCode);
    });
    // Keep-alive connections would otherwise hold close() open until they time out
    server.closeIdleConnections();
};

process.on('SIGTERM', () => shutdown('SIGTERM received', 0));
process.on('SIGINT', () => shutdown('SIGINT received', 0));

// After an uncaught error the process state is unknown. Log it, stop cleanly and exit non-zero
// so a process manager (Docker, systemd, pm2) restarts a fresh instance.
process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'unhandled promise rejection');
    shutdown('Unhandled rejection', 1);
});
process.on('uncaughtException', (error) => {
    logger.error({ err: error }, 'uncaught exception');
    shutdown('Uncaught exception', 1);
});