import { Writable } from "stream";
import { createLogger } from "../../utils/logger";

/** Runs the app's real logger config against an in-memory stream and checks what gets written. */
const lines: string[] = [];
const sink = new Writable({
    write(chunk, _enc, cb) { lines.push(chunk.toString()); cb(); },
});
const log = createLogger(sink);

let failures = 0;
const check = (ok: boolean, name: string) => {
    console.log(`${ok ? "✓" : "✗"} ${name}`);
    if (!ok) failures++;
};

log.info({ threadId: "t-1", count: 3 }, "metadata");
log.info({ payload: { resumeText: "SECRET RESUME TEXT", email: "jane@example.com", phone: "555-0100" } }, "pii");
log.info({ headers: { "x-rapidapi-key": "KEY123", authorization: "Bearer tok" } }, "headers");

const long = Object.assign(new Error("x".repeat(5000)), { status: 429 });
log.error({ err: long }, "boom");
log.error({ err: "plain string failure" }, "non-error");

const out = lines.join("");

check(out.includes('"threadId":"t-1"') && out.includes('"count":3'), "metadata is logged");
check(!out.includes("SECRET RESUME TEXT"), "resumeText is redacted");
check(!out.includes("jane@example.com"), "email is redacted");
check(!out.includes("555-0100"), "phone is redacted");
check(!out.includes("KEY123") && !out.includes("Bearer tok"), "API key and auth header are redacted");
check(out.includes("[REDACTED]"), "redaction marker present");
check(out.includes("[truncated]") && !out.includes("x".repeat(600)), "long error messages are truncated");
check(out.includes('"status":429'), "error status is kept");
check(out.includes("plain string failure"), "non-Error values are logged safely");
check(lines.every((l) => { try { JSON.parse(l); return true; } catch { return false; } }), "every line is valid JSON");

if (failures) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
}
console.log("\n✅ Logger redaction verified");
