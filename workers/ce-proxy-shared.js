/** Reverse-proxy nextaura.fit host → IBM CE origin (always-on CE backends). */

const CE = "284w7l87aq94.us-south.codeengine.appdomain.cloud";

export const ORIGINS = {
  "app1.nextaura.fit": `https://app1-nextaura-fit.${CE}`,
  "app2.nextaura.fit": `https://app2-nextaura-fit.${CE}`,
  "app3.nextaura.fit": `https://app3-nextaura-fit.${CE}`,
  "app4.nextaura.fit": `https://app4-nextaura-fit.${CE}`,
  "app6.nextaura.fit": `https://nextaura-stage1-capture.${CE}`,
};

export function mapPath(host, pathname) {
  if (host === "app6.nextaura.fit") {
    // Only the bare root -> /capture. Assets (/assets/*) and API stay at CE root.
    if (pathname === "/" || pathname === "") return "/capture";
  }
  return pathname;
}

export function proxyToCe(request, originBase, pathname) {
  const incoming = new URL(request.url);
  const origin = new URL(originBase);
  origin.pathname = pathname;
  origin.search = incoming.search;

  const headers = new Headers(request.headers);
  headers.set("host", origin.host);
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", incoming.protocol.replace(":", ""));

  const init = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }
  return fetch(origin.toString(), init);
}
