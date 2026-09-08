type FetchOptions = {
  timeout?: number;
  signal?: AbortSignal;
  transport?: typeof fetch;
  init?: RequestInit;
};

export class PublicDataError extends Error {
  status: number;
  constructor(status: number) {
    super(`Public data request failed: ${status}`);
    this.status = status;
  }
}

export async function fetchWithDeadline<T>(
  url: string,
  { timeout = 8000, signal, transport = fetch, init }: FetchOptions = {},
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) throw signal.reason;
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(
    () => controller.abort(new Error("Public data request timed out")),
    timeout,
  );
  try {
    const response = await transport(url, {
      ...init,
      signal: controller.signal,
      headers: { Accept: "application/json", ...init?.headers },
    });
    if (!response.ok) throw new PublicDataError(response.status);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
