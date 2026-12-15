import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import api from "../services/api";

const schema = z.object({
  fullName: z.string().min(2, "Full name is required"),
  email: z.string().email("Valid email is required"),
  phone: z.string().min(7, "Valid phone number is required"),
  company: z.string().optional(),
  nationalId: z.string().min(4, "National ID / SSN is required"),
  dateOfBirth: z.string().min(4, "Date of birth is required"),
  address: z.string().min(5, "Address is required"),
  bankAccount: z.string().optional(),
  notes: z.string().optional(),
});

export function AddCustomerPage() {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema) });

  async function onSubmit(values) {
    setServerError("");
    try {
      const payload = {
        fullName: values.fullName,
        email: values.email,
        phone: values.phone,
        company: values.company || "",
        sensitive: {
          nationalId: values.nationalId,
          dateOfBirth: values.dateOfBirth,
          address: values.address,
          bankAccount: values.bankAccount || "",
          notes: values.notes || "",
        },
      };
      const res = await api.post("/customers", payload);
      navigate(`/customers/${res.data.data.customer._id}`);
    } catch (err) {
      setServerError(
        err.response?.data?.message || "Failed to create customer"
      );
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Add Customer</h1>
        <p className="text-sm text-slate-500">
          Sensitive fields are encrypted with AES-256-GCM before storage.
        </p>
      </div>

      {serverError && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <Card title="Customer Metadata (Searchable)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Full Name"
              error={errors.fullName?.message}
              {...register("fullName")}
            />
            <Input
              label="Email"
              type="email"
              error={errors.email?.message}
              {...register("email")}
            />
            <Input
              label="Phone (WhatsApp)"
              placeholder="+15551234567"
              error={errors.phone?.message}
              {...register("phone")}
            />
            <Input
              label="Company"
              error={errors.company?.message}
              {...register("company")}
            />
          </div>
        </Card>

        <Card
          title="Sensitive Information (Encrypted at Rest)"
          subtitle="Encrypted in backend memory using a unique 256-bit DEK"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="National ID / SSN"
              error={errors.nationalId?.message}
              {...register("nationalId")}
            />
            <Input
              label="Date of Birth"
              type="date"
              error={errors.dateOfBirth?.message}
              {...register("dateOfBirth")}
            />
            <div className="sm:col-span-2">
              <Input
                label="Residential Address"
                error={errors.address?.message}
                {...register("address")}
              />
            </div>
            <Input
              label="Bank Account / IBAN (Optional)"
              error={errors.bankAccount?.message}
              {...register("bankAccount")}
            />
            <Input
              label="Internal Notes (Optional)"
              error={errors.notes?.message}
              {...register("notes")}
            />
          </div>
        </Card>

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={() => navigate("/customers")}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Encrypting & Saving..." : "Save Customer"}
          </Button>
        </div>
      </form>
    </div>
  );
}
