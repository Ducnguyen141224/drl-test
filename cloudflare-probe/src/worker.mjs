import { decodeHTML } from "entities";
import { handleLogin } from "./login.mjs";

const ORIGIN = "https://doantn.iuh.edu.vn";
const EVENTS_PATH = "/doanvien.html@211@Tra-cuu";

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}

export async function parseEvents(response) {
  const rows = [];
  let row = null;
  let cell = null;
  let hasTable = false;
  const rewriter = new HTMLRewriter()
    .on("table.tblDoanvien", { element() { hasTable = true; } })
    .on("table.tblDoanvien tr", {
      element(element) {
        row = { cells: [], id: "", hasRegistrationControl: false };
        const current = row;
        element.onEndTag(() => {
          if (current.cells.length >= 6) rows.push(current);
          row = null;
        });
      },
    })
    .on("table.tblDoanvien tr td", {
      element(element) {
        if (!row) return;
        cell = { text: "" };
        row.cells.push(cell);
        element.onEndTag(() => { cell = null; });
      },
      text(chunk) { if (cell) cell.text += chunk.text; },
    })
    .on("table.tblDoanvien tr td a[data-target]", {
      element(element) {
        const match = element.getAttribute("data-target")?.match(/myModal_(\d+)/u);
        if (row && match) row.id = match[1];
      },
    })
    .on("table.tblDoanvien tr td:nth-child(6) a, table.tblDoanvien tr td:nth-child(6) button, table.tblDoanvien tr td:nth-child(6) input[type=submit]", {
      element() { if (row) row.hasRegistrationControl = true; },
    });
  await rewriter.transform(response).arrayBuffer();
  return {
    hasTable,
    events: rows.map((item) => ({
      id: item.id,
      name: decodeHTML(item.cells[1].text).trim(),
      semester: decodeHTML(item.cells[2].text).trim(),
      points: decodeHTML(item.cells[3].text).trim(),
      deadline: decodeHTML(item.cells[4].text).trim(),
      status: decodeHTML(item.cells[5].text).trim(),
      hasRegistrationControl: item.hasRegistrationControl,
    })),
  };
}

export async function fetchIuh(path, cookie = "", options = {}) {
  let url = new URL(path, ORIGIN);
  if (url.origin !== ORIGIN) throw new Error("Unexpected upstream origin.");
  const jar = new Map(cookie.split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
    const equals = part.indexOf("=");
    return [part.slice(0, equals), part.slice(equals + 1)];
  }));
  let method = options.method || "GET";
  let body = options.body;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    const headers = new Headers(options.headers);
    headers.set("cookie", [...jar].map(([name, value]) => `${name}=${value}`).join("; "));
    const response = await fetch(url, { method, body, headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(";")[0];
      const equals = pair.indexOf("=");
      if (equals > 0) jar.set(pair.slice(0, equals), pair.slice(equals + 1));
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Redirect without Location.");
      const next = new URL(location, url);
      if (next.origin !== ORIGIN) throw new Error("Unexpected upstream redirect.");
      if (response.status === 303 || ([301, 302].includes(response.status) && method === "POST")) {
        method = "GET";
        body = undefined;
      }
      url = next;
      continue;
    }
    return { response, cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "), pathname: url.pathname };
  }
  throw new Error("Too many redirects.");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ service: "iuh-http-probe", probeOnly: true });
    if (url.pathname === "/login" || url.pathname.startsWith("/auth/")) {
      try { return await handleLogin(request, env, fetchIuh, parseEvents); }
      catch { return json({ error: "Không thực hiện được phép thử đăng nhập IUH. Không ghi log thông tin đăng nhập." }, 502); }
    }
    if (!env.PROBE_TOKEN || request.headers.get("authorization") !== `Bearer ${env.PROBE_TOKEN}`) {
      return json({ error: "Unauthorized" }, 401);
    }
    try {
      if (url.pathname === "/check" && request.method === "POST") {
        const useCookie = request.headers.get("x-probe-authenticated") === "true";
        let cookie = "";
        if (useCookie) {
          const body = await request.text();
          if (body.length > 8192) return json({ error: "Payload too large." }, 413);
          const input = body ? JSON.parse(body) : {};
          if (typeof input.cookie !== "string" || !input.cookie) return json({ error: "Probe cookie is required." }, 409);
          cookie = input.cookie;
        }
        const started = Date.now();
        const upstream = await fetchIuh(EVENTS_PATH, cookie);
        const { hasTable, events } = await parseEvents(upstream.response);
        return json({
          testedAt: new Date().toISOString(),
          runtime: "workerd",
          colo: request.cf?.colo || "local",
          httpStatus: upstream.response.status,
          pathname: upstream.pathname,
          hasTable,
          eventCount: events.length,
          events,
          elapsedMs: Date.now() - started,
          // Elapsed time includes I/O and is NOT a CPU time measurement.
        });
      }
      return json({ error: "Not found" }, 404);
    } catch {
      // Upstream exceptions must not expose cookie headers, passwords or HTML.
      return json({ error: "IUH probe failed. No credentials were logged." }, 502);
    }
  },
};
