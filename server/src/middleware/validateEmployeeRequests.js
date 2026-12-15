const EMPLOYEE_UPDATE_FIELD_LIMITS = {
  Department: 100,
  Designation: 150,
  Phone_Number: 32,
  Address: 1000,
};

export function validateEmployeeListQuery(req, res, next) {
  const rawPage = req.query.page ?? "1";
  const rawLimit = req.query.limit ?? "20";
  const status = req.query.status ?? "active";
  const search = req.query.search;
  const page = Number(rawPage);
  const limit = Number(rawLimit);

  if (
    typeof rawPage !== "string" ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    typeof rawLimit !== "string" ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    typeof status !== "string" ||
    !["active", "archived", "all"].includes(status) ||
    (search !== undefined &&
      (typeof search !== "string" || search.trim().length > 100))
  ) {
    return res.status(400).json({
      status: "error",
      message: "Invalid employee query parameters",
    });
  }

  req.employeeListQuery = {
    page,
    limit,
    status,
    search: typeof search === "string" ? search.trim() : "",
  };
  return next();
}

export function validateEmployeeUpdate(req, res, next) {
  const updates = req.body;
  if (
    !updates ||
    typeof updates !== "object" ||
    Array.isArray(updates) ||
    Object.keys(updates).length === 0
  ) {
    return res.status(400).json({
      status: "error",
      message: "Invalid employee update",
    });
  }

  const normalized = {};
  for (const [field, value] of Object.entries(updates)) {
    const maxLength = EMPLOYEE_UPDATE_FIELD_LIMITS[field];
    if (
      maxLength === undefined ||
      typeof value !== "string" ||
      value.trim().length > maxLength
    ) {
      return res.status(400).json({
        status: "error",
        message: "Invalid employee update",
      });
    }

    normalized[field] = value.trim();
  }

  req.employeeUpdates = normalized;
  return next();
}
