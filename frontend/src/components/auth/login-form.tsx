"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { ApiError } from "@/lib/api-client";
import { safeRedirectPath } from "@/lib/utils";
import { validateEmail, validateRequired } from "@/lib/validation";
import { TextField } from "./text-field";

export function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const next = safeRedirectPath(useSearchParams().get("next"));
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");

    const nextErrors = {
      email: validateEmail(email),
      password: validateRequired(password, "Enter your password."),
    };
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.email || nextErrors.password) return;

    setPending(true);
    try {
      await login({ email, password });
      router.replace(next);
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.status === 401 ? "The email or password is incorrect." : error.message);
      } else {
        setFormError("Sign in failed. Try again.");
      }
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formError ? <Alert title="Could not sign in">{formError}</Alert> : null}
      <TextField label="Email" name="email" type="email" autoComplete="email" placeholder="name@company.com" error={errors.email} autoFocus />
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        error={errors.password}
        labelAction={
          <Link href="/forgot-password" className="text-[0.8125rem] text-primary underline-offset-4 hover:underline">
            Forgot password?
          </Link>
        }
      />
      <Button type="submit" className="w-full" size="lg" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
