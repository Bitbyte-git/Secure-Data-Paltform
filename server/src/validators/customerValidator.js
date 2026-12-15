import { z } from "zod";

export const createCustomerSchema = z.object({
  fullName: z.string().min(2, "Full name is required").max(160),
  email: z.string().email("Valid email is required"),
  phone: z.string().min(7, "Valid phone number is required").max(30),
  company: z.string().max(120).optional().default(""),
  sensitive: z.object({
    nationalId: z.string().min(4, "National ID / SSN is required").max(64),
    dateOfBirth: z.string().min(4, "Date of birth is required").max(32),
    address: z.string().min(5, "Address is required").max(300),
    bankAccount: z.string().max(64).optional().default(""),
    notes: z.string().max(1000).optional().default(""),
  }),
});

export const updateCustomerSchema = z.object({
  fullName: z.string().min(2).max(160).optional(),
  email: z.string().email().optional(),
  phone: z.string().min(7).max(30).optional(),
  company: z.string().max(120).optional(),
  sensitive: z
    .object({
      nationalId: z.string().min(4).max(64),
      dateOfBirth: z.string().min(4).max(32),
      address: z.string().min(5).max(300),
      bankAccount: z.string().max(64).optional().default(""),
      notes: z.string().max(1000).optional().default(""),
    })
    .optional(),
});
