import { Request, Response } from "express";
import { services } from "../data/services";

export const getServices = async (req: Request, res: Response) => {
    try {
        return res.status(200).json({
            success: true,
            items: services
        });
    } catch (error) {
        console.error("Get services error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch services"
        });
    }
};
