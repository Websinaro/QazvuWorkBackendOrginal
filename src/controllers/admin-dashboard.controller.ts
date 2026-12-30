import { Request, Response } from "express";
import { prisma } from "../config/prisma";

export const getAdminDashboard = async (
    req: Request,
    res: Response
) => {
    try {
        const [
            totalCustomers,
            totalProfessionals,
            pendingApplications,
            bookingGroups,
            paymentSummary,
            totalReviews,
            ratingSummary
        ] = await Promise.all([
            prisma.user.count({
                where: { role: "Customer" }
            }),

            prisma.user.count({
                where: { role: "Professional" }
            }),

            prisma.professionalApplication.count({
                where: { status: "Pending" }
            }),

            prisma.booking.groupBy({
                by: ["status"],
                _count: { _all: true }
            }),

            prisma.payment.aggregate({
                where: { status: "Captured" },
                _sum: { amount: true },
                _count: { _all: true }
            }),

            prisma.review.count(),

            prisma.review.aggregate({
                _avg: { rating: true }
            })
        ]);

        const bookingsByStatus = Object.fromEntries(
            bookingGroups.map((group) => [
                group.status,
                group._count._all
            ])
        );

        return res.status(200).json({
            success: true,
            dashboard: {
                users: {
                    customers: totalCustomers,
                    professionals: totalProfessionals
                },
                applications: {
                    pending: pendingApplications
                },
                bookings: {
                    total: bookingGroups.reduce(
                        (sum, group) => sum + group._count._all,
                        0
                    ),
                    byStatus: bookingsByStatus
                },
                payments: {
                    capturedCount: paymentSummary._count._all,
                    capturedAmount: paymentSummary._sum.amount?.toString() ?? "0"
                },
                reviews: {
                    total: totalReviews,
                    averageRating: ratingSummary._avg.rating ?? 0
                }
            }
        });
    } catch (error) {
        console.error("Admin dashboard error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load admin dashboard"
        });
    }
};
