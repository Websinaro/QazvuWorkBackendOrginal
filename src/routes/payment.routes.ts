import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";

import {
    createPaymentOrder,
    verifyPayment,
    handleCashfreeWebhook
} from "../controllers/payment.controller";

const router = Router();

// Public endpoint protected by Cashfree webhook signature.
router.post("/webhook", handleCashfreeWebhook);

router.use(authenticate);

router.post(
    "/create-order",
    authorize("Customer"),
    createPaymentOrder
);

router.post(
    "/verify",
    authorize("Customer"),
    verifyPayment
);

export default router;
