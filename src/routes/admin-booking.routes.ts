import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";

import {
    getAllBookings,
    getAdminBookingById
} from "../controllers/admin-booking.controller";

const router = Router();

router.use(authenticate);
router.use(authorize("Admin"));

router.get("/", getAllBookings);
router.get("/:id", getAdminBookingById);

export default router;
