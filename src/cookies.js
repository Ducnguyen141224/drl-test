const HOST_DOMAIN = ".doantn.iuh.edu.vn";

function parseSetCookie(line) {
  const parts = line.split(";");
  const [pair, ...attributes] = parts;
  const index = pair.indexOf("=");
  if (index < 0) return null;
  const cookie = {
    name: pair.slice(0, index).trim(),
    value: pair.slice(index + 1).trim(),
    domain: HOST_DOMAIN,
    path: "/",
    expires: -1,
    httpOnly: false,
    secure: false,
    sameSite: "Lax",
  };
  for (const attribute of attributes) {
    const [rawKey, ...rest] = attribute.split("=");
    const key = rawKey.trim().toLowerCase();
    const value = rest.join("=").trim();
    if (key === "path" && value) cookie.path = value;
    else if (key === "domain" && value) cookie.domain = value.startsWith(".") ? value : `.${value}`;
    else if (key === "expires") {
      const time = Date.parse(value);
      if (Number.isFinite(time)) cookie.expires = Math.floor(time / 1000);
    } else if (key === "max-age") {
      const seconds = Number(value);
      if (Number.isFinite(seconds)) cookie.expires = Math.floor(Date.now() / 1000) + seconds;
    } else if (key === "httponly") cookie.httpOnly = true;
    else if (key === "secure") cookie.secure = true;
    else if (key === "samesite" && value) {
      const normalized = value.toLowerCase();
      cookie.sameSite = normalized === "strict" ? "Strict" : normalized === "none" ? "None" : "Lax";
    }
  }
  return cookie;
}

export class CookieJar {
  constructor(cookies = []) {
    this.cookies = new Map(cookies.map((cookie) => [cookie.name, cookie]));
  }

  absorb(response) {
    const lines = typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
    for (const line of lines) {
      const cookie = parseSetCookie(line);
      if (!cookie) continue;
      if (cookie.expires !== -1 && cookie.expires * 1000 < Date.now()) {
        this.cookies.delete(cookie.name);
      } else {
        this.cookies.set(cookie.name, cookie);
      }
    }
    return this;
  }

  header() {
    return [...this.cookies.values()].map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
  }

  isEmpty() {
    return this.cookies.size === 0;
  }

  toStorageState() {
    const now = Math.floor(Date.now() / 1000);
    return {
      cookies: [...this.cookies.values()].filter(
        (cookie) => cookie.expires === -1 || cookie.expires > now,
      ),
      origins: [],
    };
  }
}
