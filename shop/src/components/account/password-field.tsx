import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

type Props = { label: string; name: string; fresh?: boolean; value: string; onChange: (value: string) => void };

/** Tombol berada di luar label supaya kliknya tidak memindahkan fokus dan nama kolom tetap bersih. */
export function PasswordField({ label, name, fresh = false, value, onChange }: Props) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <div className="relative mt-1.5">
        <input id={id} name={name} type={shown ? "text" : "password"} required minLength={8} maxLength={128}
          autoComplete={fresh ? "new-password" : "current-password"} autoCapitalize="none" autoCorrect="off" spellCheck={false}
          placeholder={fresh ? "Minimal 8 karakter" : "Masukkan kata sandi"} value={value} onChange={e => onChange(e.target.value)}
          className="h-11 w-full min-w-0 border border-stroke bg-paper pr-12 pl-3 text-base font-normal sm:text-sm [&::-ms-reveal]:hidden" />
        <button type="button" className="absolute inset-y-0 right-0 w-11 text-muted hover:text-ink focus-visible:-outline-offset-2"
          aria-label={`${shown ? "Sembunyikan" : "Lihat"} ${label.toLowerCase()}`} aria-controls={id} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  );
}
