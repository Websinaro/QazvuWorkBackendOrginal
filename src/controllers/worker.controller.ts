
import { Request, Response } from "express";
import { prisma } from "../config/prisma";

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

export const getNearbyWorkers = async (
    req: Request,
    res: Response
) => {
    try {
        const {
            latitude,
            longitude,
            trade,
            minRating,
            sortBy = "distance",
            page = 1,
            limit = 20
        } = req.body;

        // Validate coordinate pair
        if (
            (latitude === undefined) !==
            (longitude === undefined)
        ) {
            return res.status(400).json({
                success: false,
                message: "Both latitude and longitude are required together"
            });
        }

        const hasLocation =
            latitude !== undefined &&
            longitude !== undefined;

        if (hasLocation) {
            if (
                typeof latitude !== "number" ||
                typeof longitude !== "number" ||
                !Number.isFinite(latitude) ||
                !Number.isFinite(longitude) ||
                latitude < -90 ||
                latitude > 90 ||
                longitude < -180 ||
                longitude > 180
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid coordinates"
                });
            }
        }

        // Validate trade
        if (
            trade !== undefined &&
            (typeof trade !== "string" || !trade.trim())
        ) {
            return res.status(400).json({
                success: false,
                message: "Trade must be a valid string"
            });
        }

        // Validate minimum rating
        if (
            minRating !== undefined &&
            (
                typeof minRating !== "number" ||
                !Number.isFinite(minRating) ||
                minRating < 0 ||
                minRating > 5
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Minimum rating must be between 0 and 5"
            });
        }

        // Validate sorting
        if (!["distance", "rating"].includes(sortBy)) {
            return res.status(400).json({
                success: false,
                message: "sortBy must be distance or rating"
            });
        }

        // Validate pagination
        const pageNumber = Number(page);
        const pageSize = Number(limit);

        if (
            !Number.isInteger(pageNumber) ||
            pageNumber < 1 ||
            !Number.isInteger(pageSize) ||
            pageSize < 1 ||
            pageSize > 50
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination values"
            });
        }

        if (sortBy === "distance" && !hasLocation) {
            return res.status(400).json({
                success: false,
                message: "Location is required to sort by distance"
            });
        }

        // Fetch professionals
        const workers = await prisma.user.findMany({
            where: {
                role: "Professional",
                isSuspended: false,
                available: true,
                trade: trade
                    ? {
                        contains: trade.trim(),
                        mode: "insensitive"
                    }
                    : { not: null },
                rating: minRating !== undefined
                    ? { gte: minRating }
                    : undefined,
                latitude: hasLocation ? { not: null } : undefined,
                longitude: hasLocation ? { not: null } : undefined
            },
            select: {
                id: true,
                name: true,
                trade: true,
                rating: true,
                available: true,
                latitude: true,
                longitude: true,
                serviceRadiusKm: true,
                jobsDone: true
            }
        });

        // Calculate distance and filter by service radius
        let results = workers.map((worker) => {
            const distanceKm = hasLocation
                ? calculateDistance(
                    latitude,
                    longitude,
                    worker.latitude!,
                    worker.longitude!
                )
                : null;

            return {
                id: worker.id,
                name: worker.name,
                trade: worker.trade,
                rating: worker.rating,
                available: worker.available,
                jobsDone: worker.jobsDone,
                distanceKm:
                    distanceKm === null
                        ? null
                        : Math.round(distanceKm * 10) / 10
            };
        });

        if (hasLocation) {
            results = results.filter((worker) => {
                const original = workers.find(
                    (item) => item.id === worker.id
                );

                return (
                    original?.serviceRadiusKm !== null &&
                    original?.serviceRadiusKm !== undefined &&
                    worker.distanceKm! <= original.serviceRadiusKm
                );
            });
        }

        // Sorting
        results.sort((a, b) => {
            if (sortBy === "rating") {
                return b.rating - a.rating;
            }

            return (a.distanceKm ?? 0) -
                (b.distanceKm ?? 0);
        });

        // Pagination
        const total = results.length;
        const totalPages = Math.ceil(total / pageSize);
        const startIndex = (pageNumber - 1) * pageSize;

        const items = results.slice(
            startIndex,
            startIndex + pageSize
        );

        return res.status(200).json({
            success: true,
            pagination: {
                total,
                page: pageNumber,
                limit: pageSize,
                totalPages
            },
            items
        });

    } catch (error) {
        console.error("Get nearby workers error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch nearby professionals"
        });
    }
};
