import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";
import { getAdminDashboard } from "../controllers/admin-dashboard.controller";

const router = Router();

router.use(authenticate);
router.use(authorize("Admin"));

router.get("/", getAdminDashboard);

export default router;
