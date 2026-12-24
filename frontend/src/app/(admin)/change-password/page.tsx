"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { accountRequest } from "@/features/account/account-api";
import {
  CodeField,
  FormError,
  newPasswordError,
  PASSWORD_MIN,
  PasswordField,
  useCooldown,
} from "@/features/account/account-fields";

const CODE_LENGTH = 8;

/** Reset password tanpa login. Email, kode, dan password tidak pernah masuk URL. */
export default function ResetPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [cooldown, startCooldown] = useCooldown();

  async function sendCode() {
    setPending(true);
    const result = await accountRequest("reset-code", { email });
    setPending(false);
    setError(result.error);
    if (result.error) return;
    setCode("");
    setStep("code");
    startCooldown();
  }

  async function savePassword() {
    const invalid = newPasswordError(newPassword, confirmation);
    setError(invalid);
    if (invalid) return;
    setPending(true);
    const result = await accountRequest("reset-password", {
      email,
      code,
      newPassword,
    });
    setPending(false);
    setError(result.error);
    if (!result.error) router.push("/login?reset=success");
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void (step === "email" ? sendCode() : savePassword());
  }

  return (
    <main className="max-w-screen overflow-x-hidden px-2">
      <div className="page-frame">
        <section className="min-h-[calc(100vh-5rem)] border-x border-line">
          <div className="grid min-h-[calc(100vh-5rem)] place-items-center px-4 py-12">
            <div className="w-full max-w-sm border border-line bg-background">
              <div className="border-b border-line p-6">
                <h1 className="text-xl font-semibold">Reset password</h1>
                <p
                  className="mt-2 text-sm break-words text-muted-foreground"
                  aria-live="polite"
                >
                  {step === "email"
                    ? "Masukkan email akunmu untuk menerima kode."
                    : `Jika ${email} terdaftar, kode dikirim ke sana dan berlaku 10 menit. Periksa juga folder spam.`}
                </p>
              </div>

              <form onSubmit={onSubmit} className="space-y-4 p-6">
                {step === "email" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value.trim())}
                    />
                  </div>
                ) : (
                  <>
                    <CodeField
                      id="reset-code"
                      length={CODE_LENGTH}
                      value={code}
                      onChange={setCode}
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
                  </>
                )}
                <FormError message={error} />
                <Button
                  type="submit"
                  disabled={
                    pending || (step === "code" && code.length !== CODE_LENGTH)
                  }
                  className="w-full rounded-none"
                >
                  {step === "email" ? "Kirim kode" : "Simpan password baru"}
                </Button>
                {step === "code" && (
                  <div className="flex flex-wrap justify-between gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setStep("email");
                        setError(null);
                      }}
                    >
                      Ganti email
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={pending || cooldown > 0}
                      onClick={sendCode}
                    >
                      {cooldown > 0
                        ? `Kirim ulang dalam ${cooldown} dtk`
                        : "Kirim ulang kode"}
                    </Button>
                  </div>
                )}
              </form>

              <div className="border-t border-line p-4">
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  <ArrowLeft className="size-3.5" aria-hidden />
                  Kembali ke login
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
