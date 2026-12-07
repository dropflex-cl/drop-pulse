import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createClient } from "@supabase/supabase-js";
import { createProductMcp } from "@/lib/products/mcp";

async function handle(request: Request) {
  const origin = request.headers.get("origin");
  const allowedOrigins = [
    process.env.APP_URL ? new URL(process.env.APP_URL).origin : null,
    ...(process.env.NODE_ENV === "development" ? ["http://localhost:3000", "http://127.0.0.1:3000"] : []),
  ];
  if (origin && !allowedOrigins.includes(origin)) return new Response(null, { status: 403 });

  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const unauthorized = () => new Response(null, {
    status: 401, headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" },
  });
  if (!token) return unauthorized();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return new Response(null, { status: 503 });

  const auth = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await auth.auth.getClaims(token);
  if (error || data?.claims.role !== "authenticated" || !data.claims.sub) return unauthorized();
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }

  const db = createClient(url, key, { accessToken: async () => token });
  const server = createProductMcp(db);
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } finally {
    await server.close();
  }
}

export { handle as POST, handle as GET, handle as DELETE };
