import { Request, Response } from "express";
import {
    getUserNotifications,
    markNotificationAsRead,
    getUnreadNotificationCount
} from "../services/notification.service";

export const getNotifications = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = req.user?.userId;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized"
            });
        }

        const notifications = await getUserNotifications(userId);

        return res.status(200).json({
            success: true,
            notifications
        });

    } catch (error) {
        console.error("Get notifications error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch notifications"
        });
    }
};

export const markAsRead = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = req.user?.userId;
        const id = req.params.id;

        if (typeof id !== "string") {
          return res.status(400).json({
            success: false,
            message: "Invalid notification ID"
           });
         }

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized"
            });
        }

        const result = await markNotificationAsRead(id, userId);

        if (result.count === 0) {
            return res.status(404).json({
                success: false,
                message: "Notification not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Notification marked as read"
        });

    } catch (error) {
        console.error("Mark notification read error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update notification"
        });
    }
};

export const getUnreadCount = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = req.user?.userId;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized"
            });
        }

        const unreadCount = await getUnreadNotificationCount(userId);

        return res.status(200).json({
            success: true,
            unreadCount
        });

    } catch (error) {
        console.error("Unread notification count error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get unread notification count"
        });
    }
};
