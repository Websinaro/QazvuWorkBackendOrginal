import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../config/prisma";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";

import {
    createBooking,
    getMyBookings,
    getBookingById,
    cancelBooking
} from "../controllers/booking.controller";

import {
    getAvailableBookings,
    acceptBooking,
    getAssignedBookings,
    startBooking,
    completeBooking
} from "../controllers/professional-booking.controller";

const router = Router();

router.use(authenticate);

// Bookings made in the mobile app are finished with the customer's code there.
const notAppJob = async (req: Request, res: Response, next: NextFunction) => {
    const job = await prisma.appJob.findUnique({ where: { bookingId: String(req.params.id) } });
    if (job) return res.status(409).json({ success: false, message: "Use the mobile app for this booking" });
    next();
};

// Professional routes
router.get(
    "/available",
    authorize("Professional"),
    getAvailableBookings
);

router.get(
    "/assigned",
    authorize("Professional"),
    getAssignedBookings
);

router.patch(
    "/:id/accept",
    authorize("Professional"),
    acceptBooking
);

router.patch(
    "/:id/start",
    authorize("Professional"),
    notAppJob,
    startBooking
);

router.patch(
    "/:id/complete",
    authorize("Professional"),
    notAppJob,
    completeBooking
);

// Customer routes
router.post("/", authorize("Customer"), createBooking);

router.get("/my", authorize("Customer"), getMyBookings);

router.patch(
    "/:id/cancel",
    authorize("Customer"),
    cancelBooking
);

router.get(
    "/:id",
    authorize("Customer"),
    getBookingById
);

export default router;
