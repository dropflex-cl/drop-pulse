import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { get } from "node:http";
import { test } from "node:test";
import { discoverAuthorizationServerMetadata } from "@modelcontextprotocol/sdk/client/auth.js";
import { createServerClient } from "@supabase/ssr";
import { decodeJwt } from "jose";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

const schema = JSON.parse(await readFile(new URL("../../docs/product.json", import.meta.url), "utf8"));
const endpoint = process.env.DROPFLEX_TEST_MCP_URL;

test("MCP consent reaches the configured host before sign-in", { skip: !endpoint }, async () => {
  const origin = new URL(endpoint).origin;
  assert.equal(new URL(origin).hostname, "127.0.0.1", "Run against local DropFlex");
  const consentUrl = new URL("/oauth/consent?authorization_id=consent-test", origin);
  const response = await new Promise((resolve, reject) => {
    get(consentUrl, { headers: { Host: "preview.example.test" } }, (response) => {
      response.resume();
      resolve(response);
    }).on("error", reject);
  });
  assert.equal(response.statusCode, 307);
  assert.equal(response.headers.location, consentUrl.href);

  const canonical = await fetch(consentUrl, { redirect: "manual" });
  assert.equal(canonical.status, 307);
  const loginUrl = new URL(canonical.headers.get("location"), origin);
  assert.equal(loginUrl.pathname, "/auth/login");
  assert.equal(loginUrl.searchParams.get("next"), consentUrl.pathname + consentUrl.search);
});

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
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth });
  const origin = new URL(endpoint).origin;
  const oauthCallback = `${origin}/mcp-test-callback`;

  async function merchant() {
    const email = `product-mcp-${randomUUID()}@example.com`;
    const password = randomUUID();
    const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(createError);
    t.after(async () => {
      const { error } = await admin.auth.admin.deleteUser(created.user.id);
      assert.ifError(error);
    });
    const cookies = new Map();
    const supabase = createServerClient(url, publicKey, {
      cookies: {
        getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
        setAll: (entries) => entries.forEach(({ name, value }) => cookies.set(name, value)),
      },
    });
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    assert.ifError(error);
    return {
      user: created.user.id, directToken: data.session.access_token, supabase,
      cookie: () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    };
  }

  async function registerClient() {
    const { data, error } = await admin.auth.admin.oauth.createClient({
      client_name: "DropFlex MCP local",
      redirect_uris: [oauthCallback],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "email offline_access",
    });
    assert.ifError(error);
    t.after(async () => {
      const { error } = await admin.auth.admin.oauth.deleteClient(data.client_id);
      assert.ifError(error);
    });
    return data.client_id;
  }

  async function startAuthorization(merchant, clientId, resource = endpoint) {
    const verifier = randomBytes(32).toString("base64url");
    const state = randomUUID();
    const params = new URLSearchParams({
      response_type: "code", client_id: clientId, redirect_uri: oauthCallback, scope: "email offline_access",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256", resource, state,
    });
    const response = await fetch(`${url}/auth/v1/oauth/authorize?${params}`, {
      redirect: "manual", headers: { Authorization: `Bearer ${merchant.directToken}` },
    });
    assert.equal(response.status, 302);
    const consentUrl = response.headers.get("location");
    assert.equal(new URL(consentUrl).origin, origin);
    return { consentUrl, verifier, state };
  }

  async function submitForm(path, user, form, requestOrigin = origin) {
    return fetch(new URL(path, origin), {
      method: "POST", redirect: "manual",
      headers: { Origin: requestOrigin, Cookie: user.cookie() },
      body: new URLSearchParams(form),
    });
  }

  async function consentTicket(consentUrl, user) {
    const response = await fetch(consentUrl, { headers: { Cookie: user.cookie() }, redirect: "manual" });
    assert.equal(response.status, 200);
    const html = await response.text();
    const ticket = html.match(/name="ticket" value="([^"]+)"/)?.[1] ??
      html.match(/value="([^"]+)" name="ticket"/)?.[1];
    assert.ok(ticket, "Expected a consent form and signed ticket");
    assert.doesNotMatch(html, /checked=""[^>]*name="write"|name="write"[^>]*checked=""/);
    return ticket;
  }

  function tokenRequest(clientId, fields) {
    return fetch(`${url}/auth/v1/oauth/token`, {
      method: "POST", body: new URLSearchParams({ client_id: clientId, resource: endpoint, ...fields }),
    });
  }

  async function connectUser(user, clientId, write = false) {
    const { consentUrl, verifier, state } = await startAuthorization(user, clientId);
    const anonymous = await fetch(consentUrl, { redirect: "manual" });
    const login = new URL(anonymous.headers.get("location"), origin);
    assert.equal(login.pathname, "/auth/login");
    assert.equal(login.searchParams.get("next"), new URL(consentUrl).pathname + new URL(consentUrl).search);

    const ticket = await consentTicket(consentUrl, user);
    const form = { ticket, decision: "approve", ...(write ? { write: "yes" } : {}) };
    assert.equal((await submitForm("/api/mcp/oauth/consent", user, form, "https://example.com")).status, 403);
    const consent = await submitForm("/api/mcp/oauth/consent", user, form);
    assert.equal(consent.status, 303);
    const target = new URL(consent.headers.get("location"), origin);
    assert.equal(target.href.split("?")[0], oauthCallback);
    assert.equal(target.searchParams.get("state"), state);
    const exchange = {
      grant_type: "authorization_code",
      code: target.searchParams.get("code"),
      redirect_uri: oauthCallback,
      code_verifier: verifier,
    };
    assert.ok(!(await tokenRequest(clientId, { ...exchange, code_verifier: "x".repeat(43) })).ok);
    const tokens = await tokenRequest(clientId, exchange);
    assert.ok(tokens.ok, `OAuth exchange returned ${tokens.status}`);
    const { access_token: token, refresh_token: refreshToken } = await tokens.json();
    assert.ok(refreshToken);
    const claims = decodeJwt(token);
    assert.equal(claims.role, "dropflex_mcp");
    assert.equal(claims.aud, endpoint);
    assert.notEqual(claims.session_id, claims.mcp_auth_session_id);

    const client = new Client({ name: "product-mcp-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    t.after(() => client.close());
    await client.connect(transport);
    return { ...user, client, token, refreshToken };
  }

  const challenge = await fetch(endpoint, { method: "POST" });
  assert.equal(challenge.status, 401);
  const metadataUrl = challenge.headers.get("www-authenticate")?.match(/resource_metadata="([^"]+)"/)?.[1];
  const metadata = await (await fetch(metadataUrl)).json();
  assert.equal(metadata.resource, endpoint);
  const [issuer] = metadata.authorization_servers;
  assert.equal((await discoverAuthorizationServerMetadata(new URL(issuer))).issuer, issuer);

  const discovery = (body, headers = {}) => fetch(endpoint, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  });
  const message = (method, params = {}) => ({ jsonrpc: "2.0", id: 1, method, params });
  const initialize = await discovery(message("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "discovery-test", version: "1.0.0" } }));
  assert.equal(initialize.status, 200);
  assert.equal((await initialize.json()).result.serverInfo.name, "dropflex-products");
  const list = await discovery(message("tools/list"));
  assert.equal(list.status, 200);
  const advertised = (await list.json()).result.tools;
  assert.ok(advertised.some(({ name }) => name === "prepare_product_image_upload"));
  for (const tool of advertised) {
    assert.deepEqual(tool._meta.securitySchemes, [{ type: "oauth2", scopes: ["email", "offline_access"] }]);
  }
  for (const method of ["tools/call", "resources/list", "resources/read"]) {
    assert.equal((await discovery(message(method))).status, 401);
  }
  assert.equal((await discovery([message("tools/list"), message("tools/call")])).status, 401);
  assert.equal((await discovery(message("tools/list"), { Authorization: "Bearer invalid" })).status, 401);
  assert.equal((await discovery(message("tools/list", { padding: "x".repeat(8192) }))).status, 413);

  const clientId = await registerClient();
  const readOnlyClient = await registerClient();
  const ownerUser = await merchant();
  const otherUser = await merchant();
  const owner = await connectUser(ownerUser, clientId, true);
  const other = await connectUser(otherUser, clientId, true);
  const readOnly = await connectUser(ownerUser, readOnlyClient);
  assert.equal((await fetch(endpoint, {
    method: "POST", headers: { Authorization: `Bearer ${owner.token}`, Origin: "https://example.com" },
  })).status, 403);
  assert.equal((await fetch(endpoint, { headers: { Authorization: `Bearer ${owner.directToken}` } })).status, 401);
  assert.equal((await fetch(endpoint, { headers: { Authorization: `Bearer ${owner.token}` } })).status, 405);
  assert.deepEqual((await owner.client.listTools()).tools.map(({ name }) => name).sort(),
    ["get_product", "get_product_pricing", "get_product_review_import", "import_aliexpress_reviews", "list_products", "prepare_product_image_upload", "save_product", "save_product_pricing"]);
  assert.deepEqual((await readOnly.client.listTools()).tools.map(({ name }) => name), ["get_product", "list_products", "get_product_pricing", "get_product_review_import"]);
  const connections = await fetch(new URL("/oauth/connections", origin), { headers: { Cookie: owner.cookie() } });
  assert.equal(connections.status, 200);
  const connectionPage = await connections.text();
  assert.match(connectionPage, /Solo lectura/);
  assert.match(connectionPage, /Lectura y escritura/);
  const merchantApi = { apikey: publicKey, Authorization: `Bearer ${owner.token}` };
  assert.ok(!(await fetch(`${url}/rest/v1/products?select=id`, { headers: merchantApi })).ok);
  assert.ok(!(await fetch(`${url}/auth/v1/user`, {
    method: "PUT", headers: { ...merchantApi, "Content-Type": "application/json" },
    body: JSON.stringify({ data: { dropflex_test_only: true } }),
  })).ok);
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
  assert.equal((await read(readOnly.client)).structuredContent.product.id, input.id);
  const secondProductId = randomUUID();
  const { error: secondProductError } = await admin.from("products").insert({
    id: secondProductId, user_id: owner.user, title: "Segundo producto", currency: input.currency,
  });
  assert.ifError(secondProductError);
  const [firstId, lastId] = [input.id, secondProductId].sort();
  const firstPage = (await call(readOnly.client, "list_products", { page_size: 1 })).structuredContent;
  assert.deepEqual(firstPage.products.map(({ product_id }) => product_id), [firstId]);
  assert.equal(firstPage.next_cursor, firstId);
  const lastPage = (await call(readOnly.client, "list_products", { page_size: 1, cursor: firstPage.next_cursor })).structuredContent;
  assert.deepEqual(lastPage.products.map(({ product_id }) => product_id), [lastId]);
  assert.equal(lastPage.next_cursor, null);
  const catalog = (await call(owner.client, "list_products", {})).structuredContent;
  assert.equal(catalog.products.find(({ product_id }) => product_id === input.id).title, input.title);
  assert.equal(catalog.next_cursor, null);
  assert.deepEqual((await call(other.client, "list_products", {})).structuredContent, { products: [], next_cursor: null });
  assert.equal((await call(readOnly.client, "list_products", { page_size: 51 })).structuredContent.code, "invalid_schema");
  assert.equal((await save(readOnly.client, input, updated_at)).structuredContent.code, "forbidden");
  assert.equal((await read(other.client)).structuredContent.code, "not_found");
  const reviewImportArgs = { product_id: input.id, url: "1005012046725163" };
  const reviewStatus = async () => (await call(readOnly.client, "get_product_review_import", { product_id: input.id })).structuredContent.job;
  assert.equal(await reviewStatus(), null);
  const staleId = randomUUID();
  const activeId = randomUUID();
  const imports = admin.from("review_imports");
  assert.ifError((await imports.insert({
    id: staleId, product_id: input.id, created_at: new Date(Date.now() - 360_000).toISOString(),
  })).error);
  assert.equal((await call(other.client, "get_product_review_import", { product_id: input.id })).structuredContent.code, "not_found");
  const interrupted = await reviewStatus();
  assert.equal(interrupted.id, staleId);
  assert.equal(interrupted.status, "failed");
  assert.equal(interrupted.error_code, "interrupted");
  assert.ifError((await imports.insert({ id: activeId, product_id: input.id })).error);
  const active = await reviewStatus();
  assert.equal(active.id, activeId);
  assert.equal(active.status, "running");
  assert.equal(Object.hasOwn(active, "created_at"), false);
  assert.ifError((await imports.update({ status: "succeeded" }).eq("id", activeId)).error);
  assert.equal((await reviewStatus()).status, "succeeded");
  assert.equal((await call(readOnly.client, "import_aliexpress_reviews", reviewImportArgs)).structuredContent.code, "forbidden");
  assert.equal((await call(other.client, "import_aliexpress_reviews", reviewImportArgs)).structuredContent.code, "not_found");
  assert.equal((await call(owner.client, "import_aliexpress_reviews", { ...reviewImportArgs, url: "https://example.com" })).structuredContent.code, "invalid_schema");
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

  const product_id = input.id;
  const readPricing = (client, pricing) => call(client, "get_product_pricing", { product_id, ...(pricing ? { pricing } : {}) });
  const writePricing = (client, expected_updated_at, pricing) =>
    call(client, "save_product_pricing", { product_id, expected_updated_at, pricing });
  const empty = (await readPricing(owner.client)).structuredContent;
  assert.equal(empty.plan, null);
  assert.equal(empty.updated_at, final.updated_at);
  assert.equal(empty.defaults.unit_cost, undefined);
  assert.equal((await readPricing(other.client)).structuredContent.code, "not_found");
  assert.match((await writePricing(owner.client, empty.updated_at, {})).structuredContent.error, /proveedor/);
  assert.equal((await writePricing(readOnly.client, empty.updated_at, { unit_cost: 3900 })).structuredContent.code, "forbidden");

  const pricing = {
    unit_cost: 3900, avg_shipping_cost: 8000, purchase_cost_limit: 4500,
    confirmation_rate: 70, delivery_rate: 70, sale_price: 24990, extra_unit_discount: 35,
  };
  const preview = (await readPricing(readOnly.client, pricing)).structuredContent;
  assert.equal(preview.preview, true);
  assert.deepEqual(preview.plan.packs.map(({ price, profit }) => [price, profit]),
    [[24990, 390], [41990, 13490], [57990, 25590]]);
  assert.equal((await readPricing(owner.client)).structuredContent.plan, null);

  const pricingResult = await writePricing(owner.client, empty.updated_at, pricing);
  assert.equal(pricingResult.isError, undefined, JSON.stringify(pricingResult));
  assert.notEqual(pricingResult.structuredContent.updated_at, empty.updated_at);
  assert.deepEqual((await readPricing(owner.client)).structuredContent.plan, preview.plan);
  assert.equal((await writePricing(owner.client, empty.updated_at, { ...pricing, unit_cost: 4000 })).structuredContent.code, "conflict");
  const productWithPricing = (await read(owner.client)).structuredContent.product;
  assert.deepEqual(productWithPricing.pdp.packs, final.pdp.packs);
  assert.equal(productWithPricing.updated_at, pricingResult.structuredContent.updated_at);
  const pricingPage = await fetch(new URL(`/protected/products/${product_id}/pricing`, origin), { headers: { Cookie: owner.cookie() } });
  assert.equal(pricingPage.status, 200);
  const pricingHtml = await pricingPage.text();
  assert.match(pricingHtml, /¿Cuánto pagas al proveedor por unidad\?/);
  assert.match(pricingHtml, /Último plan guardado/);
  assert.match(pricingHtml, /name="unit_cost"[^>]*value=""/);

  const png = await sharp({ create: { width: 3000, height: 1500, channels: 4, background: "#aaccaa55" } }).png().toBuffer();
  const jpeg = await sharp({ create: { width: 30, height: 20, channels: 3, background: "red" } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const frames = Buffer.concat([Buffer.alloc(12, 64), Buffer.alloc(12, 192)]);
  const animated = await sharp(frames, { raw: { width: 2, height: 4, channels: 3, pageHeight: 2 } })
    .webp({ loop: 2, delay: [100, 200] }).toBuffer();
  const uploadInput = { product_id, mime_type: "image/png", size_bytes: png.byteLength };
  const prepareUpload = (client, args = uploadInput) => call(client, "prepare_product_image_upload", args);
  assert.equal((await prepareUpload(readOnly.client)).structuredContent.code, "forbidden");
  assert.equal((await prepareUpload(other.client)).structuredContent.code, "not_found");
  assert.equal((await prepareUpload(owner.client, { ...uploadInput, mime_type: "image/svg+xml" })).structuredContent.code, "invalid_schema");
  const bucket = admin.storage.from("product-gallery");
  const staging = admin.storage.from("product-gallery-staging");

  async function prepareImage(image, mime_type) {
    const prepared = await prepareUpload(owner.client, { product_id, mime_type, size_bytes: image.byteLength });
    assert.equal(prepared.isError, undefined, JSON.stringify(prepared));
    const { media_id, media, upload_url, method, headers } = prepared.structuredContent;
    const path = `${owner.user}/${product_id}/${media_id}`;
    assert.equal(media.storage_key, `product-gallery/${path}.webp`);
    assert.equal(media.mime_type, "image/webp");
    assert.equal(headers["Content-Type"], mime_type);
    t.after(async () => {
      assert.ifError((await bucket.remove([`${path}.webp`])).error);
      assert.ifError((await staging.remove([path])).error);
    });
    return { media_id, media, path, upload: () => fetch(upload_url, { method, headers, body: image }) };
  }

  const withGallery = structuredClone(productWithPricing);
  const gallery = withGallery.pdp.sections.find(({ type }) => type === "gallery").content;
  const uploads = await Promise.all([
    prepareImage(png, "image/png"), prepareImage(jpeg, "image/jpeg"), prepareImage(animated, "image/webp"),
  ]);
  for (const { media_id, media } of uploads) {
    withGallery.pdp.media[media_id] = { ...media, alt: "Imagen de prueba" };
    gallery.items.unshift({ id: media_id, media_id, role: "other" });
  }
  const revision = productWithPricing.updated_at;
  assert.equal((await save(owner.client, withGallery, revision)).structuredContent.code, "invalid_reference");
  assert.equal((await read(owner.client)).structuredContent.product.updated_at, revision);

  for (const { upload } of uploads) {
    const uploaded = await upload();
    assert.ok(uploaded.ok, `Signed upload returned ${uploaded.status}: ${await uploaded.text()}`);
  }
  assert.equal((await save(owner.client, withGallery, empty.updated_at)).structuredContent.code, "conflict");
  const draft = await save(owner.client, withGallery, revision);
  assert.equal(draft.isError, undefined, JSON.stringify(draft));
  const galleryDocument = (await read(owner.client)).structuredContent.product;
  assert.deepEqual(galleryDocument.pricing, productWithPricing.pricing);
  assert.equal(galleryDocument.pdp.sections.find(({ type }) => type === "gallery").content.items[0].media_id, uploads.at(-1).media_id);
  const expected = [
    { width: 2400, height: 1200, hasAlpha: true, pages: 1 },
    { width: 20, height: 30, hasAlpha: false, pages: 1 },
    { width: 2, height: 2, hasAlpha: false, pages: 2 },
  ];
  for (const [index, { media_id, path }] of uploads.entries()) {
    const optimized = await bucket.download(`${path}.webp`);
    assert.ifError(optimized.error);
    assert.equal(optimized.data.type, "image/webp");
    const { format, width, height, pageHeight, hasAlpha, pages = 1 } = await sharp(await optimized.data.arrayBuffer(), { animated: true }).metadata();
    assert.equal(format, "webp");
    assert.deepEqual({ width, height: pageHeight ?? height, hasAlpha, pages }, expected[index]);
    assert.deepEqual(galleryDocument.pdp.media[media_id], { ...withGallery.pdp.media[media_id], width, height: pageHeight ?? height });
    assert.equal((await staging.exists(path)).data, false);
  }
  assert.ok((await bucket.upload(`${uploads[0].path}.png`, png, { contentType: "image/png" })).error);

  const invalid = await prepareImage(Buffer.from("not an image"), "image/png");
  const valid = await prepareImage(jpeg, "image/jpeg");
  assert.ok((await invalid.upload()).ok);
  assert.ok((await valid.upload()).ok);
  const invalidDocument = structuredClone(galleryDocument);
  invalidDocument.pdp.media[invalid.media_id] = invalid.media;
  invalidDocument.pdp.media[valid.media_id] = valid.media;
  assert.equal((await save(owner.client, invalidDocument, galleryDocument.updated_at)).structuredContent.code, "invalid_image");
  assert.equal((await read(owner.client)).structuredContent.product.updated_at, galleryDocument.updated_at);
  assert.equal((await staging.exists(valid.path)).data, false);
  assert.equal((await bucket.exists(`${valid.path}.webp`)).data, true);

  const { media_id, media } = uploads[0];
  const otherProduct = productFixture();
  otherProduct.pdp.media[media_id] = media;
  assert.equal((await save(other.client, otherProduct)).structuredContent.code, "invalid_reference");

  const refresh = await tokenRequest(clientId, {
    grant_type: "refresh_token", refresh_token: owner.refreshToken,
  });
  assert.ok(refresh.ok, `OAuth refresh returned ${refresh.status}`);
  const renewed = await refresh.json();
  assert.equal(decodeJwt(renewed.access_token).role, "dropflex_mcp");
  const withToken = (token) => fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await withToken(renewed.access_token)).status, 405);
  const revoke = await submitForm("/api/mcp/oauth/connections", owner, { client_id: clientId });
  assert.equal(revoke.headers.get("location"), "/oauth/connections?revoked=1");
  assert.equal((await withToken(owner.token)).status, 401);
  assert.equal((await withToken(renewed.access_token)).status, 401);
  assert.equal((await withToken(other.token)).status, 405);
  assert.ok(!(await tokenRequest(clientId, {
    grant_type: "refresh_token", refresh_token: renewed.refresh_token,
  })).ok);

  const deniedRequest = await startAuthorization(ownerUser, clientId);
  const ticket = await consentTicket(deniedRequest.consentUrl, ownerUser);
  const denied = await submitForm("/api/mcp/oauth/consent", ownerUser, { ticket, decision: "deny" });
  const decline = new URL(denied.headers.get("location"));
  assert.equal(decline.searchParams.get("error"), "access_denied");
  assert.equal(decline.searchParams.get("state"), deniedRequest.state);

  // Una aprobación nativa anterior sin grant de DropFlex se puede recuperar desde la lista.
  const incompleteId = await registerClient();
  const incomplete = await startAuthorization(ownerUser, incompleteId);
  const authorizationId = new URL(incomplete.consentUrl).searchParams.get("authorization_id");
  const details = await ownerUser.supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  assert.ifError(details.error);
  const approved = await ownerUser.supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true });
  assert.ifError(approved.error);
  const nativeOnly = await tokenRequest(incompleteId, {
    grant_type: "authorization_code",
    code: new URL(approved.data.redirect_url).searchParams.get("code"),
    code_verifier: incomplete.verifier,
    redirect_uri: oauthCallback,
  });
  assert.equal(nativeOnly.ok, false);
  const incompleteList = await fetch(new URL("/oauth/connections", origin), { headers: { Cookie: owner.cookie() } });
  assert.match(await incompleteList.text(), /Acceso inactivo/);
  const recovered = await submitForm("/api/mcp/oauth/connections", owner, { client_id: incompleteId });
  assert.equal(recovered.headers.get("location"), "/oauth/connections?revoked=1");
  const repaired = await startAuthorization(ownerUser, incompleteId);
  await consentTicket(repaired.consentUrl, ownerUser);

});
