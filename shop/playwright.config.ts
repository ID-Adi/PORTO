import { defineConfig } from "@playwright/test";

// Alamat dibaca saat modul dimuat, sedangkan satu worker menjalankan beberapa berkas tes.
process.env.NEXT_PUBLIC_BACKEND_URL ??= "https://api.example.org";
// SHOP_TEST_PORT dipakai saat port 3001 sedang terisi. Browser tetap melihat origin localhost:3001.
const port = process.env.SHOP_TEST_PORT;
export default defineConfig({
  testDir: "./tests",
  workers: 2,
  use: { baseURL: "http://localhost:3001", launchOptions: { args: port ? [`--host-resolver-rules=MAP localhost:3001 127.0.0.1:${port}`] : [] } },
});
