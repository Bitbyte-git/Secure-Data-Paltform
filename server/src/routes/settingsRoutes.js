import { Router } from "express";
import {
  createUser,
  convertUserToEmployee,
  getSettings,
  listUsers,
  updateSettings,
} from "../controllers/settingsController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/settings", authorize("admin"), getSettings);
router.put("/settings", authorize("admin"), updateSettings);
router.get("/users", authorize("admin"), listUsers);
router.post("/users", authorize("admin"), createUser);
router.put(
  "/users/:userId/convert-to-employee",
  authorize("admin"),
  convertUserToEmployee
);

export default router;
