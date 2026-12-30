
import { Request, Response } from "express";
import { prisma } from "../config/prisma";
import { createNotification } from "../services/notification.service";

// POST /api/quotations
export const createQuotation = async (
    req: Request,
    res: Response
) => {
    try {
        const { bookingId, amount, description } = req.body;

        if (
            typeof bookingId !== "string" ||
            !bookingId.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid booking ID is required"
            });
        }

        if (
            typeof amount !== "string" &&
            typeof amount !== "number"
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid quotation amount is required"
            });
        }

        const amountString = String(amount);

        if (
            !/^\d+(\.\d{1,2})?$/.test(amountString) ||
            !Number.isFinite(Number(amountString)) ||
            Number(amountString) <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Amount must be greater than zero with at most two decimal places"
            });
        }

        if (
            description !== undefined &&
            (typeof description !== "string" ||
                description.length > 1000)
        ) {
            return res.status(400).json({
                success: false,
                message: "Description must be at most 1000 characters"
            });
        }

        const professionalId = req.user!.userId;

        const booking = await prisma.booking.findFirst({
            where: {
                id: bookingId,
                professionalId,
                status: "Accepted"
            },
            select: {
                id: true,
                customerId: true,
                serviceName: true
            }
        });

        if (!booking) {
            return res.status(404).json({
                success: false,
                message: "Accepted booking not found"
            });
        }

        const existingQuotation = await prisma.quotation.findFirst({
            where: {
                bookingId,
                status: {
                    in: ["Pending", "Accepted"]
                }
            }
        });

        if (existingQuotation) {
            return res.status(409).json({
                success: false,
                message: "An active quotation already exists for this booking"
            });
        }

        const quotation = await prisma.quotation.create({
            data: {
                bookingId,
                professionalId,
                amount: amountString,
                description: description?.trim() || null
            }
        });

        try {
            await createNotification({
                userId: booking.customerId,
                title: "New quotation received",
                message: `Your professional submitted a quotation for ${booking.serviceName}.`,
                type: "QUOTATION_CREATED",
                bookingId
            });
        } catch (notificationError) {
            console.error(
                "Quotation notification error:",
                notificationError
            );
        }

        return res.status(201).json({
            success: true,
            message: "Quotation created successfully",
            quotation
        });

    } catch (error: any) {
        if (error?.code === "P2002") {
            return res.status(409).json({
                success: false,
                message: "An active quotation already exists for this booking"
            });
        }

        console.error("Create quotation error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create quotation"
        });
    }
};

// GET /api/quotations/my
export const getMyQuotations = async (
    req: Request,
    res: Response
) => {
    try {
        const quotations = await prisma.quotation.findMany({
            where: {
                booking: {
                    customerId: req.user!.userId
                }
            },
            include: {
                booking: {
                    select: {
                        id: true,
                        serviceName: true,
                        scheduledAt: true,
                        status: true,
                        addressLine1: true,
                        city: true
                    }
                },
                professional: {
                    select: {
                        id: true,
                        name: true,
                        trade: true,
                        rating: true,
                        jobsDone: true
                    }
                }
            },
            orderBy: {
                createdAt: "desc"
            }
        });

        return res.status(200).json({
            success: true,
            quotations
        });

    } catch (error) {
        console.error("Get quotations error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch quotations"
        });
    }
};

// PATCH /api/quotations/:id/accept
export const acceptQuotation = async (
    req: Request,
    res: Response
) => {
    try {
        const quotationId = Array.isArray(req.params.id)
           ? req.params.id[0]
           : req.params.id;
        const customerId = req.user!.userId;

        const quotation = await prisma.quotation.findFirst({
            where: {
                id: quotationId,
                booking: {
                    customerId,
                    status: "Accepted"
                },
                status: "Pending"
            },
            select: {
                id: true,
                bookingId: true,
                professionalId: true
            }
        });

        if (!quotation) {
            return res.status(404).json({
                success: false,
                message: "Pending quotation not found"
            });
        }

        await prisma.$transaction(async (tx) => {
            const result = await tx.quotation.updateMany({
                where: {
                    id: quotation.id,
                    status: "Pending"
                },
                data: {
                    status: "Accepted"
                }
            });

            if (result.count !== 1) {
                throw new Error("QUOTATION_ALREADY_PROCESSED");
            }

            await tx.quotation.updateMany({
                where: {
                    bookingId: quotation.bookingId,
                    id: {
                        not: quotation.id
                    },
                    status: "Pending"
                },
                data: {
                    status: "Rejected"
                }
            });
        });

        await createNotification({
            userId: quotation.professionalId,
            title: "Quotation accepted",
            message: "The customer accepted your quotation.",
            type: "QUOTATION_ACCEPTED",
            bookingId: quotation.bookingId
        });

        return res.status(200).json({
            success: true,
            message: "Quotation accepted successfully"
        });

    } catch (error) {
        if (
            error instanceof Error &&
            error.message === "QUOTATION_ALREADY_PROCESSED"
        ) {
            return res.status(409).json({
                success: false,
                message: "Quotation has already been processed"
            });
        }

        console.error("Accept quotation error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to accept quotation"
        });
    }
};


// PATCH /api/quotations/:id/reject
export const rejectQuotation = async (
    req: Request,
    res: Response
) => {
    try {
        const quotationId = Array.isArray(req.params.id)
           ? req.params.id[0]
           : req.params.id;
        const customerId = req.user!.userId;

        const result = await prisma.quotation.updateMany({
            where: {
                id: quotationId,
                status: "Pending",
                booking: {
                    customerId,
                    status: "Accepted"
                }
            },
            data: {
                status: "Rejected"
            }
        });

        if (result.count !== 1) {
            return res.status(404).json({
                success: false,
                message: "Pending quotation not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Quotation rejected successfully"
        });

    } catch (error) {
        console.error("Reject quotation error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to reject quotation"
        });
    }
};
