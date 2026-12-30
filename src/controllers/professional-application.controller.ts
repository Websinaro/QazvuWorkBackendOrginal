import { Request, Response } from "express";
import { prisma } from "../config/prisma";
import { services } from "../data/services";

export const submitApplication = async (req: Request, res: Response) => {
    try {
        const { trade, experience, description } = req.body;

        // Validate trade against the service catalog
        if (
           typeof trade !== "string" ||
           !trade.trim() ||
           trade.trim().length > 100
         ) {
           return res.status(400).json({
             success: false,
             message: "A valid trade is required"
            });
         }

        const selectedService = services.find(
            service => service.name.toLowerCase() === trade.trim().toLowerCase()
         );

         if (!selectedService) {
            return res.status(400).json({
               success: false,
               message: "Please select a valid service from the service catalog"
              });
           }       

        // Validate experience
        if (
            !Number.isInteger(experience) ||
            experience < 0 ||
            experience > 60
        ) {
            return res.status(400).json({
                success: false,
                message: "Experience must be a whole number between 0 and 60"
            });
        }

        // Validate optional description
        if (
            description !== undefined &&
            description !== null &&
            (typeof description !== "string" || description.trim().length > 1000)
        ) {
            return res.status(400).json({
                success: false,
                message: "Description must be text with a maximum of 1000 characters"
            });
        }

        const user = await prisma.user.findUnique({
            where: { id: req.user!.userId },
            select: {
                id: true,
                role: true
            }
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        if (user.role !== "Customer") {
            return res.status(403).json({
                success: false,
                message: "Only customers can apply to become professionals"
            });
        }

        const existingApplication =
            await prisma.professionalApplication.findUnique({
                where: { userId: user.id }
            });

        if (existingApplication) {
            return res.status(409).json({
                success: false,
                message: "You have already submitted an application",
                application: existingApplication
            });
        }

        const application = await prisma.professionalApplication.create({
            data: {
                userId: user.id,
                trade: selectedService.name,
                experience,
                description: description?.trim() || null
            }
        });

        return res.status(201).json({
            success: true,
            message: "Professional application submitted successfully",
            application
        });

    } catch (error) {
        console.error("Submit professional application error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

export const getMyApplication = async (req: Request, res: Response) => {
    try {
        const application =
            await prisma.professionalApplication.findUnique({
                where: {
                    userId: req.user!.userId
                }
            });

        if (!application) {
            return res.status(404).json({
                success: false,
                message: "You have not submitted an application"
            });
        }

        return res.status(200).json({
            success: true,
            application
        });

    } catch (error) {
        console.error("Get professional application error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};
