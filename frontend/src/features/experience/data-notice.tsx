import { Button } from "@/components/ui/button";

export function DataNotice({
  title = "Konten belum dapat dimuat",
  onRetry,
  pending = false,
}: {
  title?: string;
  onRetry: () => void;
  pending?: boolean;
}) {
  return (
    <div className="experience-data-notice" role="status">
      <div>
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">
          Koneksi sedang terganggu. Konten yang tersedia tetap dapat dibaca.
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={onRetry}
        disabled={pending}
      >
        {pending ? "Mencoba kembali…" : "Coba lagi"}
      </Button>
    </div>
  );
}
