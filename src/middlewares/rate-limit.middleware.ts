import { Request, Response, NextFunction } from "express";
import { createHash } from "crypto";
import { isIPv6 } from "net";
import { prisma } from "../config/prisma";

interface RateLimitOptions {
    name: string;
    limit: number;
    windowSeconds: number;
    key?: (req: Request) => string;
}

export const clientIp = (req: Request): string => {
    const ip = (req.ip ?? "unknown").split("%")[0];

    if (!isIPv6(ip) || ip.includes(".")) {
        return ip;
    }

    const [head, tail] = ip.split("::");
    const start = head ? head.split(":") : [];
    const end = tail ? tail.split(":") : [];
    const zeros = tail === undefined ? [] : Array(8 - start.length - end.length).fill("0");

    return [...start, ...zeros, ...end].slice(0, 4).join(":");
};

export const rateLimit = ({ name, limit, windowSeconds, key = clientIp }: RateLimitOptions) =>
    async (req: Request, res: Response, next: NextFunction) => {
        const id = createHash("sha256")
            .update(`${name}:${key(req)}`)
            .digest("hex");

        const [bucket] = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
            INSERT INTO "RateLimit" ("key", "count", "resetAt")
            VALUES (${id}, 1, now() + make_interval(secs => ${windowSeconds}::int))
            ON CONFLICT ("key") DO UPDATE SET
                "count" = CASE WHEN "RateLimit"."resetAt" <= now() THEN 1 ELSE "RateLimit"."count" + 1 END,
                "resetAt" = CASE WHEN "RateLimit"."resetAt" <= now() THEN EXCLUDED."resetAt" ELSE "RateLimit"."resetAt" END
            RETURNING "count", "resetAt"
        `;

        if (bucket.count > limit) {
            const retryAfter = Math.max(1, Math.ceil((bucket.resetAt.getTime() - Date.now()) / 1000));

            res.setHeader("Retry-After", retryAfter);

            return res.status(429).json({
                success: false,
                message: "Too many attempts. Please try again later."
            });
        }

        next();
    };
