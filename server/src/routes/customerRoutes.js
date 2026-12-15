import { Router } from "express";
import {
  archiveCustomer,
  createCustomer,
  getCustomerById,
  listCustomers,
  updateCustomer,
} from "../controllers/customerController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);

router.post("/", authorize("admin", "operator"), createCustomer);
router.get("/", authorize("admin", "operator", "auditor"), listCustomers);
router.get("/:id", authorize("admin", "operator", "auditor"), getCustomerById);
router.put("/:id", authorize("admin", "operator"), updateCustomer);
router.delete("/:id", authorize("admin"), archiveCustomer);

export default router;
