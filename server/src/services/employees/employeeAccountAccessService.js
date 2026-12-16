import { Employee } from "../../models/Employee.js";

export async function isEmployeeAccountActive(user) {
  if (user?.role !== "employee") return true;
  if (!user.employeeId) return false;

  const employee = await Employee.exists({
    _id: user.employeeId,
    employmentStatus: "active",
  });
  return Boolean(employee);
}
