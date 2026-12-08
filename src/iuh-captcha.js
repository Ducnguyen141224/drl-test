import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs/promises";
import { createTelegramClient } from "./telegram-api.js";

const CAPTCHA_PATTERN = /^[a-z0-9]{5}$/u;

export function normalizeCaptchaAnswer(value) {
  const cleaned = String(value || "").toLowerCase().replace(/[^a-z0-9]/gu, "");
  return CAPTCHA_PATTERN.test(cleaned) ? cleaned : null;
}

async function readJsonQuiet(file) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return null;
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temporary, file);
}

/**
 * Gửi ảnh CAPTCHA sang Telegram cho chủ bot tự đọc rồi trả lời.
 * Tiến trình trả lời Telegram (telegram-bot.js) bắt tin nhắn 5 ký tự và ghi file đáp án.
 */
async function solveWithTelegram(image, options) {
  const { telegramBotToken, telegramChatId, requestPath, answerPath, timeoutMs } = options;
  if (!telegramBotToken || !telegramChatId) {
    throw new Error("Thiếu TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID nên không thể nhờ đọc CAPTCHA qua Telegram.");
  }

  const id = crypto.randomUUID();
  await fs.mkdir(path.dirname(requestPath), { recursive: true });
  await fs.rm(answerPath, { force: true }).catch(() => {});
  await writeJson(requestPath, {
    id,
    requestedAt: new Date().toISOString(),
    chatId: String(telegramChatId),
    expiresAt: new Date(Date.now() + timeoutMs).toISOString(),
  });

  const telegram = createTelegramClient(telegramBotToken);
  const form = new FormData();
  form.append("chat_id", String(telegramChatId));
  form.append("caption", [
    "🔐 CAPTCHA đăng nhập IUH",
    "",
    "Nhập 5 ký tự trong ảnh (chỉ chữ thường và số), gửi lại đây là bot đăng nhập ngay.",
    "Cần đúng ngay lần đầu: IUH khóa 15 phút sau vài lần sai.",
    `Hết hạn sau ${Math.round(timeoutMs / 60_000)} phút.`,
  ].join("\n"));
  form.append("photo", new Blob([image], { type: "image/jpeg" }), "captcha.jpg");

  const response = await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendPhoto`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok !== true) {
    await fs.rm(requestPath, { force: true }).catch(() => {});
    throw new Error(`Không gửi được ảnh CAPTCHA qua Telegram (HTTP ${response.status}).`);
  }

  const deadline = Date.now() + timeoutMs;
  let answered = false;
  try {
    while (Date.now() < deadline) {
      const answer = await readJsonQuiet(answerPath);
      if (answer?.id === id) {
        const code = normalizeCaptchaAnswer(answer.code);
        if (code) {
          answered = true;
          return code;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error("Hết thời gian chờ nhập CAPTCHA trên Telegram.");
  } finally {
    await fs.rm(requestPath, { force: true }).catch(() => {});
    await fs.rm(answerPath, { force: true }).catch(() => {});
    if (!answered) {
      await telegram("sendMessage", {
        chat_id: String(telegramChatId),
        text: "— Đã hết hạn nhập CAPTCHA, lần sau bot sẽ gửi lại ảnh mới. —",
      }).catch(() => {});
    }
  }
}

/**
 * Dịch vụ giải CAPTCHA trả phí (API tương thích 2Captcha).
 * Độ chính xác thực tế 90–95%, đủ để gần như không bị khóa 15 phút.
 */
async function solveWith2Captcha(image, options) {
  const { apiKey, baseUrl, timeoutMs } = options;
  if (!apiKey) throw new Error("Chưa cấu hình CAPTCHA_API_KEY cho dịch vụ giải CAPTCHA.");

  const submitBody = new URLSearchParams({
    key: apiKey,
    method: "base64",
    body: image.toString("base64"),
    json: "1",
    language: "1",
  });
  const submit = await fetch(`${baseUrl}/in.php`, {
    method: "POST",
    body: submitBody,
    signal: AbortSignal.timeout(60_000),
  }).then((response) => response.json()).catch(() => null);
  if (!submit || submit.status !== 1) {
    throw new Error(`Dịch vụ giải CAPTCHA từ chối ảnh: ${submit?.request || "không rõ lỗi"}.`);
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const query = new URLSearchParams({
      key: apiKey,
      action: "get",
      id: String(submit.request),
      json: "1",
    });
    const result = await fetch(`${baseUrl}/res.php?${query}`, {
      signal: AbortSignal.timeout(30_000),
    }).then((response) => response.json()).catch(() => null);
    if (result?.status === 1) {
      const code = normalizeCaptchaAnswer(result.request);
      if (!code) throw new Error("Dịch vụ trả về chuỗi không hợp lệ.");
      return code;
    }
    if (result?.request && result.request !== "CAPCHA_NOT_READY") {
      throw new Error(`Dịch vụ giải CAPTCHA báo lỗi: ${result.request}.`);
    }
  }
  throw new Error("Hết thời gian chờ dịch vụ giải CAPTCHA.");
}

export async function solveCaptcha(image, options) {
  const provider = (options.provider || "").toLowerCase();
  if (provider === "telegram") return solveWithTelegram(image, options);
  if (provider === "2captcha" || provider === "anticaptcha" || provider === "capmonster") {
    return solveWith2Captcha(image, options);
  }
  throw new Error(
    `CAPTCHA_PROVIDER không hợp lệ: "${options.provider}". Chọn "telegram" hoặc "2captcha".`,
  );
}
