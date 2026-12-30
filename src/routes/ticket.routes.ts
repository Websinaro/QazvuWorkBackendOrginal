
import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";

import {
    createTicket,
    getTickets,
    getTicketById,
    addTicketMessage
} from "../controllers/ticket.controller";

const router = Router();

router.use(authenticate);

// Create a ticket
router.post("/", createTicket);

// Get all logged-in user's tickets
router.get("/", getTickets);

// Get one ticket
router.get("/:id", getTicketById);

// Add a message to a ticket
router.post("/:id/messages", addTicketMessage);

export default router;
