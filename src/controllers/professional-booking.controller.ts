import { Request, Response } from "express";
import { prisma } from "../config/prisma";
import { createNotification } from "../services/notification.service";

const calculateDistance = (
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
): number => {
    const toRadians = (degrees: number) =>
        degrees * (Math.PI / 180);

    const earthRadiusKm = 6371;

    const dLat = toRadians(lat2 - lat1);
    const dLon = toRadians(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLon / 2) ** 2;

    return earthRadiusKm * 2 * Math.atan2(
        Math.sqrt(a),
        Math.sqrt(1 - a)
    );
};

// GET /api/bookings/available
export const getAvailableBookings = async (
    req: Request,
    res: Response
) => {
    try {
        const professional = await prisma.user.findUnique({
            where: { id: req.user!.userId },
            select: {
                trade: true,
                available: true,
                latitude: true,
                longitude: true,
                serviceRadiusKm: true
            }
        });

        if (!professional || !professional.trade) {
            return res.status(400).json({
                success: false,
                message: "Professional trade is not configured"
            });
        }

        if (!professional.available) {
            return res.status(403).json({
                success: false,
                message: "You must be available to view bookings"
            });
        }
        
        if (
    professional.latitude === null ||
    professional.longitude === null ||
    professional.serviceRadiusKm === null
) {
    return res.status(400).json({
        success: false,
        message: "Professional location and service radius must be configured"
    });
}

       const allBookings = await prisma.booking.findMany({
         where: {
            status: "Pending",
            professionalId: null,
           serviceName: {
            equals: professional.trade,
            mode: "insensitive"
          },
           latitude: { not: null },
           longitude: { not: null }
         },
        orderBy: {
           scheduledAt: "asc"
          }
      });

        const bookings = allBookings.filter((booking) => {
          const distanceKm = calculateDistance(
            professional.latitude!,
            professional.longitude!,
            booking.latitude!,
            booking.longitude!
          );

    return distanceKm <= professional.serviceRadiusKm!;
});

        return res.status(200).json({
            success: true,
            bookings
        });

    } catch (error) {
        console.error("Get available bookings error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch available bookings"
        });
    }
};

// PATCH /api/bookings/:id/accept
export const acceptBooking = async (
    req: Request,
    res: Response
) => {
    try {
        const bookingId = req.params.id;
        const professionalId = req.user!.userId;

        if (typeof bookingId !== "string" || !bookingId.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid booking ID"
            });
        }

        const booking = await prisma.$transaction(async (tx) => {
            // Lock the professional row so profile updates cannot race
            // with the availability and service-area checks.
            const professionals = await tx.$queryRaw<Array<{
                id: string;
                role: string;
                isSuspended: boolean;
                trade: string | null;
                available: boolean;
                latitude: number | null;
                longitude: number | null;
                serviceRadiusKm: number | null;
            }>>`
                SELECT
                    "id",
                    "role",
                    "isSuspended",
                    "trade",
                    "available",
                    "latitude",
                    "longitude",
                    "serviceRadiusKm"
                FROM "User"
                WHERE "id" = ${professionalId}
                FOR UPDATE
            `;

            const professional = professionals[0];

            if (
                !professional ||
                professional.role !== "Professional" ||
                professional.isSuspended
            ) {
                throw new Error("PROFESSIONAL_NOT_AUTHORIZED");
            }

            if (!professional.trade) {
                throw new Error("PROFESSIONAL_TRADE_NOT_CONFIGURED");
            }

            if (!professional.available) {
                throw new Error("PROFESSIONAL_NOT_AVAILABLE");
            }

            if (
                professional.latitude === null ||
                professional.longitude === null ||
                professional.serviceRadiusKm === null
            ) {
                throw new Error("PROFESSIONAL_LOCATION_NOT_CONFIGURED");
            }

            const targetBooking = await tx.booking.findFirst({
                where: {
                    id: bookingId,
                    status: "Pending",
                    professionalId: null,
                    serviceName: {
                        equals: professional.trade,
                        mode: "insensitive"
                    }
                }
            });

            if (!targetBooking) {
                throw new Error("BOOKING_NOT_AVAILABLE");
            }

            if (
                targetBooking.latitude === null ||
                targetBooking.longitude === null
            ) {
                throw new Error("BOOKING_LOCATION_UNAVAILABLE");
            }

            const distanceKm = calculateDistance(
                professional.latitude,
                professional.longitude,
                targetBooking.latitude,
                targetBooking.longitude
            );

            if (distanceKm > professional.serviceRadiusKm) {
                throw new Error("BOOKING_OUTSIDE_SERVICE_RADIUS");
            }

            const result = await tx.booking.updateMany({
                where: {
                    id: bookingId,
                    status: "Pending",
                    professionalId: null,
                    serviceName: {
                        equals: professional.trade,
                        mode: "insensitive"
                    }
                },
                data: {
                    professionalId,
                    status: "Accepted"
                }
            });

            if (result.count !== 1) {
                throw new Error("BOOKING_NOT_AVAILABLE");
            }

            return tx.booking.findUnique({
                where: { id: bookingId }
            });
        }, {
            isolationLevel: "Serializable"
        });

        if (booking) {
            try {
                await createNotification({
                    userId: booking.customerId,
                    title: "Professional accepted your booking",
                    message: `Your ${booking.serviceName} booking has been accepted.`,
                    type: "BOOKING_ACCEPTED",
                    bookingId: booking.id
                });
            } catch (notificationError) {
                console.error("Acceptance notification error:", notificationError);
            }
        }

        return res.status(200).json({
            success: true,
            message: "Booking accepted successfully",
            booking
        });

    } catch (error) {
        if (error instanceof Error) {
            const responses: Record<string, { status: number; message: string }> = {
                PROFESSIONAL_NOT_AUTHORIZED: {
                    status: 403,
                    message: "Professional account is not authorized to accept bookings"
                },
                PROFESSIONAL_TRADE_NOT_CONFIGURED: {
                    status: 400,
                    message: "Professional trade is not configured"
                },
                PROFESSIONAL_NOT_AVAILABLE: {
                    status: 403,
                    message: "You must be available to accept bookings"
                },
                PROFESSIONAL_LOCATION_NOT_CONFIGURED: {
                    status: 400,
                    message: "Professional location and service radius must be configured"
                },
                BOOKING_NOT_AVAILABLE: {
                    status: 409,
                    message: "Booking is no longer available or does not match your trade"
                },
                BOOKING_LOCATION_UNAVAILABLE: {
                    status: 422,
                    message: "Booking location coordinates are unavailable"
                },
                BOOKING_OUTSIDE_SERVICE_RADIUS: {
                    status: 403,
                    message: "Booking is outside your service radius"
                }
            };

            const response = responses[error.message];

            if (response) {
                return res.status(response.status).json({
                    success: false,
                    message: response.message
                });
            }

            if ("code" in error && error.code === "P2034") {
                return res.status(409).json({
                    success: false,
                    message: "A concurrent update occurred. Please try accepting the booking again."
                });
            }
        }

        console.error("Accept booking error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to accept booking"
        });
    }
};

