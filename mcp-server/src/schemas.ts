import { z } from "zod";

// Allowed values mirror question-paper-frontend/src/constants/questionPaper.js
// and question-paper-backend/models/QuestionPaper.js.
export const MODULES = ["Base", "Bachelor", "Master"] as const;
export const BRANCHES = ["AE", "CE", "CSE", "ECE", "EE", "ME"] as const;
export const SEMESTERS = ["Mid", "End"] as const;
export const CYCLES = ["Jan-Jun", "Jul-Dec"] as const;
export const ACADEMIC_YEARS = ["1st Year", "2nd Year", "3rd Year", "4th Year"] as const;

// Backend: /^[A-Z]{2}\d{5}$/ after upper-casing.
export const COURSE_CODE_RE = /^[A-Z]{2}\d{5}$/;

const courseCode = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => COURSE_CODE_RE.test(s), "Expected 2 letters followed by 5 digits (e.g. AB12345)");

const year = z.string().trim().regex(/^\d{4}$/, "Expected a 4-digit calendar year, e.g. 2024");

export const searchShape = {
  module: z.enum(MODULES).optional().describe("Programme level"),
  branch: z.enum(BRANCHES).optional().describe("Branch code"),
  academicYear: z.enum(ACADEMIC_YEARS).optional().describe("Study year"),
  year: year.optional().describe("Calendar year of the paper"),
  semester: z.enum(SEMESTERS).optional().describe("Mid or End semester exam"),
  cycle: z.enum(CYCLES).optional().describe("Exam cycle"),
  courseCode: courseCode.optional().describe("Course code, e.g. CS10001"),
  page: z.number().int().min(1).optional().describe("Page number (default 1)"),
  pageSize: z.number().int().min(1).max(50).optional().describe("Results per page (default 10, max 50)"),
};
export const searchSchema = z.object(searchShape);
export type SearchInput = z.infer<typeof searchSchema>;

export const uploadShape = {
  file_path: z.string().trim().min(1).describe("Path to the PDF file on the MCP server's machine"),
  module: z.enum(MODULES).describe("Programme level"),
  branch: z.enum(BRANCHES).describe("Branch code"),
  academicYear: z.enum(ACADEMIC_YEARS).describe("Study year"),
  year: year.describe("Calendar year of the paper"),
  semester: z.enum(SEMESTERS).describe("Mid or End semester exam"),
  cycle: z.enum(CYCLES).describe("Exam cycle"),
  courseCode: courseCode.describe("Course code, e.g. CS10001"),
};
export const uploadSchema = z.object(uploadShape);
export type UploadInput = z.infer<typeof uploadSchema>;
