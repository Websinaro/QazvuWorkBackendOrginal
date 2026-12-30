import { Request, Response } from "express";
import { prisma } from "../config/prisma";

// GET /api/professional/dashboard
export const getProfessionalDashboard = async (
    req: Request,
    res: Response
) => {
    try {
        const professionalId = req.user!.userId;

        const professional = await prisma.user.findUnique({
            where: {
                id: professionalId
            },
            select: {
                id: true,
                name: true,
                trade: true,
                available: true,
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

        const [
            activeBookings,
            pendingBookings,
            completedBookings
        ] = await Promise.all([
            prisma.booking.count({
                where: {
                    professionalId,
                    status: "In Progress"
                }
            }),

            prisma.booking.count({
                where: {
                    professionalId,
                    status: "Accepted"
                }
            }),

            prisma.booking.count({
                where: {
                    professionalId,
                    status: "Completed"
                }
            })
        ]);

        return res.status(200).json({
            success: true,
            dashboard: {
                professional,
                statistics: {
                    activeBookings,
                    acceptedBookings: pendingBookings,
                    completedBookings
                }
            }
        });

    } catch (error) {
        console.error("Professional dashboard error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load professional dashboard"
        });
    }
};
