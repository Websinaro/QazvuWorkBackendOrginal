import { dataCrypt } from "../config/data-crypt";
import { Request, Response } from "express";
import { prisma } from "../config/prisma";
import { getIO } from "../config/socket";

const getBookingAccess = async (bookingId: string, userId: string, role: string) => {
    const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        select: { id: true, customerId: true, professionalId: true }
    });

    if (!booking) return { booking: null, allowed: false };

    const allowed =
        (role === "Customer" && booking.customerId === userId) ||
        (role === "Professional" && booking.professionalId === userId);

    return { booking, allowed };
};

export const getChatMessages = async (req: Request, res: Response) => {
    try {
        const user = req.user!;
        const bookingIdParam = req.params.bookingId;

        if (typeof bookingIdParam !== "string" || !bookingIdParam.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid booking ID"
            });
        }

        const bookingId = bookingIdParam;

        const { booking, allowed } = await getBookingAccess(
            bookingId, user.userId, user.role
        );

        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found" });
        }

        if (!allowed || !booking.professionalId) {
            return res.status(403).json({ success: false, message: "You cannot access this chat" });
        }

        const limitValue = typeof req.query.limit === "string"
            ? Number(req.query.limit)
            : 50;
        const limit = Number.isInteger(limitValue)
            ? Math.min(Math.max(limitValue, 1), 100)
            : 50;

        const beforeValue = typeof req.query.before === "string"
            ? req.query.before
            : undefined;

        if (beforeValue && Number.isNaN(Date.parse(beforeValue))) {
            return res.status(400).json({ success: false, message: "Invalid before date" });
        }

        const messages = await prisma.chatMessage.findMany({
            where: {
                bookingId,
                ...(beforeValue ? { createdAt: { lt: new Date(beforeValue) } } : {})
            },
            include: {
                sender: {
                    select: { id: true, name: true, role: true }
                }
            },
            orderBy: { createdAt: "desc" },
            take: limit
        });

        return res.status(200).json({
            success: true,
            messages: messages.reverse().map(m => ({ ...m, content: dataCrypt().open(m.content) }))
        });
    } catch (error) {
        console.error("Get chat messages error:", error);
        return res.status(500).json({ success: false, message: "Could not load chat messages" });
    }
};

export const sendChatMessage = async (req: Request, res: Response) => {
    try {
        const user = req.user!;
        const bookingIdParam = req.params.bookingId;

        if (typeof bookingIdParam !== "string" || !bookingIdParam.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid booking ID"
            });
        }

        const bookingId = bookingIdParam;
        const content = req.body?.content;

        if (typeof content !== "string" || !content.trim() || content.trim().length > 5000) {
            return res.status(400).json({
                success: false,
                message: "Message must contain between 1 and 5000 characters"
            });
        }

        const { booking, allowed } = await getBookingAccess(
            bookingId, user.userId, user.role
        );

        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found" });
        }

        if (!allowed || !booking.professionalId) {
            return res.status(403).json({ success: false, message: "You cannot send messages in this chat" });
        }

        const message = await prisma.chatMessage.create({
            data: {
                bookingId,
                senderId: user.userId,
                content: dataCrypt().seal(content.trim())
            },
            include: {
                sender: {
                    select: { id: true, name: true, role: true }
                }
            }
        });

        message.content = content.trim();
        getIO()?.to(`booking:${bookingId}`).emit("chat:message", message);

        return res.status(201).json({
            success: true,
            message: "Message sent successfully",
            data: message
        });
    } catch (error) {
        console.error("Send chat message error:", error);
        return res.status(500).json({ success: false, message: "Could not send message" });
    }
};

export const markChatAsRead = async (req: Request, res: Response) => {
    try {
        const user = req.user!;
        const bookingIdParam = req.params.bookingId;

        if (typeof bookingIdParam !== "string" || !bookingIdParam.trim()) {
            return res.status(400).json({
                success: false,
                message: "Invalid booking ID"
            });
        }

        const bookingId = bookingIdParam;

        const { booking, allowed } = await getBookingAccess(
            bookingId, user.userId, user.role
        );

        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found" });
        }

        if (!allowed || !booking.professionalId) {
            return res.status(403).json({ success: false, message: "You cannot access this chat" });
        }

        const readAt = new Date();

        const result = await prisma.chatMessage.updateMany({
            where: {
                bookingId,
                senderId: { not: user.userId },
                readAt: null
            },
            data: { readAt }
        });

        getIO()?.to(`booking:${bookingId}`).emit("chat:read", {
            bookingId,
            userId: user.userId,
            readAt,
            updatedCount: result.count
        });

        return res.status(200).json({
            success: true,
            message: "Messages marked as read",
            updatedCount: result.count,
            readAt
        });
    } catch (error) {
        console.error("Mark chat as read error:", error);
        return res.status(500).json({ success: false, message: "Could not update read status" });
    }
};
