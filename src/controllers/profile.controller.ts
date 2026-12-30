
import { Request, Response } from "express";
import { prisma } from "../config/prisma";

export const getProfile = async (req: Request, res: Response) => {
    try {
        const user = await prisma.user.findUnique({
            where: { id: req.user!.userId },
            select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                role: true,
                trade: true,
                available: true,
                rating: true,
                jobsDone: true,
                serviceRadiusKm: true,
                latitude: true,
                longitude: true,
                createdAt: true,
                updatedAt: true
            }
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        return res.status(200).json({
            success: true,
            user
        });
    } catch (error) {
        console.error("Get profile error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

export const updateProfile = async (req: Request, res: Response) => {
    try {
        const { name, available, serviceRadiusKm, latitude, longitude } = req.body;

        const isProfessional = req.user!.role === "Professional";

        const data: {
            name?: string;
            available?: boolean;
            serviceRadiusKm?: number | null;
            latitude?: number | null;
            longitude?: number | null;
        } = {};

        if (name !== undefined) {
            if (typeof name !== "string" || !name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Valid name is required"
                });
            }
            data.name = name.trim();
        }

        if (
            available !== undefined ||
            serviceRadiusKm !== undefined ||
            latitude !== undefined ||
            longitude !== undefined
        ) {
            if (!isProfessional) {
                return res.status(403).json({
                    success: false,
                    message: "Only professionals can update professional settings"
                });
            }
        }

        if (available !== undefined) {
            if (typeof available !== "boolean") {
                return res.status(400).json({
                    success: false,
                    message: "Availability must be boolean"
                });
            }
            data.available = available;
        }

        if (serviceRadiusKm !== undefined) {
            if (
                serviceRadiusKm !== null &&
                (!Number.isInteger(serviceRadiusKm) ||
                    serviceRadiusKm < 1 ||
                    serviceRadiusKm > 100)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Service radius must be between 1 and 100 km, or null"
                });
            }
            data.serviceRadiusKm = serviceRadiusKm;
        }

        if (latitude !== undefined) {
            if (
                latitude !== null &&
                (typeof latitude !== "number" ||
                    !Number.isFinite(latitude) ||
                    latitude < -90 ||
                    latitude > 90)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Latitude must be between -90 and 90, or null"
                });
            }
            data.latitude = latitude;
        }

        if (longitude !== undefined) {
            if (
                longitude !== null &&
                (typeof longitude !== "number" ||
                    !Number.isFinite(longitude) ||
                    longitude < -180 ||
                    longitude > 180)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Longitude must be between -180 and 180, or null"
                });
            }
            data.longitude = longitude;
        }

        if (Object.keys(data).length === 0) {
            return res.status(400).json({
                success: false,
                message: "No valid fields provided"
            });
        }

        const user = await prisma.user.update({
            where: { id: req.user!.userId },
            data,
            select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                role: true,
                trade: true,
                available: true,
                rating: true,
                jobsDone: true,
                serviceRadiusKm: true,
                latitude: true,
                longitude: true,
                createdAt: true,
                updatedAt: true
            }
        });

        return res.status(200).json({
            success: true,
            user
        });
    } catch (error) {
        console.error("Update profile error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};
