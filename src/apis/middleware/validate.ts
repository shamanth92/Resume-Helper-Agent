import { Request, Response, NextFunction } from "express";
import * as z from "zod";

type Source = "body" | "query";

/**
 * Validates req.body or req.query against a zod schema.
 * On failure responds 400 with per-field errors; on success the parsed
 * (typed, trimmed) data is available via `getValidated(res)`.
 * Stored on res.locals because req.query is read-only in Express 5.
 */
export const validate = (source: Source, schema: z.ZodType) =>
    (req: Request, res: Response, next: NextFunction) => {
        const result = schema.safeParse(req[source]);
        if (!result.success) {
            return res.status(400).json({
                error: "Invalid request",
                details: result.error.issues.map((issue) => ({
                    field: issue.path.join("."),
                    message: issue.message
                }))
            });
        }
        res.locals.validated = result.data;
        return next();
    };

export const getValidated = <T extends z.ZodType>(res: Response, _schema: T): z.infer<T> =>
    res.locals.validated as z.infer<T>;
