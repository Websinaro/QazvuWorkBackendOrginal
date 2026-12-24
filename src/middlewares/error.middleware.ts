import { Request, Response, NextFunction } from "express";
import { HttpError, describeError } from "../utils/errors";

export const notFound = (req: Request, res: Response) => {
    res.status(404).json({
        success: false,
        message: "Resource not found"
    });
};

export const errorHandler = (
    error: unknown,
    req: Request,
    res: Response,
    next: NextFunction
) => {
    if (res.headersSent) {
        return next(error);
    }

    if (error instanceof HttpError) {
        return res.status(error.status).json({
            success: false,
            message: error.message
        });
    }

    const { status, type } = error as { status?: number; type?: string };

    if (type === "entity.too.large") {
        return res.status(400).json({
            success: false,
            message: "The upload is too large. Photos must be 5 MB or smaller."
        });
    }

    if (status && status >= 400 && status < 500) {
        return res.status(status).json({
            success: false,
            message: "Invalid request"
        });
    }

    console.error(`${req.method} ${req.path} failed: ${describeError(error)}`);

    return res.status(500).json({
        success: false,
        message: "Internal server error"
    });
};
