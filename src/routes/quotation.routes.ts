import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";

import {
    createQuotation,
    getMyQuotations,
    acceptQuotation,
    rejectQuotation
} from "../controllers/quotation.controller";

const router = Router();

router.use(authenticate);

router.post("/", authorize("Professional"), createQuotation);

router.get("/my", authorize("Customer"), getMyQuotations);

router.patch("/:id/accept", authorize("Customer"), acceptQuotation);

router.patch("/:id/reject", authorize("Customer"), rejectQuotation);

export default router;
