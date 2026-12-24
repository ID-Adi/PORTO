import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBlogTags } from "../src/features/public-data/blog-meta.ts";

test("blog tag parser filters machine-written non-tag fragments", () => {
  assert.deepEqual(parseBlogTags("RAG, Qdrant, 5 min read, ,AI"), [
    "RAG",
    "Qdrant",
    "AI",
  ]);
  assert.deepEqual(parseBlogTags("saham, readTime:12 min, daily"), [
    "saham",
    "daily",
  ]);
  assert.deepEqual(parseBlogTags("RAG, LLM, Vector DB"), [
    "RAG",
    "LLM",
    "Vector DB",
  ]);
  assert.deepEqual(parseBlogTags(null), []);
});
