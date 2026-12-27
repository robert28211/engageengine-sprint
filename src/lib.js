// Small helpers every other file uses: JSON responses, redirects, ids, key comparison.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.

export var __defProp = Object.defineProperty;
export var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
export function genId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}
__name(genId, "genId");
export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...extra }
  });
}
__name(json, "json");
export function redirect(location) {
  return new Response(null, { status: 302, headers: { Location: location } });
}
__name(redirect, "redirect");
// 2026-10-19 kill-switch: every shared key may have an _AARON twin. Robbie's key and
// Aaron's key are both valid; deleting the _AARON secret revokes Aaron alone.
export function keyOk(given, primary, ...twins) {
  return !!given && ((!!primary && given === primary) || twins.some((t) => !!t && given === t));
}
