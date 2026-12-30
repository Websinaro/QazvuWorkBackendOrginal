import { Router } from "express";

import {
    submitApplication,
    getMyApplication
} from "../controllers/professional-application.controller";

import {
    getAllApplications,
    approveApplication,
    rejectApplication
} from "../controllers/admin-professional-application.controller";

import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";

const router = Router();

// Customer routes
router.post(
    "/",
    authenticate,
    authorize("Customer"),
    submitApplication
);

router.get(
    "/my",
    authenticate,
    authorize("Customer", "Professional"),
    getMyApplication
);

// Admin routes
router.get(
    "/admin",
    authenticate,
    authorize("Admin"),
    getAllApplications
);

router.patch(
    "/admin/:id/approve",
    authenticate,
    authorize("Admin"),
    approveApplication
);

router.patch(
    "/admin/:id/reject",
    authenticate,
    authorize("Admin"),
    rejectApplication
);

export default router;
