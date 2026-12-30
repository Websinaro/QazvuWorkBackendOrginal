import { Request, Response } from "express";
import { prisma } from "../config/prisma";

// POST /api/notifications/device-token
export const registerDeviceToken = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = req.user?.userId;
        const { token, platform } = req.body;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized"
            });
        }

        if (
            typeof token !== "string" ||
            !token.trim() ||
            token.length > 4096
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid device token is required"
            });
        }

        if (
            platform !== undefined &&
            !["android", "ios", "web"].includes(platform)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid platform"
            });
        }

        await prisma.deviceToken.upsert({
            where: { token },
            update: {
                userId,
                platform: platform ?? null
            },
            create: {
                userId,
                token,
                platform: platform ?? null
            }
        });

        return res.status(200).json({
            success: true,
            message: "Device token registered successfully"
        });
    } catch (error) {
        console.error("Device token registration error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to register device token"
        });
    }
};

// DELETE /api/notifications/device-token
export const removeDeviceToken = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = req.user?.userId;
        const { token } = req.body;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized"
            });
        }

        if (typeof token !== "string" || !token.trim()) {
            return res.status(400).json({
                success: false,
                message: "Valid device token is required"
            });
        }

        await prisma.deviceToken.deleteMany({
            where: {
                userId,
                token
            }
        });

        return res.status(200).json({
            success: true,
            message: "Device token removed successfully"
        });
    } catch (error) {
        console.error("Device token removal error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to remove device token"
        });
    }
};
