
import { Request, Response } from "express";
import { prisma } from "../config/prisma";

// Create a support ticket
export const createTicket = async (req: Request, res: Response) => {
    try {
        const { subject, message } = req.body;

        if (
            typeof subject !== "string" || !subject.trim() ||
            typeof message !== "string" || !message.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Subject and message are required"
            });
        }

        const ticket = await prisma.supportTicket.create({
            data: {
                subject: subject.trim(),
                userId: req.user!.userId,
                messages: {
                    create: {
                        message: message.trim(),
                        senderId: req.user!.userId
                    }
                }
            },
            include: {
                messages: true
            }
        });

        return res.status(201).json({
            success: true,
            message: "Support ticket created",
            ticket
        });

    } catch (error) {
        console.error("Create ticket error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

// Get all tickets belonging to logged-in user
export const getTickets = async (req: Request, res: Response) => {
    try {
        const tickets = await prisma.supportTicket.findMany({
            where: {
                userId: req.user!.userId
            },
            include: {
                messages: {
                    orderBy: {
                        createdAt: "asc"
                    }
                }
            },
            orderBy: {
                createdAt: "desc"
            }
        });

        return res.status(200).json({
            success: true,
            tickets
        });

    } catch (error) {
        console.error("Get tickets error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

// Get one ticket
export const getTicketById = async (req: Request, res: Response) => {
    try {
         const ticketId = req.params.id;

         if (typeof ticketId !== "string") {
           return res.status(400).json({
             success: false,
             message: "Invalid ticket ID"
             });
         }


        const ticket = await prisma.supportTicket.findFirst({
            where: {
                id: ticketId,
                userId: req.user!.userId
            },
            include: {
                messages: {
                    orderBy: {
                        createdAt: "asc"
                    }
                }
            }
        });

        if (!ticket) {
            return res.status(404).json({
                success: false,
                message: "Ticket not found"
            });
        }

        return res.status(200).json({
            success: true,
            ticket
        });

    } catch (error) {
        console.error("Get ticket error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

// Add a message to a ticket
export const addTicketMessage = async (req: Request, res: Response) => {
    try {

          const ticketId = req.params.id;

          if (typeof ticketId !== "string") {
             return res.status(400).json({
                 success: false,
                 message: "Invalid ticket ID"
             });
         }

        const { message } = req.body;

        if (typeof message !== "string" || !message.trim()) {
            return res.status(400).json({
                success: false,
                message: "Message is required"
            });
        }

        const ticket = await prisma.supportTicket.findFirst({
            where: {
                id: ticketId,
                userId: req.user!.userId
            }
        });

        if (!ticket) {
            return res.status(404).json({
                success: false,
                message: "Ticket not found"
            });
        }

        if (ticket.status !== "Open") {
            return res.status(400).json({
                success: false,
                message: "This ticket is not open"
            });
        }

        const newMessage = await prisma.ticketMessage.create({
            data: {
                ticketId: ticket.id,
                senderId: req.user!.userId,
                message: message.trim()
            }
        });

        return res.status(201).json({
            success: true,
            message: "Message added",
            ticketMessage: newMessage
        });

    } catch (error) {
        console.error("Add ticket message error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};
