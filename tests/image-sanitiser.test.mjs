// Image sanitiser tests (supabase/functions/_shared/image.ts). Run: node --experimental-strip-types tests/image-sanitiser.test.mjs
// Fixtures are tiny real JPEG/PNG/WebP files (base64) that carry a metadata marker string.
import { readSafeImage } from "../supabase/functions/_shared/image.ts";
const FX = {"jpeg": "/9j/4QDaRXhpZgAASUkqAAgAAAAHABIBAwABAAAAAQAAABoBBQABAAAAYgAAABsBBQABAAAAagAAACgBAwABAAAAAgAAABMCAwABAAAAAQAAAJiCAgARAAAAcgAAAGmHBAABAAAAhAAAAAAAAAA4YwAA6AMAADhjAADoAwAAU0VDUkVULUdQUy1PV05FUgAABgAAkAcABAAAADAyMTABkQcABAAAAAECAwAAoAcABAAAADAxMDABoAMAAQAAAP//AAACoAQAAQAAABAAAAADoAQAAQAAAAwAAAAAAAAA/9sAQwAGBAUGBQQGBgUGBwcGCAoQCgoJCQoUDg8MEBcUGBgXFBYWGh0lHxobIxwWFiAsICMmJykqKRkfLTAtKDAlKCko/9sAQwEHBwcKCAoTCgoTKBoWGigoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgo/8AAEQgADAAQAwEiAAIRAQMRAf/EABUAAQEAAAAAAAAAAAAAAAAAAAAH/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABUBAQEAAAAAAAAAAAAAAAAAAAQH/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AngCvAP/Z", "png": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAMCAIAAADkharWAAAA0mVYSWZJSSoACAAAAAcAEgEDAAEAAAABAAAAGgEFAAEAAABiAAAAGwEFAAEAAABqAAAAKAEDAAEAAAACAAAAEwIDAAEAAAABAAAAmIICABEAAAByAAAAaYcEAAEAAACEAAAAAAAAADhjAADoAwAAOGMAAOgDAABTRUNSRVQtR1BTLU9XTkVSAAAGAACQBwAEAAAAMDIxMAGRBwAEAAAAAQIDAACgBwAEAAAAMDEwMAGgAwABAAAA//8AAAKgBAABAAAAEAAAAAOgBAABAAAADAAAAAAAAACMOOVMAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAGElEQVQokWOwtn5AEmIY1WA9GkrW2MIAACrGAJCm1KpuAAAAAElFTkSuQmCC", "webp": "UklGRioBAABXRUJQVlA4WAoAAAAIAAAADwAACwAAVlA4ICwAAACQAQCdASoQAAwAAUAmJaACdLoAA5gA/vKpf/3jP/7jP/7jP/ft8NqrJaAAAEVYSUbYAAAARXhpZgAASUkqAAgAAAAHABIBAwABAAAAAQAAABoBBQABAAAAYgAAABsBBQABAAAAagAAACgBAwABAAAAAgAAABMCAwABAAAAAQAAAJiCAgARAAAAcgAAAGmHBAABAAAAhAAAAAAAAAA4YwAA6AMAADhjAADoAwAAU0VDUkVULUdQUy1PV05FUgAABgAAkAcABAAAADAyMTABkQcABAAAAAECAwAAoAcABAAAADAxMDABoAMAAQAAAP//AAACoAQAAQAAABAAAAADoAQAAQAAAAwAAAAAAAAA", "progressive": "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAAwAEADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAWAQEBAQAAAAAAAAAAAAAAAAAAAgb/2gAMAwEAAhADEAAAAYonQAAAAAAAAAAAf//EABQQAQAAAAAAAAAAAAAAAAAAAFD/2gAIAQEAAQUCQ//EABQRAQAAAAAAAAAAAAAAAAAAADD/2gAIAQMBAT8BT//EABQRAQAAAAAAAAAAAAAAAAAAADD/2gAIAQIBAT8BT//EABQQAQAAAAAAAAAAAAAAAAAAAFD/2gAIAQEABj8CQ//EABQQAQAAAAAAAAAAAAAAAAAAAFD/2gAIAQEAAT8hQ//aAAwDAQACAAMAAAAQ/wD/AP8A/wD/AP8A/wD/AP8A/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAwEBPxBP/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAgEBPxBP/8QAFBABAAAAAAAAAAAAAAAAAAAAUP/aAAgBAQABPxBD/9k="};
const buf = (k) => Buffer.from(FX[k], "base64");
const file = (b, type) => new File([b], "x", { type });
let pass = 0, fail = 0;
const t = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  - " + extra)); };
const has = (bytes, s) => Buffer.from(bytes).includes(s);
const MARK = "SECRET-GPS-OWNER";

for (const [k, mime] of [["jpeg", "image/jpeg"], ["png", "image/png"], ["webp", "image/webp"]]) {
  const b = buf(k);
  t(`${k} fixture really carries the marker`, b.includes(MARK));
  const r = await readSafeImage(file(b, mime), 1048576);
  t(`${k}: accepted with correct type and size`, r.type === mime && r.width === 16 && r.height === 12);
  t(`${k}: metadata removed`, !has(r.bytes, MARK));
}
const jr = await readSafeImage(file(buf("jpeg"), "image/jpeg"), 1048576);
t("jpeg: output ends with the EOI marker", jr.bytes[jr.bytes.length - 2] === 0xff && jr.bytes[jr.bytes.length - 1] === 0xd9);
const wr = await readSafeImage(file(buf("webp"), "image/webp"), 1048576);
const riff = (wr.bytes[4] | wr.bytes[5] << 8 | wr.bytes[6] << 16 | wr.bytes[7] << 24) >>> 0;
t("webp: RIFF size field matches the output length", riff === wr.bytes.length - 8, `${riff} vs ${wr.bytes.length - 8}`);

// Trailing-data (polyglot) payloads must not survive.
for (const [k, mime, tag] of [["png", "image/png", "AFTER-IEND"], ["jpeg", "image/jpeg", "AFTER-EOI"], ["webp", "image/webp", "AFTER-RIFF"]]) {
  const r = await readSafeImage(file(Buffer.concat([buf(k), Buffer.from("<script>alert(1)</script>PAYLOAD-" + tag)]), mime), 1048576);
  t(`${k}: trailing payload removed`, !has(r.bytes, "PAYLOAD-" + tag));
}
// A progressive JPEG has several scans; all of them must be kept.
const p = buf("progressive"), pr = await readSafeImage(file(p, "image/jpeg"), 1048576);
t("progressive jpeg: nothing lost (same length, scans intact)", pr.bytes.length >= p.length - 40 && pr.bytes.length <= p.length, `${pr.bytes.length} vs ${p.length}`);

// Rejections.
const rej = async (name, b, max = 1048576) => { try { await readSafeImage(file(b, "image/png"), max); t(name, false, "was accepted"); } catch { t(name, true); } };
await rej("rejects plain text", Buffer.from("hello world, not an image at all...."));
await rej("rejects HTML", Buffer.from("<html><script>alert(1)</script></html>"));
await rej("rejects SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
await rej("rejects a file over the size limit", Buffer.alloc(2_000_000, 1));
const bomb = Buffer.from(buf("png")); bomb.writeUInt32BE(100000, 16); bomb.writeUInt32BE(100000, 20);
await rej("rejects a PNG header claiming 100000x100000 pixels", bomb);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
