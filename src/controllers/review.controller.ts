import { Request, Response } from "express";
import { prisma } from "../config/prisma";

// POST /api/reviews
export const createReview = async (req: Request, res: Response) => {
    try {
        const customerId = req.user!.userId;
        const { bookingId, rating, comment } = req.body;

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
            !Number.isInteger(rating) ||
            rating < 1 ||
            rating > 5
        ) {
            return res.status(400).json({
                success: false,
                message: "Rating must be an integer between 1 and 5"
            });
        }

        if (
            comment !== undefined &&
            (typeof comment !== "string" || comment.length > 1000)
        ) {
            return res.status(400).json({
                success: false,
                message: "Comment must be a string with at most 1000 characters"
            });
        }

        const booking = await prisma.booking.findUnique({
            where: { id: bookingId },
            select: {
                id: true,
                customerId: true,
                professionalId: true,
                status: true
            }
        });

        if (!booking) {
            return res.status(404).json({
                success: false,
                message: "Booking not found"
            });
        }

        if (booking.customerId !== customerId) {
            return res.status(403).json({
                success: false,
                message: "You cannot review this booking"
            });
        }

        if (booking.status !== "Completed" || !booking.professionalId) {
            return res.status(400).json({
                success: false,
                message: "Only completed bookings can be reviewed"
            });
        }

        if (booking.professionalId === customerId) {
            return res.status(400).json({
                success: false,
                message: "You cannot review yourself"
            });
        }

        const result = await prisma.$transaction(async (tx) => {
            const review = await tx.review.create({
                data: {
                    bookingId,
                    customerId,
                    professionalId: booking.professionalId!,
                    rating,
                    comment: comment?.trim() || null
                }
            });

            const aggregate = await tx.review.aggregate({
                where: {
                    professionalId: booking.professionalId!
                },
                _avg: {
                    rating: true
                }
            });

            await tx.user.update({
                where: {
                    id: booking.professionalId!
                },
                data: {
                    rating: aggregate._avg.rating ?? 0
                }
            });

            return review;
        });

        return res.status(201).json({
            success: true,
            message: "Review submitted successfully",
            review: result
        });

    } catch (error: any) {
        if (error.code === "P2002") {
            return res.status(409).json({
                success: false,
                message: "This booking has already been reviewed"
            });
        }

        console.error("Create review error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to submit review"
        });
    }
};

// GET /api/reviews/professional/:professionalId
export const getProfessionalReviews = async (
    req: Request,
    res: Response
) => {
    try {
        const professionalId = req.params.professionalId;

        if (typeof professionalId !== "string") {
            return res.status(400).json({
              success: false,
              message: "Invalid professional ID"
            });
          }

        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(
            50,
            Math.max(1, Number(req.query.limit) || 20)
        );

        const professional = await prisma.user.findFirst({
            where: {
                id: professionalId,
                role: "Professional"
            },
            select: {
                id: true,
                name: true,
                rating: true,
                jobsDone: true
            }
        });

        if (!professional) {
            return res.status(404).json({
                success: false,
                message: "Professional not found"
            });
        }

        const [reviews, total] = await prisma.$transaction([
            prisma.review.findMany({
                where: { professionalId },
                include: {
                    customer: {
                        select: { name: true }
                    }
                },
                orderBy: {
                    createdAt: "desc"
                },
                skip: (page - 1) * limit,
                take: limit
            }),
            prisma.review.count({
                where: { professionalId }
            })
        ]);

        return res.json({
            success: true,
            professional,
            reviews,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            }
        });

    } catch (error) {
        console.error("Get professional reviews error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch reviews"
        });
    }
};

// GET /api/reviews/my
export const getMyReviews = async (req: Request, res: Response) => {
    try {
        const customerId = req.user!.userId;

        const reviews = await prisma.review.findMany({
            where: { customerId },
            include: {
                professional: {
                    select: {
                        id: true,
                        name: true,
                        trade: true
                    }
                }
            },
            orderBy: {
                createdAt: "desc"
            }
        });

        return res.json({
            success: true,
            count: reviews.length,
            reviews
        });

    } catch (error) {
        console.error("Get my reviews error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch your reviews"
        });
    }
};
