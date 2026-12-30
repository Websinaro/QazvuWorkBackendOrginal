import { Router } from "express";
import { getNearbyWorkers } from "../controllers/worker.controller";

const router = Router();

router.post("/nearby", getNearbyWorkers);

export default router;
