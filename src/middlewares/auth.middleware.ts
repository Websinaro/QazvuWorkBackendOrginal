import { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../utils/jwt";

export const authenticate = (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const authorization = req.headers.authorization;

        if (!authorization || !authorization.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Access token required"
            });
        }

        const token = authorization.split(" ")[1];

        const decoded = verifyAccessToken(token);

        if (
            typeof decoded === "string" ||
            typeof decoded.userId !== "string" ||
            typeof decoded.role !== "string"
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid access token"
            });
        }
       
        req.user = {
          userId: decoded.userId,
          role: decoded.role
        };


        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired access token"
        });
    }
};
