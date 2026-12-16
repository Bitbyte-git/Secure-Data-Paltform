import ExcelJS from "exceljs";
import { Employee } from "../../models/Employee.js";
import { computeLookupHash } from "../../utils/lookupHash.js";

export const EXPECTED_HEADERS = [
  "Employee_ID",
  "Full_Name",
  "Work_Email",
  "Phone_Number",
  "Department",
  "Designation",
  "Date_of_Joining",
  "Employment_Type",
  "Employment_Status",
  "Date_of_Birth",
  "Gender",
  "Address",
  "City",
  "State",
  "Postal_Code",
  "Emergency_Contact_Name",
  "Emergency_Contact_Phone",
  "Salary_INR",
  "Bank_Account_Number",
  "IFSC_Code",
  "PAN_Number",
];

export const REQUIRED_HEADERS = [
  "Employee_ID",
  "Full_Name",
  "Work_Email",
  "Department",
  "Designation",
  "Date_of_Joining",
];

export const MAX_IMPORT_ROWS = 500;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmployeeRecord(record) {
  const errors = [];
  for (const requiredField of REQUIRED_HEADERS) {
    if (!record[requiredField]) {
      errors.push(`${requiredField} is required`);
    }
  }

  if (record.Work_Email && !EMAIL_REGEX.test(record.Work_Email)) {
    errors.push("Work_Email format is invalid");
  }
  if (record.Date_of_Joining && !isValidDateString(record.Date_of_Joining)) {
    errors.push("Date_of_Joining is invalid");
  }
  if (record.Date_of_Birth && !isValidDateString(record.Date_of_Birth)) {
    errors.push("Date_of_Birth is invalid");
  }
  if (record.Salary_INR && Number.isNaN(Number(record.Salary_INR))) {
    errors.push("Salary_INR must be numeric");
  }

  return errors;
}

function isXlsxMagicBytes(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}

function extractCellValue(cell) {
  if (!cell || cell.value === null || cell.value === undefined) {
    return "";
  }
  if (
    cell.type === ExcelJS.ValueType.Formula ||
    (typeof cell.value === "object" && "formula" in cell.value)
  ) {
    throw new Error("Formula cells are not permitted");
  }
  if (cell.value instanceof Date) {
    return cell.value.toISOString().slice(0, 10);
  }
  if (typeof cell.value === "object" && cell.value.text) {
    return String(cell.value.text).trim();
  }
  return String(cell.value).trim();
}

function isValidDateString(val) {
  if (!val) return false;
  const d = new Date(val);
  return !Number.isNaN(d.getTime());
}

export async function parseAndValidateEmployeeExcel(buffer) {
  if (!isXlsxMagicBytes(buffer)) {
    throw new Error("Invalid .xlsx file structure");
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const worksheet = workbook.getWorksheet("Employees");
  if (!worksheet) {
    throw new Error("Missing required worksheet: Employees");
  }

  const headerRow = worksheet.getRow(1);
  const headers = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber - 1] = extractCellValue(cell);
  });

  if (headers.length === 0) {
    throw new Error("Excel file is empty");
  }

  const missingHeaders = REQUIRED_HEADERS.filter((h) => !headers.includes(h));
  if (missingHeaders.length > 0) {
    throw new Error(
      `Missing required columns: ${missingHeaders.join(", ")}`
    );
  }

  const dataRowCount = Math.max(0, worksheet.rowCount - 1);
  if (dataRowCount === 0) {
    throw new Error("Excel file contains no employee rows");
  }
  if (dataRowCount > MAX_IMPORT_ROWS) {
    throw new Error(
      `Row count (${dataRowCount}) exceeds maximum allowed (${MAX_IMPORT_ROWS})`
    );
  }

  const seenIds = new Set();
  const seenEmails = new Set();
  const parsedRows = [];
  const errors = [];
  let duplicateRows = 0;

  for (let r = 2; r <= worksheet.rowCount; r++) {
    const row = worksheet.getRow(r);
    const record = {};
    let hasAnyValue = false;
    let rowFormulaError = null;

    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      try {
        const val = extractCellValue(row.getCell(c + 1));
        if (val !== "") hasAnyValue = true;
        record[header] = val;
      } catch (err) {
        rowFormulaError = `${header}: ${err.message}`;
        break;
      }
    }

    if (!hasAnyValue && !rowFormulaError) continue;

    if (rowFormulaError) {
      errors.push({ row: r, employeeId: "", error: rowFormulaError });
      continue;
    }

    const rowErrors = validateEmployeeRecord(record);

    const empIdKey = (record.Employee_ID || "").toLowerCase();
    const emailKey = (record.Work_Email || "").toLowerCase();

    let isDuplicate = false;
    if (empIdKey && seenIds.has(empIdKey)) {
      rowErrors.push("Duplicate Employee_ID in file");
      isDuplicate = true;
    }
    if (emailKey && seenEmails.has(emailKey)) {
      rowErrors.push("Duplicate Work_Email in file");
      isDuplicate = true;
    }

    if (empIdKey) seenIds.add(empIdKey);
    if (emailKey) seenEmails.add(emailKey);

    if (rowErrors.length === 0) {
      const empIdHash = computeLookupHash(record.Employee_ID);
      const emailHash = computeLookupHash(record.Work_Email);
      const existing = await Employee.findOne({
        $or: [{ employeeIdHash: empIdHash }, { workEmailHash: emailHash }],
      })
        .select("_id")
        .lean();

      if (existing) {
        rowErrors.push("Employee_ID or Work_Email already exists in database");
        isDuplicate = true;
      }
    }

    if (isDuplicate) duplicateRows += 1;

    if (rowErrors.length > 0) {
      errors.push({
        row: r,
        employeeId: record.Employee_ID || "",
        error: rowErrors.join("; "),
      });
    } else {
      parsedRows.push({
        row: r,
        data: record,
      });
    }
  }

  return {
    totalRows: parsedRows.length + errors.length,
    validRows: parsedRows.length,
    invalidRows: errors.length,
    duplicateRows,
    readyToImport: parsedRows.length > 0 && errors.length === 0,
    errors,
    validRecords: parsedRows,
    preview: parsedRows.map((p) => ({
      row: p.row,
      Employee_ID: p.data.Employee_ID,
      Full_Name: p.data.Full_Name,
      Work_Email: p.data.Work_Email,
      Department: p.data.Department,
      Designation: p.data.Designation,
      status: "valid",
    })),
  };
}
