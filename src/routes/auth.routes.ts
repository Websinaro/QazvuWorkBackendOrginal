import { Router, Request } from "express";
import { register ,login ,getMe ,refresh ,logout } from "../controllers/auth.controller";

import {authenticate} from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";
import { rateLimit, clientIp } from "../middlewares/rate-limit.middleware";
import { jsonBody, multipartBody, parseMultipart } from "../middlewares/body.middleware";

const router = Router();

const FIFTEEN_MINUTES = 15 * 60;

const loginEmail = (req: Request) =>
    String(req.body?.email ?? "").trim().toLowerCase();

router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
});

router.post(
    ["/signup", "/register"],
    rateLimit({ name: "signup", limit: 20, windowSeconds: 60 * 60 }),
    jsonBody,
    multipartBody,
    parseMultipart,
    register
);

router.post(
    "/login",
    rateLimit({ name: "login-ip", limit: 100, windowSeconds: FIFTEEN_MINUTES }),
    jsonBody,
    rateLimit({
        name: "login-ip-email",
        limit: 10,
        windowSeconds: FIFTEEN_MINUTES,
        key: (req) => `${clientIp(req)}|${loginEmail(req)}`
    }),
    rateLimit({ name: "login-email", limit: 50, windowSeconds: FIFTEEN_MINUTES, key: loginEmail }),
    login
);

router.post(
    "/refresh",
    rateLimit({ name: "refresh", limit: 300, windowSeconds: FIFTEEN_MINUTES }),
    jsonBody,
    refresh
);

router.post(
    "/logout",
    rateLimit({ name: "logout", limit: 100, windowSeconds: FIFTEEN_MINUTES }),
    jsonBody,
    logout
);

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
