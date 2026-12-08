import fs from "node:fs/promises";
import path from "node:path";
import { CookieJar } from "./cookies.js";
import { config } from "./config.js";
import { createTelegramClient } from "./telegram-api.js";
import { solveCaptcha } from "./iuh-captcha.js";
import { writeJson } from "./storage.js";

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MESSAGES = {
  captchaWrong: "Mã xác nhận không đúng",
  badCredentials: "MSSV hoặc mật khẩu không đúng",
  csrfExpired: "Phiên làm việc đã hết hạn",
  locked: "quá nhiều lần",
  lockedDetail: "Bạn đã đăng nhập sai quá nhiều lần",
};

function loginOrigin() {
  return new URL(config.url).origin;
}

function baseHeaders(referer) {
  return {
    "user-agent": USER_AGENT,
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "vi-VN,vi;q=0.9,en;q=0.8",
    ...(referer ? { referer } : {}),
  };
}

function classify(body) {
  const text = String(body || "");
  if (text.includes(MESSAGES.locked) || text.includes(MESSAGES.lockedDetail)) return "locked";
  if (text.includes(MESSAGES.captchaWrong)) return "captcha_wrong";
  if (text.includes(MESSAGES.badCredentials)) return "bad_credentials";
  if (text.includes(MESSAGES.csrfExpired)) return "csrf_expired";
  return "unknown";
}

async function readJsonQuiet(file, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

async function extractCsrf(html) {
  const match = html.match(/name="csrf"\s+value="([^"]+)"/u);
  if (!match) throw new Error("Không tìm thấy mã CSRF trên trang đăng nhập IUH.");
  return match[1];
}

async function fetchText(url, jar, options = {}) {
  const response = await fetch(url, {
    method: "GET",
    headers: { ...baseHeaders(options.referer), cookie: jar.header() },
    redirect: "follow",
    signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
  });
  jar.absorb(response);
  const body = await response.text();
  return { response, body };
}

async function fetchCaptcha(origin, jar) {
  const response = await fetch(`${origin}/captcha/captcha.php`, {
    headers: { ...baseHeaders(`${origin}/login.html`), cookie: jar.header() },
    signal: AbortSignal.timeout(30_000),
  });
  jar.absorb(response);
  if (!response.ok) throw new Error(`Không tải được ảnh CAPTCHA (HTTP ${response.status}).`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 100) throw new Error("Ảnh CAPTCHA rỗng.");
  return buffer;
}

async function verifySession(origin, jar) {
  const { body } = await fetchText(config.url, jar, { referer: `${origin}/login.html` });
  return body.includes("tblDoanvien");
}

export async function readLoginCooldown() {
  const state = await readJsonQuiet(config.loginStatePath, {});
  const until = state?.lockedUntil ? Date.parse(state.lockedUntil) : 0;
  if (Number.isFinite(until) && until > Date.now()) {
    return { lockedUntil: state.lockedUntil, remainingMs: until - Date.now() };
  }
  return null;
}

async function saveLoginState(patch) {
  const previous = await readJsonQuiet(config.loginStatePath, {});
  await writeJson(config.loginStatePath, { ...previous, ...patch, updatedAt: new Date().toISOString() });
}

async function notifyAdmin(text) {
  if (!config.telegramBotToken || !config.telegramChatId) return;
  const telegram = createTelegramClient(config.telegramBotToken);
  await telegram("sendMessage", {
    chat_id: String(config.telegramChatId),
    text,
    disable_web_page_preview: true,
  }).catch(() => {});
}

/**
 * Thực hiện một lần đăng nhập IUH tự động: lấy CSRF -> lấy CAPTCHA -> giải -> POST -> lưu phiên.
 * Trả về { ok: true } khi đã ghi file session, ném lỗi có .code khi thất bại.
 */
