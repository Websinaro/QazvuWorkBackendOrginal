import { Request, Response } from "express";
import { prisma } from "../config/prisma";

// GET /api/admin/audit-logs
export const getAdminAuditLogs = async (
    req: Request,
    res: Response
) => {
    try {
        const page = Number(req.query.page ?? 1);
        const limit = Number(req.query.limit ?? 20);
        const action =
            typeof req.query.action === "string"
                ? req.query.action
                : undefined;
        const targetUserId =
            typeof req.query.targetUserId === "string"
                ? req.query.targetUserId
                : undefined;
        const adminId =
            typeof req.query.adminId === "string"
                ? req.query.adminId
                : undefined;

        if (
            !Number.isInteger(page) ||
            !Number.isInteger(limit) ||
            page < 1 ||
            limit < 1 ||
            limit > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination parameters"
            });
        }

        const where = {
            ...(action ? { action } : {}),
            ...(targetUserId ? { targetUserId } : {}),
            ...(adminId ? { adminId } : {})
        };

        const [logs, total] = await prisma.$transaction([
            prisma.adminAuditLog.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * limit,
                take: limit
            }),
            prisma.adminAuditLog.count({ where })
        ]);

        return res.status(200).json({
            success: true,
            logs,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        });

    } catch (error) {
        console.error("Admin audit logs error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch audit logs"
        });
    }
};
