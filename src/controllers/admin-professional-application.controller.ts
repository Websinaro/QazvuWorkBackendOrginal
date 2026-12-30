import { Request, Response } from "express";
import { prisma } from "../config/prisma";

export const getAllApplications = async (
    req: Request,
    res: Response
) => {
    try {
        const status = req.query.status;
        const search = req.query.search;

        const page = Number(req.query.page ?? 1);
        const limit = Number(req.query.limit ?? 10);

        if (
            !Number.isInteger(page) || page < 1 ||
            !Number.isInteger(limit) || limit < 1 || limit > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination values"
            });
        }

        const allowedStatuses = ["Pending", "Approved", "Rejected"];

        if (
            status !== undefined &&
            (
                typeof status !== "string" ||
                !allowedStatuses.includes(status)
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid application status"
            });
        }

        if (
            search !== undefined &&
            typeof search !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid search value"
            });
        }

        const where: any = {
            ...(status ? { status: status as string } : {}),
            ...(search?.trim()
                ? {
                    user: {
                        OR: [
                            {
                                name: {
                                    contains: search.trim(),
                                    mode: "insensitive"
                                }
                            },
                            {
                                email: {
                                    contains: search.trim(),
                                    mode: "insensitive"
                                }
                            }
                        ]
                    }
                }
                : {})
        };

        const [applications, total] = await prisma.$transaction([
            prisma.professionalApplication.findMany({
                where,
                orderBy: {
                    createdAt: "desc"
                },
                skip: (page - 1) * limit,
                take: limit,
                include: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                            phone: true,
                            role: true
                        }
                    }
                }
            }),
            prisma.professionalApplication.count({ where })
        ]);

        return res.status(200).json({
            success: true,
            applications,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        });

    } catch (error) {
        console.error("Get applications error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

export const approveApplication = async (
    req: Request,
    res: Response
) => {
    try {
        const id = req.params.id;
        const adminId = req.user?.userId;

        if (!adminId) {
            return res.status(401).json({
                success: false,
                message: "Admin authentication required"
            });
        }

        if (typeof id !== "string" || !id.trim()) {
          return res.status(400).json({
            success: false,
            message: "Valid application ID is required"
           });
          }

        const result = await prisma.$transaction(async (tx) => {
            const application =
                await tx.professionalApplication.findUnique({
                    where: { id }
                });

            if (!application) {
                throw new Error("APPLICATION_NOT_FOUND");
            }

            if (application.status !== "Pending") {
                throw new Error("APPLICATION_ALREADY_REVIEWED");
            }

            const updatedApplication =
                await tx.professionalApplication.updateMany({
                    where: {
                        id,
                        status: "Pending"
                    },
                    data: {
                        status: "Approved",
                        reviewedAt: new Date(),
                        adminNote: null
                    }
                });

            if (updatedApplication.count !== 1) {
                throw new Error("APPLICATION_ALREADY_REVIEWED");
            }

            const updatedUser = await tx.user.updateMany({
                where: {
                    id: application.userId,
                    role: "Customer"
                },
                data: {
                    role: "Professional",
                    trade: application.trade
                }
            });

            if (updatedUser.count !== 1) {
                throw new Error("USER_ROLE_UPDATE_FAILED");
            }

            await tx.adminAuditLog.create({
                data: {
                    adminId: adminId!,
                    targetUserId: application.userId,
                    action: "PROFESSIONAL_APPLICATION_APPROVED",
                    details: JSON.stringify({
                        applicationId: id,
                        trade: application.trade
                    })
                }
            });

            return tx.professionalApplication.findUnique({
                where: { id },
                include: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                            role: true,
                            trade: true
                        }
                    }
                }
            });
        });

        return res.status(200).json({
            success: true,
            message: "Professional application approved successfully",
            application: result
        });

    } catch (error) {
        if (error instanceof Error) {
            if (error.message === "APPLICATION_NOT_FOUND") {
                return res.status(404).json({
                    success: false,
                    message: "Application not found"
                });
            }

            if (error.message === "APPLICATION_ALREADY_REVIEWED") {
                return res.status(409).json({
                    success: false,
                    message: "Application has already been reviewed"
                });
            }

            if (error.message === "USER_ROLE_UPDATE_FAILED") {
                return res.status(409).json({
                    success: false,
                    message: "User is no longer eligible for approval"
                });
            }
        }

        console.error("Approve application error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

export const rejectApplication = async (
    req: Request,
    res: Response
) => {
    try {
        const id = req.params.id;

        if (typeof id !== "string" || !id.trim()) {
          return res.status(400).json({
            success: false,
            message: "Valid application ID is required"
            });
           }
        const { adminNote } = req.body;

        if (
            adminNote !== undefined &&
            adminNote !== null &&
            (
                typeof adminNote !== "string" ||
                adminNote.trim().length > 1000
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Admin note must be text with a maximum of 1000 characters"
            });
        }

        const adminId = req.user?.userId;

        if (!adminId) {
            return res.status(401).json({
                success: false,
                message: "Admin authentication required"
            });
        }

        const application = await prisma.$transaction(async (tx) => {
            const existing = await tx.professionalApplication.findUnique({
                where: { id }
            });

            if (!existing) {
                throw new Error("APPLICATION_NOT_FOUND");
            }

            const updated = await tx.professionalApplication.updateMany({
                where: {
                    id,
                    status: "Pending"
                },
                data: {
                    status: "Rejected",
                    adminNote: adminNote?.trim() || null,
                    reviewedAt: new Date()
                }
            });

            if (updated.count !== 1) {
                throw new Error("APPLICATION_ALREADY_REVIEWED");
            }

            await tx.adminAuditLog.create({
                data: {
                    adminId,
                    targetUserId: existing.userId,
                    action: "PROFESSIONAL_APPLICATION_REJECTED",
                    details: JSON.stringify({
                        applicationId: id,
                        adminNote: adminNote?.trim() || null
                    })
                }
            });

            return tx.professionalApplication.findUnique({
                where: { id },
                include: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                            role: true
                        }
                    }
                }
            });
        });

        return res.status(200).json({
            success: true,
            message: "Professional application rejected",
            application
        });

    } catch (error) {
        if (error instanceof Error) {
            if (error.message === "APPLICATION_NOT_FOUND") {
                return res.status(404).json({
                    success: false,
                    message: "Application not found"
                });
            }

            if (error.message === "APPLICATION_ALREADY_REVIEWED") {
                return res.status(409).json({
                    success: false,
                    message: "Application has already been reviewed"
                });
            }
        }

        console.error("Reject application error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};
