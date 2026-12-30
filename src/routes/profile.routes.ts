
import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";

import {
    getProfile,
    updateProfile
} from "../controllers/profile.controller";

const router = Router();

router.use(authenticate);

router.get("/", getProfile);
router.patch("/", updateProfile);

export default router;
