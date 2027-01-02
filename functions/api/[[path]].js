export async function onRequest({ request, env }) {
  if (!env || !env.SESHA_API) {
    return new Response(JSON.stringify({ error: "Vishn backend service binding is not configured." }), {
      status: 503,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
    });
  }
  const response = await env.SESHA_API.fetch(request);
  const path = new URL(request.url).pathname;
  if ((path === "/api/health" || path === "/api/investigations/capabilities") && response.headers.get("content-type")?.includes("application/json")) {
    const body = await response.json();
    const headers = new Headers(response.headers);
    headers.set("content-type", "application/json; charset=utf-8");
    headers.delete("content-length");
    headers.delete("content-encoding");
    headers.set("cache-control", "no-store");
    if (path === "/api/health") body.service = "vishn";
    if (path === "/api/investigations/capabilities" && typeof body.engine_version === "string") {
      body.engine_version = body.engine_version.replace(/^sesha-/i, "vishn-");
    }
    return new Response(JSON.stringify(body), { status: response.status, headers });
  }
  return response;
}
