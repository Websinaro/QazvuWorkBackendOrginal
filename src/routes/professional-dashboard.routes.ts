import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";

import {
    getProfessionalDashboard
} from "../controllers/professional-dashboard.controller";

const router = Router();

router.use(authenticate);
router.use(authorize("Professional"));

router.get("/", getProfessionalDashboard);

export default router;
