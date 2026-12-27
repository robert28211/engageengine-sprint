// Sign-in: the password login, the signed session cookies, and the shared-secret check used by internal callers.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { __name, json } from "./lib.js";

export async function makeToken(secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("ee-sprint-session"));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}
__name(makeToken, "makeToken");
export async function isValidToken(secret, token) {
  try {
    const expected = await makeToken(secret);
    return token === expected;
  } catch {
    return false;
  }
}
__name(isValidToken, "isValidToken");
export function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  const match = header.split(";").map((s) => s.trim()).find((s) => s.startsWith(name + "="));
  return match ? match.slice(name.length + 1) : null;
}
__name(getCookie, "getCookie");
// 2026-11-10 one front door: expiring signed sessions + the shared ee_sso cookie
// (hub, Sprint Tracker, Command Center on .engageengine.ai). Replaces the old static
// "session" token, which never expired and had no Secure flag.
export async function ssoSign(env, msg) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SSO_SIGNING_KEY || ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(ssoSign, "ssoSign");
export async function ssoIssue(env) {
  const exp = Date.now() + 30 * 864e5;
  return exp + "." + await ssoSign(env, "ee-sso:" + exp);
}
__name(ssoIssue, "ssoIssue");
export async function ssoValid(env, tok) {
  if (!env.SSO_SIGNING_KEY || !tok) return false;
  const i = tok.lastIndexOf(".");
  if (i < 1) return false;
  const exp = tok.slice(0, i), sig = tok.slice(i + 1);
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  return sig === await ssoSign(env, "ee-sso:" + exp);
}
__name(ssoValid, "ssoValid");
export async function authMiddleware(request, env) {
  try {
    if (await ssoValid(env, getCookie(request, "ee_sso"))) return true;
    if (await ssoValid(env, getCookie(request, "session"))) return true;
  } catch {
  }
  return false;
}
__name(authMiddleware, "authMiddleware");
export async function handleLogin(request, env) {
  const body = await request.json().catch(() => ({}));
  if (!env.APP_PASSWORD || body.password !== env.APP_PASSWORD) {
    return json({ error: "Incorrect password" }, 401);
  }
  const token = await ssoIssue(env);
  const host = new URL(request.url).hostname;
  const dom = host.endsWith("engageengine.ai") ? "; Domain=.engageengine.ai" : "";
  const h = new Headers({ "Content-Type": "application/json" });
  h.append("Set-Cookie", `session=${token}; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000; Path=/`);
  h.append("Set-Cookie", `ee_sso=${token}; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000; Path=/${dom}`);
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: h });
}
__name(handleLogin, "handleLogin");
export function internalSecretOk(request, env) {
  const sec = request.headers.get("X-Internal-Secret");
  return !!sec && [env.INTERNAL_AUDIT_SECRET, env.ROSTER_READ_SECRET, env.SESSION_LOG_SECRET].some((s) => s && sec === s);
}
__name(internalSecretOk, "internalSecretOk");
