export function validateObjectIdParam(paramName) {
  return (req, res, next) => {
    if (!/^[\da-f]{24}$/iu.test(req.params[paramName] || "")) {
      return res.status(400).json({
        status: "error",
        message: "Invalid record identifier",
      });
    }
    return next();
  };
}

export function validateObjectIdBody(fieldName) {
  return (req, res, next) => {
    if (!/^[\da-f]{24}$/iu.test(req.body?.[fieldName] || "")) {
      return res.status(400).json({
        status: "error",
        message: "Invalid record identifier",
      });
    }
    return next();
  };
}
