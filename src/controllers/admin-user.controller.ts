import { Request, Response } from "express";
import { prisma } from "../config/prisma";

// GET /api/admin/users
export const getAllUsers = async (
    req: Request,
    res: Response
) => {
    try {
        const allowedRoles = [
            "Customer",
            "Professional",
            "Admin",
            "SupportAgent"
        ];

        const role =
            typeof req.query.role === "string"
                ? req.query.role
                : undefined;

        const search =
            typeof req.query.search === "string"
                ? req.query.search.trim()
                : undefined;

        const page = Number(req.query.page ?? 1);
        const limit = Number(req.query.limit ?? 10);

        if (role && !allowedRoles.includes(role)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user role",
                allowedRoles
            });
        }

        if (
            !Number.isInteger(page) ||
            !Number.isInteger(limit) ||
            page < 1 ||
            limit < 1 ||
            limit > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination values"
            });
        }

        if (search && search.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Search must not exceed 100 characters"
            });
        }

        const where = {
            ...(role ? { role } : {}),
            ...(search
                ? {
                    OR: [
                        {
                            name: {
                                contains: search,
                                mode: "insensitive" as const
                            }
                        },
                        {
                            email: {
                                contains: search,
                                mode: "insensitive" as const
                            }
                        }
                    ]
                }
                : {})
        };

        const [users, totalUsers] = await Promise.all([
            prisma.user.findMany({
                where,
                select: {
                    id: true,
                    name: true,
                    email: true,
                    phone: true,
                    role: true,
                    isSuspended: true,
                    trade: true,
                    available: true,
                    rating: true,
                    jobsDone: true,
                    createdAt: true
                },
                orderBy: {
                    createdAt: "desc"
                },
                skip: (page - 1) * limit,
                take: limit
            }),

            prisma.user.count({ where })
        ]);

        return res.status(200).json({
            success: true,
            pagination: {
                page,
                limit,
                totalUsers,
                totalPages: Math.ceil(totalUsers / limit)
            },
            users
        });

    } catch (error) {
        console.error("Admin get users error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve users"
        });
    }
};

// GET /api/admin/users/:id
export const getAdminUserById = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = req.params.id;

        if (typeof userId !== "string" || !userId.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                role: true,
                trade: true,
                available: true,
                isSuspended: true,
                rating: true,
                jobsDone: true,
                serviceRadiusKm: true,
                latitude: true,
                longitude: true,
                createdAt: true,
                updatedAt: true,
                customerBookings: {
                    orderBy: { createdAt: "desc" },
                    select: {
                        id: true,
                        serviceName: true,
                        status: true,
                        scheduledAt: true,
                        createdAt: true
                    }
                },
                professionalBookings: {
                    orderBy: { createdAt: "desc" },
                    select: {
                        id: true,
                        serviceName: true,
                        status: true,
                        scheduledAt: true,
                        createdAt: true
                    }
                }
            }
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        let bookingStatistics = null;

        if (user.role === "Professional") {
            const groupedBookings = await prisma.booking.groupBy({
                by: ["status"],
                where: { professionalId: userId },
                _count: { _all: true }
            });

            const counts: Record<string, number> = {};

            for (const item of groupedBookings) {
                counts[item.status] = item._count._all;
            }

            bookingStatistics = {
                total: groupedBookings.reduce(
                    (sum, item) => sum + item._count._all,
                    0
                ),
                pending: counts["Pending"] || 0,
                accepted: counts["Accepted"] || 0,
                inProgress: counts["In Progress"] || 0,
                completed: counts["Completed"] || 0,
                cancelled: counts["Cancelled"] || 0
            };
        }

        return res.status(200).json({
            success: true,
            user,
            bookingStatistics
        });

    } catch (error) {
        console.error("Admin get user details error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve user details"
        });
    }
};

// PATCH /api/admin/users/:id/suspend
export const suspendUser = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = req.params.id;
        const adminId = req.user?.userId;

        if (typeof userId !== "string" || !userId.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        if (!adminId) {
            return res.status(401).json({
                success: false,
                message: "Admin authentication required"
            });
        }

        if (userId === adminId) {
            return res.status(403).json({
                success: false,
                message: "You cannot suspend your own account"
            });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                role: true,
                isSuspended: true
            }
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        if (user.role === "Admin") {
            return res.status(403).json({
                success: false,
                message: "Admin accounts cannot be suspended through this endpoint"
            });
        }

        if (user.isSuspended) {
            return res.status(400).json({
                success: false,
                message: "User is already suspended"
            });
        }

        const updatedUser = await prisma.$transaction(async (tx) => {
            const updated = await tx.user.update({
                where: { id: userId },
                data: { isSuspended: true },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                    isSuspended: true
                }
            });

            await tx.adminAuditLog.create({
                data: {
                    adminId,
                    targetUserId: userId,
                    action: "USER_SUSPENDED",
                    details: JSON.stringify({ role: user.role })
                }
            });

            return updated;
        });

        return res.status(200).json({
            success: true,
            message: "User suspended successfully",
            user: updatedUser
        });

    } catch (error) {
        console.error("Admin suspend user error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to suspend user"
        });
    }
};

