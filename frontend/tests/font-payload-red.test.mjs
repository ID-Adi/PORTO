import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";

function pixelFontFiles() {
  try {
    return execFileSync(
      "grep",
      [
        "-R",
        "--include=*.tsx",
        "--include=*.ts",
        "--include=*.css",
        "-l",
        "-e",
        "font-pixel-square",
        "-e",
        "GeistPixelSquare",
        "src",
      ],
      { cwd: new URL("../", import.meta.url), encoding: "utf8" },
    )
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .filter((file) => !file.endsWith("src/app/layout.tsx"));
  } catch (error) {
    // grep keluar 1 bila tidak ada kecocokan: itu kondisi yang diharapkan.
    assert.equal(error?.status, 1);
    return [];
  }
}

test("global font payload keeps only families used by mounted UI", () => {
  assert.deepEqual(pixelFontFiles(), []);
});
