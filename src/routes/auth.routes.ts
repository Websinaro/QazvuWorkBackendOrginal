import { Router } from "express";
import { register ,login ,getMe ,refresh } from "../controllers/auth.controller";

import {authenticate} from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";
import { loginLimiter, registerLimiter } from "../middlewares/rate-limit.middleware";

const router = Router();

router.post("/register", registerLimiter, register);
router.post("/login", loginLimiter, login);
router.post("/refresh", loginLimiter, refresh);
//Protected route
router.get("/me",authenticate, getMe);

router.get(
    "/customer-only",
    authenticate,
    authorize("Customer"),
    (req, res) => {
        res.json({
            success: true,
            message: "Welcome, Customer!"
        });
    }
);

router.get(
    "/professional-only",
    authenticate,
    authorize("Professional"),
    (req, res) => {
        res.json({
            success: true,
            message: "Welcome, Professional!"
        });
    }
);

export default router;