export async function autoLoginOnce({ solver } = {}) {
  const origin = loginOrigin();
  if (!config.iuhMssv || !config.iuhPassword) {
    const error = new Error("Thiếu IUH_MSSV hoặc IUH_PASSWORD trong .env.");
    error.code = "MISSING_CREDENTIALS";
    throw error;
  }

  const cooldown = await readLoginCooldown();
  if (cooldown) {
    const error = new Error(
      `IUH đang tạm khóa đăng nhập, còn ${Math.ceil(cooldown.remainingMs / 60_000)} phút.`,
    );
    error.code = "LOCKED";
    error.lockedUntil = cooldown.lockedUntil;
    throw error;
  }

  const jar = new CookieJar();
  const maxAttempts = Math.max(1, config.loginMaxAttempts);
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const { body: loginPage } = await fetchText(`${origin}/login.html`, jar);
      const csrf = await extractCsrf(loginPage);
      const captchaImage = await fetchCaptcha(origin, jar);

      const code = await (solver
        ? solver(captchaImage)
        : solveCaptcha(captchaImage, {
          provider: config.captchaProvider,
          apiKey: config.captchaApiKey,
          baseUrl: config.captchaApiBase,
          timeoutMs: config.captchaTimeoutMs,
          telegramBotToken: config.telegramBotToken,
          telegramChatId: config.telegramChatId,
          requestPath: config.captchaRequestPath,
          answerPath: config.captchaAnswerPath,
        }));

      const form = new URLSearchParams({
        csrf,
        mssv: config.iuhMssv,
        password: config.iuhPassword,
        security_code: code,
        btLogin: "",
      });
      const response = await fetch(`${origin}/login.html`, {
        method: "POST",
        headers: {
          ...baseHeaders(`${origin}/login.html`),
          origin,
          "content-type": "application/x-www-form-urlencoded",
          cookie: jar.header(),
        },
        body: form.toString(),
        redirect: "follow",
        signal: AbortSignal.timeout(45_000),
      });
      jar.absorb(response);
      const outcome = classify(await response.text());

      if (outcome === "captcha_wrong") {
        lastError = new Error(`CAPTCHA "${code}" bị IUH từ chối (lần ${attempt}/${maxAttempts}).`);
        lastError.code = "CAPTCHA_WRONG";
        continue;
      }
      if (outcome === "csrf_expired") {
        lastError = new Error("CSRF hết hạn, thử lại với mã mới.");
        lastError.code = "CSRF_EXPIRED";
        continue;
      }
      if (outcome === "bad_credentials") {
        const error = new Error("IUH báo sai MSSV hoặc mật khẩu. Kiểm tra IUH_MSSV/IUH_PASSWORD trong .env.");
        error.code = "BAD_CREDENTIALS";
        error.fatal = true;
        throw error;
      }
      if (outcome === "locked") {
        const until = new Date(Date.now() + config.loginLockoutMinutes * 60_000).toISOString();
        await saveLoginState({ lockedUntil: until, lastCode: code, lastOutcome: outcome });
        const error = new Error(
          `IUH khóa đăng nhập ${config.loginLockoutMinutes} phút vì sai quá nhiều lần.`,
        );
        error.code = "LOCKED";
        error.lockedUntil = until;
        throw error;
      }

      if (!(await verifySession(origin, jar))) {
        lastError = new Error("Đăng nhập không lỗi nhưng chưa thấy bảng hoạt động; thử lại.");
        lastError.code = "VERIFY_FAILED";
        continue;
      }

      await fs.mkdir(path.dirname(config.authStatePath), { recursive: true });
      await writeJson(config.authStatePath, jar.toStorageState());
      await saveLoginState({
        lockedUntil: null,
        lastSuccessAt: new Date().toISOString(),
        lastOutcome: "ok",
        attempts: attempt,
      });
      return { ok: true, attempts: attempt };
    } catch (error) {
      if (error.fatal || error.code === "LOCKED") throw error;
      lastError = error;
      if (error.code && !["CAPTCHA_WRONG", "CSRF_EXPIRED", "VERIFY_FAILED"].includes(error.code)) throw error;
    }
  }

  await saveLoginState({ lastFailureAt: new Date().toISOString(), lastOutcome: lastError?.code || "unknown" });
  const error = new Error(lastError?.message || "Đăng nhập IUH tự động thất bại.");
  error.code = lastError?.code || "LOGIN_FAILED";
  throw error;
}

if (process.argv[1] && process.argv[1].endsWith("iuh-login.js")) {
  autoLoginOnce()
    .then(() => {
      console.log("Đăng nhập IUH tự động thành công, đã lưu phiên.");
    })
    .catch((error) => {
      console.error(`Đăng nhập IUH tự động thất bại: ${error.message}`);
      process.exitCode = error.code === "LOCKED" ? 4 : 1;
    });
}
