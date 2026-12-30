import { Request, Response } from "express";
import { prisma } from "../config/prisma";

export const getBanners = async (req: Request, res: Response) => {
    try {
        const banners = await prisma.banner.findMany({
            where: {
                isActive: true
            },
            orderBy: {
                sortOrder: "asc"
            }
        });

        return res.status(200).json({
            success: true,
            items: banners
        });
    } catch (error) {
        console.error("Get banners error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch banners"
        });
    }
};
