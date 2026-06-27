import { proxyToCe } from "./ce-proxy-shared.js";

const ORIGIN = "https://nextaura-stage1-capture.284w7l87aq94.us-south.codeengine.appdomain.cloud";

const PATCH_TAG = '<script src="/app6/capture-patch.js"></script>';

function noStore(response) {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function captureWithPatch(request) {
  const response = await proxyToCe(request, ORIGIN, "/capture");
  const ct = response.headers.get("content-type") || "";
  if (!response.ok || !ct.includes("text/html")) {
    return noStore(response);
  }
  let html = await response.text();
  if (!html.includes("capture-patch.js")) {
    html = html.replace("<script type=\"module\"", `${PATCH_TAG}\n    <script type="module"`);
  }
  const headers = new Headers(response.headers);
  headers.set("content-type", "text/html; charset=UTF-8");
  headers.set("cache-control", "no-store");
  return new Response(html, { status: response.status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/health") {
      return new Response('{"status":"ok","role":"app6-stage1-capture"}', {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }

    if (path === "/" || path === "") {
      return Response.redirect(`${url.origin}/capture`, 302);
    }

    if (path === "/app6/capture-patch.js") {
      return noStore(await env.ASSETS.fetch(request));
    }

    if (path === "/capture" || path === "/capture/") {
      return captureWithPatch(request);
    }

    let upstream = path;
    if (path.startsWith("/assets/") || path.startsWith("/api/")) {
      upstream = path;
    }

    return noStore(await proxyToCe(request, ORIGIN, upstream));
  },
};
