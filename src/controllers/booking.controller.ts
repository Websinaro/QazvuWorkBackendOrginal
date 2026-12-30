
import { Request, Response } from "express";
import { prisma } from "../config/prisma";
import { services } from "../data/services";
import {
    findEligibleProfessionals,
    createNotification
} from "../services/notification.service";

// POST /api/bookings
export const createBooking = async (req: Request, res: Response) => {
    try {
        const {
            serviceName,
            description,
            scheduledAt,
            addressId
        } = req.body;

        if (
            typeof serviceName !== "string" ||
            !serviceName.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Service name is required"
            });
        }

        const selectedService = services.find(
            service =>
                service.name.toLowerCase() === serviceName.trim().toLowerCase()
        );

        if (!selectedService) {
            return res.status(400).json({
                success: false,
                message: "Invalid service selected"
            });
        }

        if (
            typeof scheduledAt !== "string" ||
            !scheduledAt.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Scheduled date and time are required"
            });
        }

        const bookingDate = new Date(scheduledAt);

        if (
            Number.isNaN(bookingDate.getTime()) ||
            bookingDate <= new Date()
        ) {
            return res.status(400).json({
                success: false,
                message: "Scheduled date and time must be in the future"
            });
        }

        if (
            addressId !== undefined &&
            (typeof addressId !== "string" || !addressId.trim())
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid address ID"
            });
        }

        if (
            description !== undefined &&
            (typeof description !== "string" || description.length > 1000)
        ) {
            return res.status(400).json({
                success: false,
                message: "Description must be a string of at most 1000 characters"
            });
        }

        if (req.user!.role !== "Customer") {
            return res.status(403).json({
                success: false,
                message: "Only customers can create bookings"
            });
        }

        const customerId = req.user!.userId;

        if (!addressId) {
            return res.status(400).json({
                success: false,
                message: "A saved address is required"
            });
        }

        const address = await prisma.address.findFirst({
            where: {
                id: addressId,
                userId: customerId
            }
        });

        if (!address) {
            return res.status(404).json({
                success: false,
                message: "Address not found"
            });
        }

        const booking = await prisma.booking.create({
            data: {
                customerId,
                serviceName: selectedService.name,
                description: description?.trim() || null,
                scheduledAt: bookingDate,
                addressId: address.id,
                addressLine1: address.line1,
                city: address.city,
                pincode: address.pincode,
                latitude: address.latitude,
                longitude: address.longitude
            }
        });

        // Notify eligible professionals
         try {
            if (
                booking.latitude !== null &&
                booking.longitude !== null
              ) {
             const professionals = await findEligibleProfessionals(
                booking.serviceName,
                booking.latitude,
                booking.longitude
              );

            await Promise.all(
                professionals.map(professional =>
                  createNotification({
                      userId: professional.id,
                      title: "New booking nearby",
                      message: `${booking.serviceName} booking available in ${booking.city}.`,
                      type: "BOOKING_NEW",
                      bookingId: booking.id
                 })
              )
            );

          console.log(
              `Notified ${professionals.length} eligible professionals`
          );
        }
     } catch (notificationError) {
         console.error(
            "Booking notification error:",
             notificationError
           );
        }

        return res.status(201).json({
            success: true,
            message: "Booking created successfully",
            booking
        });

    } catch (error) {
        console.error("Create booking error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

// GET /api/bookings/my
export const getMyBookings = async (req: Request, res: Response) => {
    try {
        const bookings = await prisma.booking.findMany({
            where: {
                customerId: req.user!.userId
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
        console.error("Get bookings error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

// GET /api/bookings/:id
export const getBookingById = async (req: Request, res: Response) => {
    try {
        const bookingId = req.params.id;

        if (typeof bookingId !== "string" || !bookingId.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid booking ID"
            });
        }

        const booking = await prisma.booking.findFirst({
            where: {
                id: bookingId,
                customerId: req.user!.userId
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
        console.error("Get booking error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

// PATCH /api/bookings/:id/cancel
export const cancelBooking = async (req: Request, res: Response) => {
    try {
        const bookingId = req.params.id;

        if (typeof bookingId !== "string" || !bookingId.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid booking ID"
            });
        }

        const result = await prisma.booking.updateMany({
            where: {
                id: bookingId,
                customerId: req.user!.userId,
                status: {
                    in: ["Pending", "Accepted"]
                }
            },
            data: {
                status: "Cancelled"
            }
        });

        if (result.count === 0) {
            const booking = await prisma.booking.findFirst({
                where: {
                    id: bookingId,
                    customerId: req.user!.userId
                }
            });

            if (!booking) {
                return res.status(404).json({
                    success: false,
                    message: "Booking not found"
                });
            }

            return res.status(400).json({
                success: false,
                message: "This booking cannot be cancelled"
            });
        }

        const updatedBooking = await prisma.booking.findFirst({
            where: {
                id: bookingId,
                customerId: req.user!.userId
            }
        });

        return res.status(200).json({
            success: true,
            message: "Booking cancelled successfully",
            booking: updatedBooking
        });

    } catch (error) {
        console.error("Cancel booking error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};
