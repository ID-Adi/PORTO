import { CircleUserRound, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useShopSession } from "@/hooks/use-shop-session";
import { AccountForm } from "./account-form";

export function AccountButton() {
  const session = useShopSession();
  return <SessionButton session={session} />;
}

export function SessionButton({ session }: { session: ReturnType<typeof useShopSession> }) {
  const { user, update } = session;
  const label = user ? "Akun" : "Masuk";
  return (
    <Dialog.Root>
      <Dialog.Trigger
        aria-label={label}
        className="size-9 shrink-0 border border-stroke bg-paper hover:bg-subtle md:size-[38px] xl:w-auto xl:px-3"
      >
        <CircleUserRound /><span className="hidden xl:inline">{label}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-5 bg-[#11111485]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-6 max-h-[90dvh] w-[calc(100vw-28px)] max-w-[430px] -translate-1/2 overflow-auto overscroll-contain bg-paper">
          <div className="hatch flex h-12 items-center justify-between border-b border-line px-5 sm:px-7">
            <span className="bg-paper pr-2 font-mono text-xs font-medium tracking-wider">PAWA / SHOP</span>
            <Dialog.Close className="size-8 border border-stroke bg-paper hover:bg-subtle" aria-label="Tutup"><X /></Dialog.Close>
          </div>
          {user === undefined ? (
            <Dialog.Title className="p-6 text-lg">Memeriksa sesi…</Dialog.Title>
          ) : (
            <AccountForm user={user} update={update} />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
