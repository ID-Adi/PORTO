import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { SupplierSnapshot } from "@porto/api";
import { RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { box, compact, heading, input, muted, PageButtons, request, State, table, useAdmin, useSave, when } from "./common";

export function SupplierPanel() {
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState("");
  const info = useAdmin<SupplierSnapshot>("prodseller?offset=" + offset + "&q=" + encodeURIComponent(q));
  const balance = useMutation({
    mutationFn: () => request<{ balance: string; checkedAt: string }>("prodseller/balance", {}),
    retry: false, gcTime: 0,
  });
  const save = useSave(() => {
    setOffset(0);
    setQ("");
  });
  const data = info.data;
  const ready = data?.configured && data.active;
  const busy = save.isPending || balance.isPending;
  const syncing = save.isPending && save.variables.path === "prodseller/sync";

  return <section className={box}>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className={heading}>ProdSeller · Akses baca</h2>
        <p className={muted}>Akses ini hanya untuk cek saldo dan katalog. Pembelian ProdSeller dinonaktifkan.</p>
      </div>
      {data && <Button variant="outline" disabled={busy || (!data.active && !data.configured)}
        onClick={() => {
          balance.reset();
          save.mutate({ path:"prodseller/configure", body:{ active: !data.active } });
        }}>
        {data.active ? "Nonaktifkan" : "Aktifkan akses baca"}
      </Button>}
    </header>
    {info.error || !data ? <State error={info.error}/> : <>
      {!ready && <p className="mt-4 rounded-lg bg-(--muted) p-3 text-sm">
        {data.configured ? "Kunci tersedia di backend. Aktifkan akses untuk memeriksa koneksi."
          : "Atur PRODSELLER_API_KEY di backend lalu mulai ulang backend untuk mengaktifkan akses."}
      </p>}
      <div className="my-4 grid gap-3 sm:grid-cols-2">
        <div className={box} aria-live="polite">
          <h3 className="font-medium">Saldo aktual</h3>
          <div className="my-2 text-xl font-semibold wrap-anywhere">
            {ready && balance.data ? compact(balance.data.balance) + " USDT" : "—"}
          </div>
          <p className={muted}>{ready && balance.data ? "Diperiksa " + when(balance.data.checkedAt,true) + " WITA" : "Belum diperiksa"}</p>
          <Button className="mt-3" variant="outline" disabled={busy || !ready} onClick={() => balance.mutate()}>
            <Wallet/>{balance.isPending ? "Memeriksa…" : "Cek saldo"}
          </Button>
          {balance.error && <p role="alert" className="mt-2 text-sm">{balance.error.message}</p>}
        </div>
        <div className={box}>
          <h3 className="font-medium">Katalog supplier</h3>
          <p className="my-2 text-sm">Produk baru perlu dipilih sebelum tampil di toko.</p>
          <p className={muted}>{data.sync ? "Sinkronisasi " + when(data.sync,true) + " WITA" : "Belum disinkronkan"}</p>
          <Button className="mt-3" disabled={busy || !ready}
            onClick={() => save.mutate({ path:"prodseller/sync", body:{} })}>
            <RefreshCw className={syncing ? "animate-spin" : ""}/>{syncing ? "Menyinkronkan…" : "Sinkronkan katalog"}
          </Button>
        </div>
      </div>
      {data.sync && <>
        <form className="mb-3 flex flex-wrap items-center gap-2" onSubmit={e => {
          e.preventDefault();
          setQ(String(new FormData(e.currentTarget).get("q") ?? "").trim());
          setOffset(0);
        }}>
          <input type="search" name="q" key={q} defaultValue={q} maxLength={120} className={input+" flex-1"}
            placeholder="Nama atau ID produk" aria-label="Cari produk ProdSeller"/>
          <Button variant="outline">Cari</Button>
          <span className={muted}>{data.total} produk</span>
        </form>
        {data.rows.length ? <div className="overflow-x-auto"><table className={table}>
          <thead><tr><th>Produk</th><th>Modal USDT</th><th>Stok</th><th>Aktivasi email</th></tr></thead>
          <tbody>{data.rows.map(p => <tr key={p.id}>
            <td className="min-w-40 max-w-80 whitespace-normal wrap-anywhere">{p.name}<div className={muted}>{p.id}</div></td>
            <td>{compact(p.price)}</td><td>{p.inStock ? p.stock ?? "Tersedia" : "Habis"}</td>
            <td>{p.activation ? "Ya" : "Tidak"}</td>
          </tr>)}</tbody>
        </table></div> : <p className={muted}>Tidak ada produk yang cocok.</p>}
        {(offset > 0 || data.total > 15) && <PageButtons offset={offset} more={offset+15 < data.total} go={setOffset}/>}
      </>}
    </>}
  </section>;
}
