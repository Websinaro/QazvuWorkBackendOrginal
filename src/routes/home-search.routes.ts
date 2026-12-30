import { Router } from "express";
import { searchHome } from "../controllers/home-search.controller";

const router = Router();

router.get("/", searchHome);

export default router;
