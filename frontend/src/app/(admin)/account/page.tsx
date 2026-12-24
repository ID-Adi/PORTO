"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { ChangePasswordForm } from "@/features/account/change-password-form";
import { VerifyEmailForm } from "@/features/account/verify-email-form";
import { SiteShell } from "@/layout/site-shell";
import { authClient } from "@/lib/auth-client";

function AccountSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-5 border-b border-line px-4 py-6 sm:px-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] md:px-6">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="mt-1 text-sm break-words text-muted-foreground">
          {description}
        </p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export default function AccountPage() {
  const router = useRouter();
  const { data: session, isPending, refetch } = authClient.useSession();
  const user = session?.user;

  useEffect(() => {
    if (!isPending && !user) router.replace("/login?redirect=/account");
  }, [isPending, router, user]);

  return (
    <SiteShell>
      <div className="page-frame">
        <div className="min-h-[calc(100vh-5rem)] border-x border-line">
          <header className="border-b border-line px-4 py-6 sm:px-5 md:px-6">
            <h1 className="text-3xl font-semibold tracking-tight">Akun</h1>
          </header>
          {user ? (
            <>
              <AccountSection title="Email" description={user.email}>
                {user.emailVerified ? (
                  <p className="text-sm">Email terverifikasi.</p>
                ) : (
                  <VerifyEmailForm
                    email={user.email}
                    onVerified={() => void refetch()}
                  />
                )}
              </AccountSection>
              <AccountSection
                title="Password"
                description="Mengganti password mengeluarkan akunmu dari semua perangkat lain, termasuk di PAWA Shop."
              >
                <ChangePasswordForm email={user.email} />
              </AccountSection>
            </>
          ) : (
            <p className="px-4 py-6 text-sm text-muted-foreground sm:px-5 md:px-6">
              Memuat akun…
            </p>
          )}
        </div>
      </div>
    </SiteShell>
  );
}
