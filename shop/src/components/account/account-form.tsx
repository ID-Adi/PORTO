import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Check, KeyRound, LogOut, Mail } from "lucide-react";
import { Dialog } from "radix-ui";
import { AccountError, client, type User } from "@/lib/shop-auth";
import { Button } from "../ui/button";

type Mode = "login" | "register" | "change";
type Props = { user: User | null; update: (user: User | null) => void };
const field = "mt-1.5 h-11 w-full min-w-0 border border-stroke bg-paper px-3 text-base font-normal sm:text-sm";
const link = "font-medium text-ink underline underline-offset-4 hover:text-muted";
const labels = { login: "Masuk", register: "Buat akun", change: "Ganti kata sandi" };

export function AccountForm({ user, update }: Props) {
  const [message, setMessage] = useState("");
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function logout() {
    setBusy(true);
    setError("");
    try {
      await client.logout();
      update(null);
      setMessage("Kamu sudah keluar.");
    } catch {
      setError("Gagal keluar. Periksa koneksi lalu coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="p-5 sm:p-7">
      {message && <p role="status" className="mb-4 flex items-center gap-2 border border-line bg-subtle p-3 text-sm"><Check />{message}</p>}
      {user && !changing ? (
        <>
          <Dialog.Title className="text-2xl">Akun saya</Dialog.Title>
          <Dialog.Description className="mt-2 mb-6 flex items-center gap-2 text-muted">
            <Mail /><span className="min-w-0 wrap-anywhere">{user.email}</span>
          </Dialog.Description>
          <Link className="mb-3 flex h-11 w-full justify-center border border-stroke hover:bg-subtle" href="/orders">Pesanan saya <ArrowRight /></Link>
          {error && <p role="alert" className="mb-3">{error}</p>}
          <Button size="full" disabled={busy} onClick={() => { setChanging(true); setMessage(""); setError(""); }}>
            <KeyRound />Ganti kata sandi
          </Button>
          <Button size="full" variant="outline" className="mt-2.5" disabled={busy} onClick={logout}>
            <LogOut />{busy ? "Memproses…" : "Keluar"}
          </Button>
        </>
      ) : (
        <Credentials key={user?.email ?? "guest"} user={user} cancel={() => setChanging(false)}
          complete={(next, note) => { setMessage(note); setChanging(false); update(next); }} />
      )}
    </div>
  );
}

type FormProps = {
  user: User | null;
  cancel: () => void;
  complete: (user: User | null, message: string) => void;
};

function Credentials({ user, complete, cancel }: FormProps) {
  const [mode, setMode] = useState<Mode>(user ? "change" : "login");
  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [next, setNext] = useState("");
  const [code, setCode] = useState("");
  const [verify, setVerify] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changing = mode === "change";
  const creating = mode === "register";

  useEffect(() => {
    if (!seconds) return;
    const timeout = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timeout);
  }, [seconds]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      if (changing && err instanceof AccountError && err.status === 401) {
        complete(null, "Sesi berakhir. Silakan masuk kembali.");
      } else {
        setError(err instanceof AccountError ? err.message : "Permintaan gagal. Silakan coba lagi.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    if (changing) await client.changeCode(password);
    else await client.registerCode(email.trim());
    setCode("");
    setSeconds(60);
    setVerify(true);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (changing && password === next) return setError("Kata sandi baru harus berbeda.");
    void run(async () => {
      if (mode === "login") {
        complete((await client.login(email.trim(), password)).user, "Berhasil masuk.");
      } else if (!verify) {
        await sendCode();
      } else if (creating) {
        complete((await client.register(email.trim(), password, code)).user, "Email terverifikasi. Akunmu sudah aktif.");
      } else {
        complete((await client.change(password, next, code)).user, "Kata sandi diperbarui. Sesi lain sudah berakhir.");
      }
    });
  }

  function back() {
    setError("");
    setCode("");
    if (verify) return setVerify(false);
    if (changing) return cancel();
    setPassword("");
    setMode(creating ? "login" : "register");
  }

  return (
    <form onSubmit={submit} aria-busy={busy}>
      <Dialog.Title className="text-2xl">{verify ? "Verifikasi email" : labels[mode]}</Dialog.Title>
      <Dialog.Description className="mt-1.5 mb-5 wrap-anywhere leading-relaxed text-muted">
        {verify ? <>Masukkan 6 digit kode dari email <b className="font-medium text-ink">{email}</b>. Kode berlaku 10 menit.
          {creating && " Jika email sudah terdaftar, gunakan menu Masuk."}</> :
          changing ? <>Kami akan mengirim kode verifikasi ke {email}. Setelah perubahan, perangkat lain akan keluar.</> :
          creating ? "Gunakan email aktif untuk menerima kode verifikasi." : "Gunakan email dan kata sandi akun PAWA."}
      </Dialog.Description>
      <fieldset disabled={busy} className="grid min-w-0 gap-4 font-medium disabled:opacity-60">
        {verify ? (
          <label>Kode verifikasi
            <input key="code" className={field + " text-center font-mono text-xl tracking-[.35em]"} autoFocus
              name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required maxLength={6}
              placeholder="000000" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} />
          </label>
        ) : (
          <>
            {!changing && <label>Email
              <input className={field} name="email" type="email" autoComplete="username" placeholder="nama@email.com"
                required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} />
            </label>}
            <label>{changing ? "Kata sandi saat ini" : "Kata sandi"}
              <input key={mode} className={field} name="password" type="password" required minLength={8} maxLength={128}
                autoComplete={creating ? "new-password" : "current-password"} placeholder={creating ? "Minimal 8 karakter" : "Masukkan kata sandi"}
                value={password} onChange={e => setPassword(e.target.value)} />
            </label>
            {changing && <label>Kata sandi baru
              <input className={field} name="newPassword" type="password" autoComplete="new-password" placeholder="Minimal 8 karakter"
                required minLength={8} maxLength={128} value={next} onChange={e => setNext(e.target.value)} />
            </label>}
          </>
        )}
        {error && <p role="alert" className="border-l-2 border-accent bg-subtle px-3 py-2 text-sm font-normal">{error}</p>}
        <Button type="submit" size="full" className="mt-1">
          {busy ? "Memproses…" : verify || mode === "login" ? labels[mode] : "Kirim kode verifikasi"}
          {!busy && <ArrowRight />}
        </Button>
        <div className="flex flex-wrap items-center justify-center gap-2 text-center font-normal text-muted">
          {verify ? (
            <button type="button" disabled={seconds > 0} className={link + " disabled:cursor-default disabled:text-muted disabled:no-underline"}
              onClick={() => void run(sendCode)}>{seconds ? "Kirim ulang dalam " + seconds + " dtk" : "Kirim ulang kode"}</button>
          ) : changing ? null : creating ? "Sudah punya akun?" : "Belum punya akun?"}
          <button type="button" className={link} onClick={back}>
            {verify ? "Kembali" : changing ? "Batal" : creating ? "Masuk" : "Buat akun"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
