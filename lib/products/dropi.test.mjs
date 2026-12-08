import assert from "node:assert/strict";
import { test } from "node:test";
import { dropiProductUrl } from "./dropi.ts";

const base = "https://app.dropi.cl/dashboard/product-details/";

test("uses the root product ID from the Dropify JSON metafield", () => {
  assert.equal(dropiProductUrl('{"id":521,"name":"Producto","variations":[{"id":781}]}'), base + "521/producto");
  assert.equal(dropiProductUrl('{"id":"9007199254740993"}'), base + "9007199254740993/producto");
});

test("still accepts a plain product ID and an existing Dropi product URL", () => {
  assert.equal(dropiProductUrl(" 521 "), base + "521/producto");
  assert.equal(dropiProductUrl(base + "521/mi-producto"), base + "521/mi-producto");
});

test("ignores malformed JSON and payloads without a valid product ID", () => {
  for (const value of [
    null, "", "{", '{"variations":[{"id":781}]}', '{"id":0}', '{"id":1.5}',
    '{"id":9007199254740993}', '{"id":"https://example.com"}',
  ]) assert.equal(dropiProductUrl(value), null);
});
