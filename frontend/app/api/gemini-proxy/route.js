import crypto from "crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const preferredRegion = "iad1";

const GOOGLE_ENDPOINT_ALLOWLIST_RE =
  /^https:\/\/(?:generativelanguage|(?:[a-z0-9-]+-)?aiplatform)\.googleapis\.com\//i;

function isAuthorizedProxySecret(req, expectedSecret) {
  const provided = String(req.headers.get("x-proxy-secret") || "").trim();
  if (!provided || !expectedSecret) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * HTTP Relay an toàn đặt tại vùng US-East (iad1) cho Render Singapore gọi Gemini API khi bị chặn vùng.
 */
export async function POST(request) {
  const expectedSecret = String(
    process.env.GEMINI_PROXY_SECRET || process.env.INTERNAL_SERVICE_SECRET || ""
  ).trim();

  if (!expectedSecret) {
    return NextResponse.json(
      {
        success: false,
        message: "GEMINI_PROXY_SECRET chưa được cấu hình trên máy chủ relay.",
      },
      { status: 503 }
    );
  }

  if (!isAuthorizedProxySecret(request, expectedSecret)) {
    return NextResponse.json(
      { success: false, message: "Truy cập relay không hợp lệ." },
      { status: 403 }
    );
  }

  let body = {};
  try {
    body = await request.json();
  } catch (_) {
    body = {};
  }

  const endpoint = String(body?.endpoint || "").trim();
  const method = String(body?.method || "POST").toUpperCase();
  const apiKey = String(body?.apiKey || "").trim();
  const payload = body?.payload;

  if (
    !GOOGLE_ENDPOINT_ALLOWLIST_RE.test(endpoint) ||
    !["GET", "POST"].includes(method) ||
    !apiKey
  ) {
    return NextResponse.json(
      { success: false, message: "Endpoint hoặc tham số relay Gemini không hợp lệ." },
      { status: 400 }
    );
  }

  try {
    const fetchOpts = {
      method,
      headers: { "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(24000),
    };
    if (method !== "GET" && payload !== undefined && payload !== null) {
      fetchOpts.headers["Content-Type"] = "application/json";
      fetchOpts.body = typeof payload === "string" ? payload : JSON.stringify(payload);
    }

    const upstream = await fetch(endpoint, fetchOpts);
    const data = await upstream.json().catch(() => null);
    return NextResponse.json(
      {
        ok: upstream.ok,
        status: upstream.status,
        region: process.env.VERCEL_REGION || "iad1",
        data,
      },
      { status: 200 }
    );
  } catch (err) {
    const isTimeout = err?.name === "AbortError" || err?.name === "TimeoutError";
    return NextResponse.json(
      {
        ok: false,
        status: isTimeout ? 504 : 502,
        message: "Không thể kết nối tới Google Gemini API từ relay.",
      },
      { status: isTimeout ? 504 : 502 }
    );
  }
}

