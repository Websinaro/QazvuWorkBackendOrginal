import { randomBytes, createHash } from "crypto";
import { prisma } from "../config/prisma";
import type { Prisma } from "../../generated/prisma/client";
import { generateAccessToken } from "../utils/jwt";
import { HttpError } from "../utils/errors";

const DAY = 24 * 60 * 60 * 1000;
const TOKEN_LIFETIME = 7 * DAY;
const SESSION_LIFETIME = 90 * DAY;
const REUSE_GRACE = 30 * 1000;

const hashToken = (token: string) =>
    createHash("sha256")
        .update(token)
        .digest("hex");

export const createRefreshToken = async (
    userId: string,
    db: Prisma.TransactionClient = prisma
) => {

    // Generate a secure random token
    const refreshToken = randomBytes(64).toString("hex");

    // Hash the token before storing it
    const tokenHash = hashToken(refreshToken);

    // Set expiration to 7 days
    const expiresAt = new Date(
        Date.now() + TOKEN_LIFETIME
    );

    // Store the hashed token in PostgreSQL
    await db.authSession.create({
        data: {
            userId,
            expiresAt: new Date(Date.now() + SESSION_LIFETIME),
            tokens: {
                create: { tokenHash, expiresAt }
            }
        }
    });

    // Return the original token to the application
    return refreshToken;
};

export const rotateRefreshToken = async (token: string) => {
    const tokenHash = hashToken(token);

    const tokens = await prisma.$transaction(async (tx) => {
        const existing = await tx.refreshToken.findUnique({
            where: { tokenHash },
            include: {
                session: {
                    include: {
                        user: { select: { id: true, role: true } }
                    }
                }
            }
        });

        const now = new Date();

        if (
            !existing ||
            existing.expiresAt <= now ||
            existing.session.expiresAt <= now ||
            existing.session.revokedAt
        ) {
            return null;
        }

        const { session } = existing;

        const claimed = await tx.refreshToken.updateMany({
            where: { id: existing.id, usedAt: null },
            data: { usedAt: now }
        });

        if (claimed.count === 0) {
            const current = await tx.refreshToken.findUnique({
                where: { id: existing.id },
                select: { usedAt: true }
            });

            if (!current?.usedAt || now.getTime() - current.usedAt.getTime() > REUSE_GRACE) {
                await tx.authSession.updateMany({
                    where: { id: session.id, revokedAt: null },
                    data: { revokedAt: now }
                });

                return null;
            }
        }

        const newRefreshToken = randomBytes(64).toString("hex");

        await tx.refreshToken.create({
            data: {
                tokenHash: hashToken(newRefreshToken),
                sessionId: session.id,
                expiresAt: new Date(
                    Math.min(now.getTime() + TOKEN_LIFETIME, session.expiresAt.getTime())
                )
            }
        });

        return {
            accessToken: generateAccessToken(session.user),
            refreshToken: newRefreshToken
        };
    });

    if (!tokens) {
        throw new HttpError(401, "Invalid or expired refresh token");
    }

    return tokens;
};

export const revokeRefreshToken = async (token: string) => {
    await prisma.authSession.updateMany({
        where: {
            revokedAt: null,
            tokens: { some: { tokenHash: hashToken(token) } }
        },
        data: { revokedAt: new Date() }
    });
};

export const deleteExpiredSessions = async () => {
    const now = new Date();

    await prisma.authSession.deleteMany({ where: { expiresAt: { lt: now } } });
    await prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: now } } });
    await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: now } } });
};
