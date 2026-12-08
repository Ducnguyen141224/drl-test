// Read-only feasibility probe. Never prints cookies, tokens, account data or HTML.
import fs from "node:fs/promises";
import { config } from "../src/config.js";
import { launchChrome } from "../src/browser.js";

const target = new URL(config.url);
const savedSession = JSON.parse(await fs.readFile(config.authStatePath, "utf8"));
const cookieHeader = savedSession.cookies.filter((cookie) => {
  const domain = cookie.domain.replace(/^\./u, "");
  return (target.hostname === domain || target.hostname.endsWith(`.${domain}`)) &&
    target.pathname.startsWith(cookie.path || "/") &&
    (!cookie.secure || target.protocol === "https:") &&
    (cookie.expires <= 0 || cookie.expires * 1000 > Date.now());
}).map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");

async function fetchPage(authenticated, initialUrl = target) {
  let url = initialUrl;
  let redirects = 0;
  const startedAt = Date.now();
  while (redirects < 6) {
    const response = await fetch(url, {
      redirect: "manual",
      headers: authenticated ? { cookie: cookieHeader } : {},
      signal: AbortSignal.timeout(45_000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Redirect without Location header.");
      const next = new URL(location, url);
      if (next.origin !== target.origin) throw new Error("Cross-origin redirect; probe stopped.");
      url = next;
      redirects += 1;
      continue;
    }
    return {
      html: await response.text(),
      status: response.status,
      pathname: url.pathname,
      redirects,
      elapsedMs: Date.now() - startedAt,
      receivedCookie: Boolean(response.headers.get("set-cookie")),
      responseCookies: response.headers.getSetCookie(),
    };
  }
  throw new Error("Too many redirects.");
}

const publicResponse = await fetchPage(false);
const authenticatedResponse = await fetchPage(true);
const loginResponse = await fetchPage(false, new URL("/login.html", target));
const captchaResponse = await fetch(new URL("/components/com_contact/captcha.php", target), {
  headers: { cookie: loginResponse.responseCookies.map((cookie) => cookie.split(";")[0]).join("; ") },
  redirect: "error",
  signal: AbortSignal.timeout(45_000),
});
const captcha = {
  status: captchaResponse.status,
  contentType: captchaResponse.headers.get("content-type"),
  bytes: (await captchaResponse.arrayBuffer()).byteLength,
};
const browser = await launchChrome({ headless: true, executablePath: config.executablePath });
try {
  const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block" });
  await context.route("**/*", (route) => route.abort());
  const page = await context.newPage();
  async function inspect(response) {
    await page.setContent(response.html, { waitUntil: "domcontentloaded" });
    const features = await page.evaluate(() => {
      const table = document.querySelector("table.tblDoanvien");
      const rows = table ? [...table.querySelectorAll("tr")].slice(1) : [];
      const eventRows = rows.filter((row) => row.querySelectorAll("td").length >= 6);
      const ids = eventRows.map((row) => row.querySelector("a[data-target]")?.getAttribute("data-target")?.match(/myModal_(\d+)/u)?.[1]).filter(Boolean);
      return {
        hasEventTable: Boolean(table),
        eventCount: eventRows.length,
        eventIds: ids,
        hasAllRequiredColumns: eventRows.every((row) => row.querySelectorAll("td").length >= 6),
        rowsHaveNameSemesterPointsDeadlineAndStatus: eventRows.length > 0 && eventRows.every((row) => {
          const cells = [...row.querySelectorAll("td")];
          return cells.slice(1, 6).every((cell) => cell.textContent.trim());
        }),
        hasPasswordField: Boolean(document.querySelector("input[type=password]")),
        hasRecaptchaWidget: Boolean(document.querySelector(".g-recaptcha, [data-sitekey], iframe[src*='recaptcha'], input[name='g-recaptcha-response'], textarea[name='g-recaptcha-response']")),
        inlineScriptsReferenceRecaptcha: [...document.scripts].some((script) => /grecaptcha|g-recaptcha-response/iu.test(script.textContent)),
        forms: [...document.forms].map((form) => ({
          action: form.getAttribute("action"),
          method: form.method,
          inputFields: [...form.querySelectorAll("input")].map((input) => ({ name: /^[a-zA-Z_][a-zA-Z0-9_]*$/u.test(input.name) ? input.name : "[dynamic field]", type: input.type })),
        })),
        captchaImages: [...document.images].map((image) => image.getAttribute("src")).filter((src) => /captcha/iu.test(src || "")).map((src) => src.split("?")[0]),
        inputIds: [...document.querySelectorAll("input[id]")].map((input) => input.id).filter((id) => /^[a-zA-Z_][a-zA-Z0-9_-]*$/u.test(id)),
        scriptSources: [...document.scripts].map((script) => script.getAttribute("src")).filter(Boolean),
      };
    });
    const { html, responseCookies, ...metadata } = response;
    return { ...metadata, ...features };
  }
  const publicPage = await inspect(publicResponse);
  const authenticatedPage = await inspect(authenticatedResponse);
  const loginPage = await inspect(loginResponse);
  const previous = JSON.parse(await fs.readFile(config.eventStatePath, "utf8"));
  const previousIds = Object.keys(previous.events || {}).sort();
  const currentIds = [...authenticatedPage.eventIds].sort();
  const report = {
    testedAt: new Date().toISOString(),
    method: "Node fetch + saved session cookies; raw HTML inspected offline with JavaScript and network disabled",
    publicPage,
    authenticatedPage,
    loginPage,
    captcha,
    previousWatcher: { checkedAt: previous.checkedAt, authStatus: previous.authStatus, eventCount: previousIds.length },
    eventIdsMatchPreviousWatcher: JSON.stringify(previousIds) === JSON.stringify(currentIds),
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