// PATCH /api/admin/users/:id/reactivate
export const reactivateUser = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = req.params.id;
        const adminId = req.user?.userId;

        if (typeof userId !== "string" || !userId.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        if (!adminId) {
            return res.status(401).json({
                success: false,
                message: "Admin authentication required"
            });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                role: true,
                isSuspended: true
            }
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        if (!user.isSuspended) {
            return res.status(400).json({
                success: false,
                message: "User is not suspended"
            });
        }

        const updatedUser = await prisma.$transaction(async (tx) => {
            const updated = await tx.user.update({
                where: { id: userId },
                data: { isSuspended: false },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                    isSuspended: true
                }
            });

            await tx.adminAuditLog.create({
                data: {
                    adminId,
                    targetUserId: userId,
                    action: "USER_REACTIVATED",
                    details: JSON.stringify({ role: user.role })
                }
            });

            return updated;
        });

        return res.status(200).json({
            success: true,
            message: "User reactivated successfully",
            user: updatedUser
        });

    } catch (error) {
        console.error("Admin reactivate user error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to reactivate user"
        });
    }
};

// PATCH /api/admin/users/:id/role
export const changeUserRole = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = req.params.id;
        const adminId = req.user?.userId;
        const { role: newRole } = req.body;

        if (typeof userId !== "string" || !userId.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        if (!adminId) {
            return res.status(401).json({
                success: false,
                message: "Admin authentication required"
            });
        }

        const allowedRoles = ["Customer", "SupportAgent"];

        if (
            typeof newRole !== "string" ||
            !allowedRoles.includes(newRole)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid role. Allowed roles: Customer, SupportAgent"
            });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                role: true
            }
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        if (user.role === "Admin") {
            return res.status(403).json({
                success: false,
                message: "Admin roles cannot be changed through this endpoint"
            });
        }

        if (user.role === "Professional" || newRole === "Professional") {
            return res.status(403).json({
                success: false,
                message: "Professional role changes must use the application approval workflow"
            });
        }

        if (user.role === newRole) {
            return res.status(400).json({
                success: false,
                message: "User already has this role"
            });
        }

        const updatedUser = await prisma.$transaction(async (tx) => {
            const updated = await tx.user.update({
                where: { id: userId },
                data: { role: newRole },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                    isSuspended: true
                }
            });

            await tx.adminAuditLog.create({
                data: {
                    adminId,
                    targetUserId: userId,
                    action: "USER_ROLE_CHANGED",
                    details: JSON.stringify({
                        previousRole: user.role,
                        newRole
                    })
                }
            });

            return updated;
        });

        return res.status(200).json({
            success: true,
            message: "User role updated successfully",
            user: updatedUser
        });

    } catch (error) {
        console.error("Admin change user role error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update user role"
        });
    }
};

// GET /api/admin/users/professionals
export const getAllProfessionals = async (
    req: Request,
    res: Response
) => {
    try {
        const trade =
            typeof req.query.trade === "string"
                ? req.query.trade.trim()
                : undefined;

        const search =
            typeof req.query.search === "string"
                ? req.query.search.trim()
                : undefined;

        const available =
            typeof req.query.available === "string"
                ? req.query.available
                : undefined;

        const suspended =
            typeof req.query.suspended === "string"
                ? req.query.suspended
                : undefined;

        const page = Number(req.query.page ?? 1);
        const limit = Number(req.query.limit ?? 10);

        if (
            !Number.isInteger(page) ||
            !Number.isInteger(limit) ||
            page < 1 ||
            limit < 1 ||
            limit > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination values"
            });
        }

        if (search && search.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Search must not exceed 100 characters"
            });
        }

        if (trade && trade.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Trade must not exceed 100 characters"
            });
        }

        if (
            available !== undefined &&
            !["true", "false"].includes(available)
        ) {
            return res.status(400).json({
                success: false,
                message: "Available must be true or false"
            });
        }

        if (
            suspended !== undefined &&
            !["true", "false"].includes(suspended)
        ) {
            return res.status(400).json({
                success: false,
                message: "Suspended must be true or false"
            });
        }

        const where = {
            role: "Professional",
            ...(trade ? { trade } : {}),
            ...(available !== undefined
                ? { available: available === "true" }
                : {}),
            ...(suspended !== undefined
                ? { isSuspended: suspended === "true" }
                : {}),
            ...(search
                ? {
                    OR: [
                        {
                            name: {
                                contains: search,
                                mode: "insensitive" as const
                            }
                        },
                        {
                            email: {
                                contains: search,
                                mode: "insensitive" as const
                            }
                        }
                    ]
                }
                : {})
        };

        const [professionals, total] = await Promise.all([
            prisma.user.findMany({
                where,
                select: {
                    id: true,
                    name: true,
                    email: true,
                    phone: true,
                    trade: true,
                    available: true,
                    isSuspended: true,
                    rating: true,
                    jobsDone: true,
                    serviceRadiusKm: true,
                    createdAt: true
                },
                orderBy: {
                    createdAt: "desc"
                },
                skip: (page - 1) * limit,
                take: limit
            }),
            prisma.user.count({ where })
        ]);

        return res.status(200).json({
            success: true,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            },
            professionals
        });

    } catch (error) {
        console.error("Admin get professionals error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve professionals"
        });
    }
};
