import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";

import {
    getNotifications,
    markAsRead,
    getUnreadCount
} from "../controllers/notification.controller";
import {
    registerDeviceToken,
    removeDeviceToken
} from "../controllers/device-token.controller";

const router = Router();

router.use(authenticate);
router.post("/device-token", registerDeviceToken);
router.delete("/device-token", removeDeviceToken);

router.get("/", getNotifications);
router.get("/unread-count", getUnreadCount);

router.patch("/:id/read", markAsRead);

export default router;
