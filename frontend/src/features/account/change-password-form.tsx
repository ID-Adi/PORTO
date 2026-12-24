"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { accountRequest } from "./account-api";
import {
  FormError,
  newPasswordError,
  PASSWORD_MIN,
  PasswordField,
} from "./account-fields";

export function ChangePasswordForm({ email }: { email: string }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid = newPasswordError(newPassword, confirmation);
    setError(invalid);
    if (invalid) return;
    setPending(true);
    const result = await accountRequest("change-password", {
      currentPassword,
      newPassword,
    });
    setPending(false);
    setError(result.error);
    if (result.error) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmation("");
    toast.success("Password diubah. Sesi di perangkat lain sudah dikeluarkan.");
  }

  return (
    <form onSubmit={onSubmit} className="max-w-sm space-y-4">
      {/* Membantu password manager mencocokkan akun. */}
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      <PasswordField
        id="current-password"
        label="Password saat ini"
        autoComplete="current-password"
        value={currentPassword}
        onChange={setCurrentPassword}
      />
      <PasswordField
        id="new-password"
        label="Password baru"
        hint={`Minimal ${PASSWORD_MIN} karakter.`}
        autoComplete="new-password"
        value={newPassword}
        onChange={setNewPassword}
      />
      <PasswordField
        id="confirm-password"
        label="Ulangi password baru"
        autoComplete="new-password"
        value={confirmation}
        onChange={setConfirmation}
      />
      <FormError message={error} />
      <Button type="submit" disabled={pending} className="rounded-none">
        {pending ? "Menyimpan…" : "Ganti password"}
      </Button>
    </form>
  );
}
