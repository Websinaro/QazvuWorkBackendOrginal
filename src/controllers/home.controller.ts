import { Request, Response } from "express";
import { prisma } from "../config/prisma";
import { services } from "../data/services";

export const getHome = async (req: Request, res: Response) => {
    try {
        const latitude = req.query.latitude;
        const longitude = req.query.longitude;

        if ((latitude === undefined) !== (longitude === undefined)) {
            return res.status(400).json({
                success: false,
                message: "Both latitude and longitude are required together"
            });
        }

        let coordinates: { latitude: number; longitude: number } | null = null;

        if (latitude !== undefined && longitude !== undefined) {
            const lat = Number(latitude);
            const lon = Number(longitude);

            if (
                !Number.isFinite(lat) ||
                !Number.isFinite(lon) ||
                lat < -90 || lat > 90 ||
                lon < -180 || lon > 180
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid coordinates"
                });
            }

            coordinates = { latitude: lat, longitude: lon };
        }

        const [banners, workers] = await Promise.all([
            prisma.banner.findMany({
                where: { isActive: true },
                orderBy: { sortOrder: "asc" }
            }),

            prisma.user.findMany({
                where: {
                    role: "Professional",
                    available: true,
                    trade: { not: null },
                    latitude: { not: null },
                    longitude: { not: null }
                },
                select: {
                    id: true,
                    name: true,
                    trade: true,
                    rating: true,
                    available: true,
                    latitude: true,
                    longitude: true
                }
            })
        ]);

        const professionals = workers.map((worker) => {
            if (!coordinates) {
                return {
                    id: worker.id,
                    name: worker.name,
                    trade: worker.trade,
                    rating: worker.rating,
                    available: worker.available
                };
            }

            const lat1 = coordinates.latitude * Math.PI / 180;
            const lat2 = worker.latitude! * Math.PI / 180;
            const dLat = lat2 - lat1;
            const dLon =
                (worker.longitude! - coordinates.longitude) * Math.PI / 180;

            const a =
                Math.sin(dLat / 2) ** 2 +
                Math.cos(lat1) * Math.cos(lat2) *
                Math.sin(dLon / 2) ** 2;

            const distanceKm =
                6371 * 2 *
                Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

            return {
                id: worker.id,
                name: worker.name,
                trade: worker.trade,
                rating: worker.rating,
                available: worker.available,
                distanceKm: Math.round(distanceKm * 10) / 10
            };
        });

        professionals.sort((a, b) => {
            if (coordinates) {
                return (a.distanceKm ?? 0) - (b.distanceKm ?? 0);
            }

            return b.rating - a.rating;
        });

        return res.status(200).json({
            success: true,
            data: {
                banners,
                featuredServices: services.filter(
                    service => service.featured
                ),
                professionals
            }
        });

    } catch (error) {
        console.error("Get homepage error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load homepage"
        });
    }
};
