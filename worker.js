function stripTags(str) {
  return String(str || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function sanitizeSvgPath(d) {
  const s = String(d || "").trim();
  if (!s || s.length > 20000) return "";
  return /^[0-9eE.,\s+\-MmLlHhVvCcSsQqTtAaZz]+$/.test(s) ? s : "";
}

function sanitizeProfileHref(href) {
  const s = String(href || "").trim();
  return /^\/p\/[^"'<>\s]+$/.test(s) ? s : "";
}

function sanitizeEmblemUrl(src) {
  const s = String(src || "").trim();
  return /^https:\/\/assets\.playrevival\.co\/[^"'<>\s]+$/.test(s) ? s : "";
}

function withSecurityHeaders(response, isApi = false) {
  const headers = new Headers(response.headers);
  headers.delete("Access-Control-Allow-Origin");
  headers.delete("Access-Control-Allow-Methods");
  headers.delete("Access-Control-Allow-Headers");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (isApi) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function isAllowedOrigin(request, url, requireHeader = false) {
  const origin = request.headers.get("Origin");
  if (origin) return origin === url.origin;
  if (!requireHeader) return true;
  const referer = request.headers.get("Referer") || "";
  return referer.startsWith(`${url.origin}/`);
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return withSecurityHeaders(
    new Response(JSON.stringify(data), {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ...extraHeaders
      }
    }),
    true
  );
}

export function parseCardStatsHtml(html) {
  const usage = {
    totalPct: "—",
    totalCount: "—",
    top100Pct: "—",
    top100Count: "—",
    season: "",
    updated: ""
  };

  const usageMatch = html.match(/<section[^>]*aria-labelledby="usage"[\s\S]*?<\/section>/);
  if (usageMatch) {
    const uHtml = usageMatch[0];
    const dts = [...uHtml.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)];
    for (const m of dts) {
      const label = stripTags(m[1]);
      const ddHtml = m[2];
      const spans = [...ddHtml.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((s) => stripTags(s[1]));
      if (label.includes("Son 30 günde")) {
        usage.totalPct = spans[0] || stripTags(ddHtml);
        usage.totalCount = spans[1] || "";
      } else if (label.includes("ilk 100")) {
        usage.top100Pct = spans[0] || stripTags(ddHtml);
        usage.top100Count = spans[1] || "";
      } else if (label.toLowerCase().includes("sezon")) {
        usage.season = label;
        usage.updated = stripTags(ddHtml);
      }
    }
  }

  let market = {
    hasSales: false,
    message: "Son 90 günde bu kart pazarda satılmadı."
  };

  const marketMatch = html.match(/<section[^>]*aria-labelledby="market"[\s\S]*?<\/section>/);
  if (marketMatch) {
    const mHtml = marketMatch[0];
    const panelMatch = mHtml.match(/<div[^>]*class="[^"]*panel[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    const pMatches = [...mHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((p) => stripTags(p[1]));
    const panelText = panelMatch
      ? stripTags(panelMatch[1])
      : (pMatches.length > 1 ? pMatches[pMatches.length - 1] : "");

    if (!mHtml.includes("pazarda satılmadı")) {
      const capMatch = mHtml.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/);
      const capSpans = capMatch
        ? [...capMatch[1].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((s) => stripTags(s[1]))
        : [];
      const yMatch = mHtml.match(/<div[^>]*flex-col justify-between[^>]*>([\s\S]*?)<\/div>/);
      const ySpans = yMatch
        ? [...yMatch[1].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((s) => stripTags(s[1]))
        : [];
      const xMatches = [...mHtml.matchAll(/<div[^>]*justify-between[^>]*>([\s\S]*?)<\/div>/g)];
      const xLast = xMatches.length ? xMatches[xMatches.length - 1][1] : "";
      const xSpans = [...xLast.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((s) => stripTags(s[1]));

      const paths = [...mHtml.matchAll(/<path[^>]*\sd="([^"]+)"[^>]*>/g)].map((p) => sanitizeSvgPath(p[1]));
      const salesSummary = pMatches.find((t) => t.includes("toplam") && t.includes("satış")) || "";

      if (paths.length >= 2 && paths[0] && paths[1]) {
        market = {
          hasSales: true,
          latestPrice: capSpans[0] || "—",
          latestLabel: capSpans[1] || "",
          change7d: capSpans[2] || "",
          maxPrice: ySpans[0] || "",
          minPrice: ySpans[1] || "",
          startDate: xSpans[0] || "",
          endDate: xSpans[1] || "",
          salesSummary,
          areaPath: paths[0],
          linePath: paths[1]
        };
      } else if (panelText && (panelText.includes("satış var") || panelText.includes("medyan"))) {
        const dateMatch = panelText.match(/satış var:\s*([^,]+),/i);
        const priceMatch = panelText.match(/medyan\s+([\d.,]+)\s*altın/i);
        market = {
          hasSales: true,
          singleDay: true,
          latestPrice: priceMatch ? priceMatch[1] : "—",
          latestLabel: dateMatch ? `altın · ${dateMatch[1].trim()}` : "altın",
          salesSummary: panelText,
          message: panelText
        };
      } else if (panelText) {
        market.message = panelText;
      }
    } else if (panelText) {
      market.message = panelText;
    }
  }

  return { usage, market };
}

export function parseLeaderboardsHtml(html) {
  const pTags = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => stripTags(m[1]));
  const seasonMeta = pTags.find((t) => t.includes("Sezon") && t.includes("güncellendi")) || "";

  const tbodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/);
  const rows = [];
  if (tbodyMatch) {
    const trMatches = [...tbodyMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];
    for (const tr of trMatches) {
      const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((td) => td[1]);
      if (tds.length < 8) continue;

      const rank = stripTags(tds[0]);
      const change = stripTags(tds[1]);
      const emblem = sanitizeEmblemUrl((tds[2].match(/<img[^>]*src="([^"]+)"/) || [])[1] || "");
      const href = sanitizeProfileHref((tds[2].match(/href="([^"]+)"/) || [])[1] || "");
      const nameRaw = (tds[2].match(/<span[^>]*truncate[^>]*>([\s\S]*?)<\/span>/) || [])[1];
      const name = stripTags(nameRaw || tds[2]);
      const level = stripTags((tds[2].match(/Sv\.\s*\d+/) || [])[0] || "");
      const division = stripTags(tds[3]);
      const record = stripTags(tds[4]);
      const recNums = record.match(/\d+/g) || [];
      const w = recNums[0] || "0";
      const d = recNums[1] || "0";
      const l = recNums[2] || "0";
      const goals = stripTags(tds[5]);
      const formText = stripTags(tds[6]);
      const form = formText === "—" ? [] : (formText.match(/\b[GBM]\b/g) || []);
      const points = stripTags(tds[7]);

      if (!name) continue;
      rows.push({ rank, change, emblem, href, name, level, division, record, w, d, l, goals, form, points });
    }
  }

  const extraLists = [];
  const nlIdx = html.indexOf("Lig dışı listeler");
  if (nlIdx >= 0) {
    const nlHtml = html.slice(nlIdx);
    const secMatches = [...nlHtml.matchAll(/<section[^>]*class="[^"]*panel[^"]*"[^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>[\s\S]*?<ol[^>]*>([\s\S]*?)<\/ol>[\s\S]*?<\/section>/g)];
    for (const sec of secMatches) {
      const title = stripTags(sec[1]);
      const items = [];
      const liMatches = [...sec[2].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)];
      for (const li of liMatches) {
        const liHtml = li[1];
        const spans = [...liHtml.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((s) => stripTags(s[1]));
        const aMatch = liHtml.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
        const rank = spans[0] || "";
        const value = spans.length > 1 ? spans[spans.length - 1] : "";
        const href = aMatch ? sanitizeProfileHref(aMatch[1]) : "";
        const name = aMatch ? stripTags(aMatch[2]) : stripTags(liHtml);
        if (name) items.push({ rank, name, href, value });
      }
      if (title && items.length) {
        extraLists.push({ title, items });
      }
    }
  }

  return { seasonMeta, rows, extraLists };
}

export function buildRankMap(rows) {
  const map = {};
  for (const r of rows || []) {
    const n = Number(r.rank);
    if (r.name && Number.isFinite(n) && n > 0) {
      map[r.name] = n;
    }
  }
  return map;
}

export function applyLeaderboardDiff(rows, prevRanks) {
  if (!prevRanks || Object.keys(prevRanks).length === 0) return rows;
  for (const r of rows || []) {
    const newRank = Number(r.rank);
    const oldRank = Number(prevRanks[r.name]);
    if (Number.isFinite(oldRank) && oldRank > 0 && Number.isFinite(newRank) && newRank > 0) {
      const diff = oldRank - newRank;
      if (diff > 0) r.change = `▲ ${diff}`;
      else if (diff < 0) r.change = `▼ ${Math.abs(diff)}`;
      else r.change = "—";
    } else if (Number.isFinite(newRank) && newRank > 0) {
      r.change = "yeni";
    }
  }
  return rows;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (/^\/(\.git|\.env|\.assetsignore|worker\.js|wrangler\.jsonc)/i.test(url.pathname)) {
      return withSecurityHeaders(new Response("Not Found", { status: 404 }), false);
    }

    if (url.pathname === "/api/track-click") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Yöntem desteklenmiyor" }, 405);
      }
      if (!isAllowedOrigin(request, url, true)) {
        return jsonResponse({ error: "Yetkisiz erişim" }, 403);
      }
      const ctype = (request.headers.get("Content-Type") || "").toLowerCase();
      if (!ctype.includes("application/json")) {
        return jsonResponse({ error: "Geçersiz içerik tipi" }, 415);
      }

      let rawBody = "";
      try {
        rawBody = await request.text();
      } catch (_) {
        return jsonResponse({ error: "Geçersiz istek" }, 400);
      }
      if (rawBody.length > 256) {
        return jsonResponse({ error: "İstek boyutu çok büyük" }, 413);
      }

      let body = {};
      try {
        body = JSON.parse(rawBody);
      } catch (_) {
        return jsonResponse({ error: "Geçersiz JSON" }, 400);
      }

      const id = String(body.id || "").trim();
      if (!/^\d{4,12}$/.test(id)) {
        return jsonResponse({ error: "Geçersiz kart ID" }, 400);
      }

      if (!env.CLICKS_KV) {
        return jsonResponse({ ok: true, mode: "local" }, 200);
      }

      const ip = (request.headers.get("CF-Connecting-IP") || "unknown").replace(/[^a-fA-F0-9.:]/g, "");
      const rlKey = new Request(`https://cache.revival.local/rl/click/${encodeURIComponent(ip)}/${id}`, { method: "GET" });
      const rlHit = await caches.default.match(rlKey);
      if (rlHit) {
        return jsonResponse({ ok: true, mode: "deduped" }, 200);
      }

      try {
        const raw = await env.CLICKS_KV.get("click_stats_v1");
        const counts = raw ? JSON.parse(raw) : {};
        if (!Object.prototype.hasOwnProperty.call(counts, id) && Object.keys(counts).length >= 30000) {
          return jsonResponse({ error: "Depolama sınırı aşıldı" }, 429);
        }
        counts[id] = (Number(counts[id]) || 0) + 1;
        await env.CLICKS_KV.put("click_stats_v1", JSON.stringify(counts));
        ctx.waitUntil(
          Promise.all([
            caches.default.put(rlKey, new Response("1", { headers: { "Cache-Control": "public, max-age=600" } })),
            caches.default.delete(new Request("https://cache.revival.local/api/popular-players", { method: "GET" }))
          ])
        );
        return jsonResponse({ ok: true, mode: "global", count: counts[id] }, 200);
      } catch (_) {
        return jsonResponse({ error: "Tıklama kaydedilemedi" }, 500);
      }
    }

    if (url.pathname === "/api/popular-players") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Yöntem desteklenmiyor" }, 405);
      }
      if (!isAllowedOrigin(request, url, false)) {
        return jsonResponse({ error: "Yetkisiz erişim" }, 403);
      }

      if (!env.CLICKS_KV) {
        return jsonResponse({ mode: "local", counts: {}, totalClicks: 0 }, 200, { "Cache-Control": "no-store" });
      }

      const cache = caches.default;
      const cacheKey = new Request("https://cache.revival.local/api/popular-players", { method: "GET" });
      const cached = await cache.match(cacheKey);
      if (cached) return withSecurityHeaders(cached, true);

      try {
        const raw = await env.CLICKS_KV.get("click_stats_v1");
        const counts = raw ? JSON.parse(raw) : {};
        const totalClicks = Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0);
        const res = jsonResponse({ mode: "global", counts, totalClicks }, 200, { "Cache-Control": "public, max-age=30" });
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
        return res;
      } catch (_) {
        return jsonResponse({ mode: "local", counts: {}, totalClicks: 0 }, 200, { "Cache-Control": "no-store" });
      }
    }

    if (url.pathname === "/api/leaderboards") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Yöntem desteklenmiyor" }, 405);
      }
      if (!isAllowedOrigin(request, url, false)) {
        return jsonResponse({ error: "Yetkisiz erişim" }, 403);
      }

      const division = (url.searchParams.get("division") || "").trim();
      if (division !== "" && !/^[1-6]$/.test(division)) {
        return jsonResponse({ error: "Geçersiz küme parametresi" }, 400);
      }

      const cache = caches.default;
      const cacheKey = new Request(`https://cache.revival.local/api/leaderboards?v=3&division=${division}`, { method: "GET" });
      const cached = await cache.match(cacheKey);
      if (cached) return withSecurityHeaders(cached, true);

      try {
        const targetUrl = `https://stats.playrevival.co/leaderboards${division ? `?division=${division}` : ""}`;
        const res = await fetch(targetUrl, {
          redirect: "follow",
          headers: { "User-Agent": "RVLTracker/1.0" }
        });
        if (!res.ok) {
          return jsonResponse({ error: "Kaynak verisi alınamadı" }, 502);
        }
        const html = await res.text();
        const parsed = parseLeaderboardsHtml(html);

        const snapKvKey = `lb_snap_v1_${division || "all"}`;
        const snapCacheKey = new Request(`https://cache.revival.local/api/leaderboards-snap?v=1&division=${division}`, { method: "GET" });
        let prevSnap = null;
        try {
          if (env.CLICKS_KV) {
            const rawSnap = await env.CLICKS_KV.get(snapKvKey);
            if (rawSnap) prevSnap = JSON.parse(rawSnap);
          }
          if (!prevSnap) {
            const cachedSnap = await cache.match(snapCacheKey);
            if (cachedSnap) prevSnap = await cachedSnap.json();
          }
        } catch (_) {
          prevSnap = null;
        }

        const prevRanks = prevSnap && prevSnap.current ? prevSnap.current : null;
        const currentRanks = buildRankMap(parsed.rows);
        applyLeaderboardDiff(parsed.rows, prevRanks);

        const nextSnap = { ts: Date.now(), current: currentRanks, prev: prevRanks || {} };
        const snapWrites = [
          cache.put(
            snapCacheKey,
            new Response(JSON.stringify(nextSnap), {
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "public, max-age=86400"
              }
            })
          )
        ];
        if (env.CLICKS_KV) {
          snapWrites.push(env.CLICKS_KV.put(snapKvKey, JSON.stringify(nextSnap)));
        }

        const out = jsonResponse(
          { division, ...parsed, fetchedAt: new Date().toISOString() },
          200,
          { "Cache-Control": "public, max-age=1800" }
        );
        ctx.waitUntil(Promise.all([cache.put(cacheKey, out.clone()), ...snapWrites]));
        return out;
      } catch (_) {
        return jsonResponse({ error: "Sıralama verisi alınamadı" }, 502);
      }
    }

    if (url.pathname === "/api/card-stats") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Yöntem desteklenmiyor" }, 405);
      }
      if (!isAllowedOrigin(request, url, false)) {
        return jsonResponse({ error: "Yetkisiz erişim" }, 403);
      }

      const id = (url.searchParams.get("id") || "").trim();
      if (!/^\d{4,12}$/.test(id)) {
        return jsonResponse({ error: "Geçersiz kart ID" }, 400);
      }

      const cache = caches.default;
      const cacheKey = new Request(`https://cache.revival.local/api/card-stats?v=3&id=${id}`, { method: "GET" });
      const cached = await cache.match(cacheKey);
      if (cached) return withSecurityHeaders(cached, true);

      try {
        const res = await fetch(`https://stats.playrevival.co/cards/${id}`, {
          redirect: "follow",
          headers: { "User-Agent": "RVLTracker/1.0" }
        });
        if (!res.ok) {
          return jsonResponse({ error: "Kaynak verisi alınamadı" }, 502);
        }
        const html = await res.text();
        const parsed = parseCardStatsHtml(html);
        const out = jsonResponse(
          { id, ...parsed, sourceUrl: res.url },
          200,
          { "Cache-Control": "public, max-age=300, s-maxage=3600" }
        );
        ctx.waitUntil(cache.put(cacheKey, out.clone()));
        return out;
      } catch (_) {
        return jsonResponse({ error: "Veri alınamadı" }, 502);
      }
    }

    const assetRes = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetRes, false);
  }
};
