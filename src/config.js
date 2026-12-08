import path from "node:path";
import "dotenv/config";

function boolEnv(name, fallback) {
  const value = process.env[name];
  if (value == null || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function numberEnv(name, fallback) {
  const value = Number(process.env[name] || fallback);
  return Number.isFinite(value) ? value : fallback;
}

export const config = {
  url:
    process.env.IUH_URL ||
    "https://doantn.iuh.edu.vn/doanvien.html@211@Tra-cuu",
  authStatePath: path.resolve(
    process.env.IUH_AUTH_STATE || ".auth/iuh-storage-state.json",
  ),
  eventStatePath: path.resolve(
    process.env.EVENT_STATE_FILE || "data/events-state.json",
  ),
  subscriberStatePath: path.resolve(
    process.env.TELEGRAM_SUBSCRIBERS_FILE || "data/subscribers.json",
  ),
  executablePath: process.env.CHROME_EXECUTABLE_PATH || "",
  pollIntervalMs: Math.max(60, numberEnv("POLL_INTERVAL_SECONDS", 60)) * 1000,
  headless: boolEnv("HEADLESS", true),
  notifyOnFirstRun: boolEnv("NOTIFY_ON_FIRST_RUN", false),
  notifyOnReopen: boolEnv("NOTIFY_ON_REOPEN", true),
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || "",
  telegramChatId: process.env.TELEGRAM_CHAT_ID || "",
  discordWebhookUrl: process.env.DISCORD_WEBHOOK_URL || "",

  // Đăng nhập tự động (tài khoản cổng sinh viên)
  iuhMssv: (process.env.IUH_MSSV || "").trim(),
  iuhPassword: process.env.IUH_PASSWORD || "",
  autoLogin: boolEnv("AUTO_LOGIN", true),
  loginMaxAttempts: Math.min(3, Math.max(1, numberEnv("LOGIN_MAX_ATTEMPTS", 2))),
  loginLockoutMinutes: Math.max(5, numberEnv("LOGIN_LOCKOUT_MINUTES", 15)),
  loginStatePath: path.resolve(process.env.LOGIN_STATE_FILE || "data/iuh-login-state.json"),

  // Giải CAPTCHA: "telegram" (chủ bot đọc hộ, miễn phí) hoặc "2captcha" (tự động, trả phí)
  captchaProvider: (process.env.CAPTCHA_PROVIDER || "telegram").trim(),
  captchaApiKey: (process.env.CAPTCHA_API_KEY || "").trim(),
  captchaApiBase: (process.env.CAPTCHA_API_BASE || "https://2captcha.com").replace(/\/+$/u, ""),
  captchaTimeoutMs: Math.max(60, numberEnv("CAPTCHA_TIMEOUT_SECONDS", 300)) * 1000,
  captchaRequestPath: path.resolve(process.env.CAPTCHA_REQUEST_FILE || "data/captcha-request.json"),
  captchaAnswerPath: path.resolve(process.env.CAPTCHA_ANSWER_FILE || "data/captcha-answer.json"),
};
