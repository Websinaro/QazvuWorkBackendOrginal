import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import {
  getAddresses,
  createAddress,
  updateAddress,
  deleteAddress
} from "../controllers/address.controller";

const router = Router();

router.use(authenticate);

router.get("/", getAddresses);
router.post("/", createAddress);
router.put("/:id", updateAddress);
router.delete("/:id", deleteAddress);

export default router;
