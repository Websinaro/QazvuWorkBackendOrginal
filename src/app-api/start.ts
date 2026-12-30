import type { Application } from "express";
import type { Server } from "http";
import { createHash } from "crypto";
import jwt from "jsonwebtoken";
import { argon2id, argon2Verify } from "hash-wasm";
import { randomBytes } from "crypto";
import { prisma } from "../config/prisma";
import { getMessaging } from "../config/firebase";
import { generateAccessToken } from "../utils/jwt";
import { createRefreshToken } from "../services/refresh-token.service";
import { services } from "../data/services";

const createAppApi = require("./index");

export const createMobileApi = () => createAppApi({
    prisma,
    messaging: getMessaging(),
    services,
    encryptionKey: process.env.DATA_ENCRYPTION_KEY,
    passwords: {
        // Same settings as auth.service, so either API can verify either hash.
        hash: (password: string) => argon2id({ password, salt: randomBytes(16), parallelism: 4, iterations: 3, memorySize: 65536, hashLength: 32, outputType: "encoded" }),
        verify: (password: string, hash: string) => argon2Verify({ password, hash })
    },
    tokens: {
        access: generateAccessToken,
        refresh: createRefreshToken,
        revoke: async (token: unknown) => {
            if (typeof token !== "string") return;
            await prisma.refreshToken.deleteMany({ where: { tokenHash: createHash("sha256").update(token).digest("hex") } });
        },
        verify: (token: string) => {
            try {
                const d = jwt.verify(token, process.env.JWT_SECRET!, { algorithms: ["HS256"] });
                return typeof d === "object" && typeof d.userId === "string" ? { sub: d.userId, exp: d.exp } : null;
            } catch {
                return null;
            }
        }
    }
});
