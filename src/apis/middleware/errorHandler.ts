import { Request, Response, NextFunction } from 'express';
import { logger } from '../../utils/logger';

export const errorHandler = (
    error: Error & { type?: string; status?: number },
    _req: Request,
    res: Response,
    _next: NextFunction
) => {
    // Client errors raised by body-parser: malformed JSON or oversized payload
    if (error.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Invalid JSON body' });
    }
    if (error.type === 'entity.too.large') {
        return res.status(413).json({ error: 'Request body too large' });
    }

    logger.error({ err: error }, 'unhandled request error');

    return res.status(500).json({
        error: 'Internal server error',
        message: process.env.NODE_ENV === 'development' ? error.message : 'Something went wrong'
    });
};
