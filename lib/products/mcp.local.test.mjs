import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createClient } from "@supabase/supabase-js";

const schema = JSON.parse(await readFile(new URL("../../docs/product.json", import.meta.url), "utf8"));
const endpoint = process.env.DROPFLEX_TEST_MCP_URL;

function normalizeDates(value) {
  if (typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(value)) {
    return new Date(value).toISOString();
  }
  if (Array.isArray(value)) return value.map(normalizeDates);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizeDates(item)]));
  }
  return value;
}

function productFixture() {
  const product = structuredClone(schema.examples[0]);
  product.id = randomUUID();
  product.seo = { title: "Bolso de prueba", share_media_id: "gallery-01" };
  const { pdp } = product;
  pdp.packs.pair.gifts[0].product_id = product.id;
  pdp.packs.pair.discount_rule = { type: "fixed_price", value: 31990 };
  pdp.media["gallery-01"].focal_point = { x: 0.25, y: 0.75 };
  pdp.media["gallery-01"].captions = [{ language: "es", url: "https://example.com/texto.vtt", label: "Español" }];
  pdp.delivery.eligible_pack_ids = ["pair"];
  pdp.delivery.milestones = [{ id: "delivery-test", title: "Despacho", icon: { image_id: "gallery-01" } }];
  pdp.storefront.navigation = [{ label: "Tienda", children: [{ label: "Envíos", policy_id: "shipping" }] }];
  pdp.storefront.social_links = [{ label: "Comunidad", url: "https://example.com/social" }];
  product.options[0].swatches = { Verde: { color: "#396048", media_id: "gallery-01" } };

  const missingExampleSections = [
    ["description", "body", { body_html_override: "<p>Descripción</p>" }],
    ["accordion_note", "product_main", { heading: "Detalles", body_html: "<p>Detalle</p>" }],
    ["shipping_timeline", "body", { heading: "Despacho", show_estimates: true }],
    ["inline_notice", "product_main", { message: { text: "Oferta" }, campaign_id: "launch" }],
    ["recommendations", "body", { product_ids: ["external-product"], strategy: "curated" }],
    ["app_block", "body", { provider: "sample", block_type: "sample-block", configuration_ref: "sample-id" }],
  ];
  for (const [type, region, content] of missingExampleSections) {
    pdp.sections.push({ id: `test-${type}`, type, region, enabled: true, content });
  }
  assert.equal(new Set(pdp.sections.map(({ type }) => type)).size, schema.$defs.pdp.properties.sections.items.oneOf.length);
  return product;
}

test("product MCP persists the normalized graph with ownership and atomic replacements", { skip: !endpoint }, async (t) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert.equal(new URL(url).hostname, "127.0.0.1", "Run against local Supabase");
  assert.equal(new URL(endpoint).hostname, "127.0.0.1", "Run against local DropFlex");
  const auth = { persistSession: false, autoRefreshToken: false };
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth });

  async function connectUser() {
    const email = `product-mcp-${randomUUID()}@example.com`;
    const password = randomUUID();
    const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(createError);
    t.after(async () => {
      const { error } = await admin.auth.admin.deleteUser(created.user.id);
      assert.ifError(error);
    });
    const supabase = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth });
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    assert.ifError(error);
    const client = new Client({ name: "product-mcp-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
      requestInit: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
    });
    t.after(() => client.close());
    await client.connect(transport);
    return { client, user: created.user.id, token: data.session.access_token };
  }

  const owner = await connectUser();
  const other = await connectUser();
  assert.equal((await fetch(endpoint, { method: "POST" })).status, 401);
  assert.equal((await fetch(endpoint, {
    method: "POST", headers: { Authorization: `Bearer ${owner.token}`, Origin: "https://example.com" },
  })).status, 403);
  assert.equal((await fetch(endpoint, { headers: { Authorization: `Bearer ${owner.token}` } })).status, 405);
  assert.deepEqual((await owner.client.listTools()).tools.map(({ name }) => name).sort(), ["get_product", "save_product"]);
  const { contents } = await owner.client.readResource({ uri: "dropflex://products/schema" });
  assert.deepEqual(JSON.parse(contents[0].text).required, schema.required);

  const input = productFixture();
  const call = (client, name, args) => client.callTool({ name, arguments: args });
  const save = (client, product, expected_updated_at) =>
    call(client, "save_product", { product, ...(expected_updated_at ? { expected_updated_at } : {}) });
  const read = (client) => call(client, "get_product", { product_id: input.id });
  const saved = await save(owner.client, input);
  assert.equal(saved.isError, undefined, JSON.stringify(saved));
  assert.equal(saved.structuredContent.product_id, input.id);
  const initial = (await read(owner.client)).structuredContent.product;
  const { user_id, created_at, updated_at, ...reconstructed } = initial;
  assert.equal(user_id, owner.user);
  assert.ok(created_at);
  assert.equal(saved.structuredContent.updated_at, updated_at);
  assert.deepEqual(normalizeDates(reconstructed), normalizeDates(input));
  assert.equal((await read(other.client)).structuredContent.code, "not_found");
  assert.equal((await save(other.client, input, updated_at)).structuredContent.code, "not_found");
  assert.equal((await save(other.client, { ...input, user_id: owner.user })).structuredContent.code, "forbidden");
  assert.equal((await save(owner.client, { ...input, title: "" }, updated_at)).structuredContent.code, "invalid_schema");
  assert.equal((await save(owner.client, input)).structuredContent.code, "conflict");

  const broken = structuredClone(input);
  broken.title = "No debe guardarse";
  broken.pdp.sections.find(({ type }) => type === "gallery").content.items[0].media_id = "missing";
  assert.equal((await save(owner.client, broken, updated_at)).structuredContent.code, "invalid_reference");
  assert.deepEqual((await read(owner.client)).structuredContent.product, initial);

  const replacement = structuredClone(input);
  replacement.title = "Título reemplazado";
  replacement.pdp.sections.reverse();
  replacement.compare_at_price = null;
  delete replacement.pdp.variants[0].compare_at_price;
  delete replacement.pdp.sections.find(({ type }) => type === "recommendations").content.product_ids;
  const concurrent = { ...replacement, title: "Segundo reemplazo" };
  const attempts = await Promise.all([save(owner.client, replacement, updated_at), save(owner.client, concurrent, updated_at)]);
  assert.equal(attempts.filter((result) => result.isError === undefined).length, 1);
  assert.equal(attempts.find((result) => result.isError).structuredContent.code, "conflict");
  const final = (await read(owner.client)).structuredContent.product;
  assert.ok([replacement.title, concurrent.title].includes(final.title));
  assert.deepEqual(final.pdp.sections.map(({ id }) => id), replacement.pdp.sections.map(({ id }) => id));
  assert.equal(final.pdp.sections.find(({ type }) => type === "recommendations").content.product_ids, undefined);
  assert.equal(final.created_at, created_at);
  assert.notEqual(final.updated_at, updated_at);
  assert.equal(final.compare_at_price, undefined);
});
