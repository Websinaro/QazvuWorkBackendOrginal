import { Request, Response } from "express";
import { prisma } from "../config/prisma";

// GET /api/admin/bookings
export const getAllBookings = async (
    req: Request,
    res: Response
) => {
    try {
        const allowedStatuses = [
            "Pending",
            "Accepted",
            "In Progress",
            "Completed",
            "Cancelled"
        ];

        const status =
            typeof req.query.status === "string"
                ? req.query.status
                : undefined;

        if (status && !allowedStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid booking status",
                allowedStatuses
            });
        }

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
                message: "Page must be positive and limit must be between 1 and 100"
            });
        }

        const where = status ? { status } : {};

        const [bookings, totalBookings] = await Promise.all([
            prisma.booking.findMany({
                where,
                include: {
                    customer: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                            phone: true
                        }
                    },
                    professional: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                            phone: true,
                            trade: true
                        }
                    }
                },
                orderBy: {
                    createdAt: "desc"
                },
                skip: (page - 1) * limit,
                take: limit
            }),

            prisma.booking.count({ where })
        ]);

        return res.status(200).json({
            success: true,
            pagination: {
                page,
                limit,
                totalBookings,
                totalPages: Math.ceil(totalBookings / limit)
            },
            bookings
        });

    } catch (error) {
        console.error("Admin get bookings error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve bookings"
        });
    }
};

// GET /api/admin/bookings/:id
export const getAdminBookingById = async (
    req: Request,
    res: Response
) => {
    try {
        const bookingId = req.params.id;

        if (typeof bookingId !== "string" || !bookingId.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid booking ID"
            });
        }

        const booking = await prisma.booking.findUnique({
            where: {
                id: bookingId
            },
            include: {
                customer: {
                    select: {
                        id: true,
                        name: true,
                        email: true,
                        phone: true
                    }
                },
                professional: {
                    select: {
                        id: true,
                        name: true,
                        email: true,
                        phone: true,
                        trade: true
                    }
                },
                quotations: {
                    orderBy: {
                        createdAt: "desc"
                    }
                },
                payments: {
                    select: {
                        id: true,
                        amount: true,
                        currency: true,
                        provider: true,
                        status: true,
                        paymentMethod: true,
                        capturedAt: true,
                        createdAt: true
                    },
                    orderBy: {
                        createdAt: "desc"
                    }
                },
                review: true
            }
        });

        if (!booking) {
            return res.status(404).json({
                success: false,
                message: "Booking not found"
            });
        }

        return res.status(200).json({
            success: true,
            booking
        });

    } catch (error) {
        console.error("Admin get booking details error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve booking details"
        });
    }
};
