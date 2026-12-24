"use client";

import { ExternalLink, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useState } from "react";
import { textParts } from "@/lib/links";
import { Button } from "./button";

/** Teks biasa dengan tautan yang bisa diklik. Situs luar baru dibuka setelah pembeli menyetujui alamatnya. */
export function LinkedText({ text }: { text: string }) {
  const [target, setTarget] = useState<URL | null>(null);
  const [open, setOpen] = useState(false);
  return <>
    {textParts(text).map((part, i) => typeof part === "string" ? part : (
      <a key={i} href={part.url.href} target="_blank" rel="noopener noreferrer nofollow" className="!inline text-blue-700 underline underline-offset-2 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300"
        onClick={e => { e.preventDefault(); setTarget(part.url); setOpen(true); }}>{part.label}</a>
    ))}
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-5 bg-[#11111485]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-6 max-h-[90dvh] w-[calc(100vw-28px)] max-w-[430px] -translate-1/2 overflow-auto overscroll-contain bg-paper p-5 sm:p-[26px]">
          <Dialog.Close className="absolute top-3.5 right-3.5 size-[34px] border border-stroke bg-paper hover:bg-subtle" aria-label="Tutup"><X /></Dialog.Close>
          <Dialog.Title className="mb-3 pr-10 text-[20px]">Buka situs luar?</Dialog.Title>
          <Dialog.Description className="text-muted">Kamu akan membuka <span className="font-medium wrap-anywhere text-ink">{target?.host}</span>. Situs ini bukan milik PAWA.</Dialog.Description>
          <p className="mt-3 max-h-32 overflow-auto border border-line bg-subtle p-2.5 font-mono text-xs wrap-anywhere">{target?.href}</p>
          {target?.protocol === "http:" && <p className="mt-3 border-l-2 border-accent bg-subtle p-2.5 text-[13px]">Koneksi ke situs ini tidak terenkripsi. Jangan masukkan kata sandi atau data pribadi.</p>}
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button variant="outline" size="full" onClick={() => setOpen(false)}>Batal</Button>
            <Button size="full" onClick={() => { if (target) window.open(target.href, "_blank", "noopener,noreferrer"); setOpen(false); }}>Buka situs <ExternalLink /></Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>;
}
