/* REPORTpro — Service Worker: עבודה במצב לא מקוון (שטח בלי קליטה)
   - קבצי האפליקציה: "עותק שמור קודם" — נפתחים מיד מהמכשיר, ובמקביל נבדקת הרשת ברקע.
     אם יש גרסה חדשה היא נשמרת, והאפליקציה מציעה לעבור אליה (אחרת — בפתיחה הבאה).
   - גופנים וספריות ה-PDF (html2canvas, jsPDF): "מטמון קודם" — כך גם ייצוא PDF עובד בלי חיבור.
   הנתונים עצמם (דוחות/תמונות) נשמרים ב-IndexedDB ואינם עוברים דרך כאן.
   אין צורך להעלות את CACHE בעדכון רגיל; העלאה מוחקת גם את הגופנים וספריות ה-PDF השמורים. */
const CACHE = "reportpro-v1";
const SHELL = ["./", "./index.html", "./REPORTpro.html"];
const LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
];
const CACHE_FIRST_HOSTS = /(^|\.)(fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com)$/;

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })));
    // ספריות ה-PDF נטענות מראש כדי שייצוא יעבוד גם בפעם הראשונה בלי חיבור
    for (const u of LIBS) { try { if (await c.match(u)) continue; await c.add(new Request(u, { mode: "cors" })); } catch (_) {} }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

function putInCache(req, res) {
  if (res && (res.ok || res.type === "opaque")) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
  }
  return res;
}

// בדיקת גרסה ברקע. דף האפליקציה נשמר רק אם הגיע שלם — כדי שתשובה קטועה או דף של רשת Wi-Fi ציבורית לא יחליפו אותו
async function refresh(key) {
  const res = await fetch(key, { cache: "no-cache" });
  if (!res.ok || res.redirected) return res;
  if (key.endsWith("/REPORTpro.html")) {
    const html = await res.clone().text();
    const m = /APP_VERSION="([\d.]+)"/.exec(html);
    if (!m || !html.trimEnd().endsWith("</html>")) return res;
    await (await caches.open(CACHE)).put(key, res.clone());
    for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) c.postMessage({ type: "app-version", version: m[1] });
  } else await (await caches.open(CACHE)).put(key, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    const key = url.origin + url.pathname; // בלי פרמטרים, כדי שלא יצטברו עותקים
    const net = refresh(key);
    e.waitUntil(net.catch(() => {}));
    e.respondWith((async () => {
      const hit = await caches.match(key);
      if (hit) return hit;
      try { return await net; }
      catch (_) { return (req.mode === "navigate" && await caches.match("./REPORTpro.html")) || Response.error(); }
    })());
    return;
  }

  if (CACHE_FIRST_HOSTS.test(url.hostname)) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      const net = fetch(req).then((res) => putInCache(req, res)).catch(() => hit || Response.error());
      return hit || net;
    })());
  }
});
