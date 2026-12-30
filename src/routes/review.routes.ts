import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";

import {
    createReview,
    getProfessionalReviews,
    getMyReviews
} from "../controllers/review.controller";

const router = Router();

// Public: view professional reviews
router.get("/professional/:professionalId", getProfessionalReviews);

// Protected routes
router.use(authenticate);

router.post("/", authorize("Customer"), createReview);
router.get("/my", authorize("Customer"), getMyReviews);

export default router;
