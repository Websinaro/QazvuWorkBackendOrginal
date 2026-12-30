import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authorize } from "../middlewares/role.middleware";

import {
    getAllUsers,
    getAllProfessionals,
    getAdminUserById,
    suspendUser,
    reactivateUser,
    changeUserRole
} from "../controllers/admin-user.controller";

const router = Router();

router.use(authenticate);
router.use(authorize("Admin"));

router.get("/professionals", getAllProfessionals);
router.get("/", getAllUsers);
router.get("/:id", getAdminUserById);

router.patch("/:id/suspend", suspendUser);
router.patch("/:id/reactivate", reactivateUser);
router.patch("/:id/role", changeUserRole);

export default router;
