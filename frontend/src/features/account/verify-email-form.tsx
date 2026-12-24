"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { accountRequest } from "./account-api";
import { CodeField, FormError, useCooldown } from "./account-fields";

const CODE_LENGTH = 6;

export function VerifyEmailForm({
  email,
  onVerified,
}: {
  email: string;
  onVerified: () => void;
}) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [cooldown, startCooldown] = useCooldown();

  async function sendCode() {
    setPending(true);
    const result = await accountRequest("verify-code");
    setPending(false);
    setError(result.error);
    if (result.error) return;
    if (result.verified) return onVerified();
    setSent(true);
    setCode("");
    startCooldown();
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const result = await accountRequest("verify-email", { code });
    setPending(false);
    setError(result.error);
    if (result.error) return;
    toast.success("Email terverifikasi");
    onVerified();
  }

  return (
    <form onSubmit={onSubmit} className="max-w-sm space-y-4">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {sent
          ? `Kode dikirim ke ${email} dan berlaku 10 menit.`
          : "Email ini belum terverifikasi. Kamu tetap bisa masuk seperti biasa."}
      </p>
      {sent && (
        <CodeField
          id="verify-code"
          length={CODE_LENGTH}
          value={code}
          onChange={setCode}
        />
      )}
      <FormError message={error} />
      <div className="flex flex-wrap gap-3">
        {sent && (
          <Button
            type="submit"
            disabled={pending || code.length !== CODE_LENGTH}
            className="rounded-none"
          >
            Verifikasi email
          </Button>
        )}
        <Button
          type="button"
          variant={sent ? "outline" : "default"}
          disabled={pending || cooldown > 0}
          onClick={sendCode}
          className="rounded-none"
        >
          {cooldown > 0
            ? `Kirim ulang dalam ${cooldown} dtk`
            : sent
              ? "Kirim ulang kode"
              : "Kirim kode verifikasi"}
        </Button>
      </div>
    </form>
  );
}
