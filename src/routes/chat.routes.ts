import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";
import {
    getChatMessages,
    sendChatMessage,
    markChatAsRead
} from "../controllers/chat.controller";

const router = Router();

router.use(authenticate);
router.use(authorize("Customer", "Professional"));

router.get("/:bookingId/messages", getChatMessages);
router.post("/:bookingId/messages", sendChatMessage);
router.patch("/:bookingId/read", markChatAsRead);

export default router;
