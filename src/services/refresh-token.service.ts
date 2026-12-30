import { randomBytes, createHash } from "crypto";
import { prisma } from "../config/prisma";
import { generateAccessToken } from "../utils/jwt";

export const createRefreshToken = async (userId: string) => {

    // Generate a secure random token
    const refreshToken = randomBytes(64).toString("hex");

    // Hash the token before storing it
    const tokenHash = createHash("sha256")
        .update(refreshToken)
        .digest("hex");

    // Set expiration to 7 days
    const expiresAt = new Date(
        Date.now() + 7 * 24 * 60 * 60 * 1000
    );

    // Store the hashed token in PostgreSQL
    await prisma.refreshToken.create({
        data: {
            tokenHash,
            userId,
            expiresAt
        }
    });

    // Return the original token to the application
    return refreshToken;
};

export const rotateRefreshToken = async (token: string) => {
    const tokenHash = createHash("sha256")
        .update(token)
        .digest("hex");

    return prisma.$transaction(async (tx) => {
        const existing = await tx.refreshToken.findUnique({
            where: { tokenHash }
        });

        if (!existing || existing.expiresAt <= new Date()) {
            throw new Error("INVALID_REFRESH_TOKEN");
        }

        const user = await tx.user.findUnique({
            where: { id: existing.userId },
            select: {
                id: true,
                role: true,
                isSuspended: true
            }
        });

        if (!user) {
            throw new Error("INVALID_REFRESH_TOKEN");
        }

        if (user.isSuspended) {
            throw new Error("ACCOUNT_SUSPENDED");
        }

        await tx.refreshToken.delete({
            where: { id: existing.id }
        });

        const newRefreshToken = randomBytes(64).toString("hex");

        const newTokenHash = createHash("sha256")
            .update(newRefreshToken)
            .digest("hex");

        const expiresAt = new Date(
            Date.now() + 7 * 24 * 60 * 60 * 1000
        );

        await tx.refreshToken.create({
            data: {
                tokenHash: newTokenHash,
                userId: user.id,
                expiresAt
            }
        });

        const accessToken = generateAccessToken(user);

        return {
            accessToken,
            refreshToken: newRefreshToken
        };
    });
};
