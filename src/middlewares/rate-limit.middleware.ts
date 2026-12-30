import rateLimit from "express-rate-limit";
import { createClient } from "redis";
import { RedisStore } from "rate-limit-redis";

const redisClient = createClient(
    process.env.REDIS_URL ? { url: process.env.REDIS_URL } : {}
);

redisClient.on("error", (error) => {
    console.error("Rate-limit Redis connection error:", error.message);
});

const createRedisStore = (prefix: string) => {
    if (!process.env.REDIS_URL) return undefined;

    return new RedisStore({
        prefix,
        sendCommand: (...args: string[]) => redisClient.sendCommand(args)
    });
};

export const connectRateLimitRedis = async (): Promise<void> => {
    if (!process.env.REDIS_URL) {
        if (process.env.NODE_ENV === "production") {
            throw new Error("REDIS_URL is required in production");
        }
        console.warn("Using in-memory rate limits locally.");
        return;
    }

    if (!redisClient.isOpen) await redisClient.connect();
    await redisClient.ping();
    console.log("Shared Redis rate-limit store connected.");
};

export const loginLimiter = rateLimit({
    store: createRedisStore("qazvuw:rl:login:"),
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many login attempts. Try again later."
    }
});

export const registerLimiter = rateLimit({
    store: createRedisStore("qazvuw:rl:register:"),
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many registration attempts. Try again later."
    }
});

export const apiLimiter = rateLimit({
    store: createRedisStore("qazvuw:rl:api:"),
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests. Please try again later."
    }
});
