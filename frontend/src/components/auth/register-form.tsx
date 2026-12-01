"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { ApiError } from "@/lib/api-client";
import { PASSWORD_MIN_LENGTH, validateEmail, validateName, validateNewPassword } from "@/lib/validation";
import { TextField } from "./text-field";

type Field = "name" | "email" | "password" | "confirm";

export function RegisterForm() {
  const { register } = useAuth();
  const router = useRouter();
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const confirm = String(data.get("confirm") ?? "");

    const nextErrors: Partial<Record<Field, string>> = {
      name: validateName(name),
      email: validateEmail(email),
      password: validateNewPassword(password),
      confirm: password !== confirm ? "Passwords do not match." : undefined,
    };
    setErrors(nextErrors);
    setFormError(null);
    if (Object.values(nextErrors).some(Boolean)) return;

    setPending(true);
    try {
      await register({ name, email, password });
      router.replace("/dashboard");
    } catch (error) {
      if (error instanceof ApiError) {
        const details = error.details ?? {};
        setErrors({ name: details.name?.[0], email: details.email?.[0], password: details.password?.[0] });
        setFormError(error.status === 409 ? "An account with this email already exists." : error.message);
      } else {
        setFormError("Registration failed. Try again.");
      }
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formError ? <Alert title="Could not create your account">{formError}</Alert> : null}
      <TextField label="Full name" name="name" autoComplete="name" error={errors.name} autoFocus />
      <TextField label="Email" name="email" type="email" autoComplete="email" placeholder="name@company.com" error={errors.email} />
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        error={errors.password}
        hint={`At least ${PASSWORD_MIN_LENGTH} characters, with a letter and a number.`}
      />
      <TextField label="Confirm password" name="confirm" type="password" autoComplete="new-password" error={errors.confirm} />
      <Button type="submit" className="w-full" size="lg" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}
