import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";
import { getAdminAuditLogs } from "../controllers/admin-audit.controller";

const router = Router();

router.use(authenticate);
router.use(authorize("Admin"));

router.get("/", getAdminAuditLogs);

export default router;