// GET /api/bookings/assigned
export const getAssignedBookings = async (
    req: Request,
    res: Response
) => {
    try {
        const bookings = await prisma.booking.findMany({
            where: {
                professionalId: req.user!.userId
            },
            orderBy: {
                createdAt: "desc"
            }
        });

        return res.status(200).json({
            success: true,
            bookings
        });

    } catch (error) {
        console.error("Get assigned bookings error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch assigned bookings"
        });
    }
};

// PATCH /api/bookings/:id/start
export const startBooking = async (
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

        const booking = await prisma.$transaction(async (tx) => {
            const acceptedQuotation = await tx.quotation.findFirst({
                where: {
                    bookingId,
                    professionalId: req.user!.userId,
                    status: "Accepted"
                },
                select: {
                    id: true
                }
            });

            if (!acceptedQuotation) {
                return null;
            }

            const result = await tx.booking.updateMany({
                where: {
                    id: bookingId,
                    professionalId: req.user!.userId,
                    status: "Accepted"
                },
                data: {
                    status: "In Progress"
                }
            });

            if (result.count !== 1) {
                throw new Error("BOOKING_NOT_AVAILABLE");
            }

            return tx.booking.findUnique({
                where: { id: bookingId }
            });
        });

        if (!booking) {
            return res.status(409).json({
                success: false,
                message: "Customer must accept a quotation before work can start"
            });
        }

        try {
            await createNotification({
                userId: booking.customerId,
                title: "Your service has started",
                message: `Your ${booking.serviceName} service is now in progress.`,
                type: "BOOKING_STARTED",
                bookingId: booking.id
            });
        } catch (notificationError) {
            console.error("Start notification error:", notificationError);
        }

        return res.status(200).json({
            success: true,
            message: "Booking started successfully",
            booking
        });

    } catch (error) {
        if (
            error instanceof Error &&
            error.message === "BOOKING_NOT_AVAILABLE"
        ) {
            return res.status(404).json({
                success: false,
                message: "Accepted booking not found"
            });
        }

        console.error("Start booking error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to start booking"
        });
    }
};
     

// PATCH /api/bookings/:id/complete
export const completeBooking = async (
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

        const booking = await prisma.$transaction(async (tx) => {
            const result = await tx.booking.updateMany({
                where: {
                    id: bookingId,
                    professionalId: req.user!.userId,
                    status: "In Progress"
                },
                data: {
                    status: "Completed"
                }
            });

            if (result.count === 0) {
                return null;
            }

            await tx.user.update({
                where: {
                    id: req.user!.userId
                },
                data: {
                    jobsDone: {
                        increment: 1
                    }
                }
            });

            return tx.booking.findUnique({
                where: { id: bookingId }
            });
        });

        if (!booking) {
            return res.status(404).json({
                success: false,
                message: "In-progress booking not found"
            });
        }

       try {
            await createNotification({
                 userId: booking.customerId,
                 title: "Your service is completed",
                 message: `Your ${booking.serviceName} service has been completed.`,
                 type: "BOOKING_COMPLETED",
                 bookingId: booking.id
              });
            } catch (notificationError) {
               console.error("Completion notification error:", notificationError);
             }

        return res.status(200).json({
            success: true,
            message: "Booking completed successfully",
            booking
        });

    } catch (error) {
        console.error("Complete booking error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to complete booking"
        });
    }
};
