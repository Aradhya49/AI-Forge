"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { ApiError } from "@/lib/api-client";
import { validateEmail } from "@/lib/validation";
import { TextField } from "./text-field";

export function ForgotPasswordForm() {
  const { requestPasswordReset } = useAuth();
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    const validation = validateEmail(email);
    setError(validation);
    setFormError(null);
    if (validation) return;

    setPending(true);
    try {
      await requestPasswordReset(email);
      setSentTo(email);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "The request failed. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (sentTo) {
    return (
      <Alert variant="success" title="Check your email">
        If an account exists for {sentTo}, we have sent instructions to reset the password.
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formError ? <Alert title="Could not send reset instructions">{formError}</Alert> : null}
      <TextField label="Email" name="email" type="email" autoComplete="email" placeholder="name@company.com" error={error} autoFocus />
      <Button type="submit" className="w-full" size="lg" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? "Sending…" : "Send reset instructions"}
      </Button>
    </form>
  );
}
