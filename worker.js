function stripTags(str) {
  return String(str || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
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

      const paths = [...mHtml.matchAll(/<path[^>]*\sd="([^"]+)"[^>]*>/g)].map((p) => p[1]);
      const salesSummary = pMatches.find((t) => t.includes("toplam") && t.includes("satış")) || "";

      if (paths.length >= 2) {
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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/track-click") {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type"
          }
        });
      }
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        });
      }

      let body = {};
      try {
        body = await request.json();
      } catch (_) {
        body = {};
      }
      const id = String(body.id || "").trim();
      if (!/^\d{4,12}$/.test(id)) {
        return new Response(JSON.stringify({ error: "Geçersiz kart ID" }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        });
      }

      if (!env.CLICKS_KV) {
        return new Response(JSON.stringify({ ok: true, mode: "local" }), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": "*"
          }
        });
      }

      try {
        const raw = await env.CLICKS_KV.get("click_stats_v1");
        const counts = raw ? JSON.parse(raw) : {};
        counts[id] = (Number(counts[id]) || 0) + 1;
        await env.CLICKS_KV.put("click_stats_v1", JSON.stringify(counts));
        ctx.waitUntil(
          caches.default.delete(new Request("https://cache.revival.local/api/popular-players", { method: "GET" }))
        );
        return new Response(JSON.stringify({ ok: true, mode: "global", count: counts[id] }), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": "*"
          }
        });
      } catch (_) {
        return new Response(JSON.stringify({ error: "Tıklama kaydedilemedi" }), {
          status: 500,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        });
      }
    }

    if (url.pathname === "/api/popular-players") {
      if (!env.CLICKS_KV) {
        return new Response(JSON.stringify({ mode: "local", counts: {}, totalClicks: 0 }), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": "*"
          }
        });
      }

      const cache = caches.default;
      const cacheKey = new Request("https://cache.revival.local/api/popular-players", { method: "GET" });
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      try {
        const raw = await env.CLICKS_KV.get("click_stats_v1");
        const counts = raw ? JSON.parse(raw) : {};
        const totalClicks = Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0);
        const jsonRes = new Response(JSON.stringify({ mode: "global", counts, totalClicks }), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=30",
            "Access-Control-Allow-Origin": "*"
          }
        });
        ctx.waitUntil(cache.put(cacheKey, jsonRes.clone()));
        return jsonRes;
      } catch (_) {
        return new Response(JSON.stringify({ mode: "local", counts: {}, totalClicks: 0 }), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": "*"
          }
        });
      }
    }

    if (url.pathname === "/api/card-stats") {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type"
          }
        });
      }

      const id = (url.searchParams.get("id") || "").trim();
      if (!/^\d{4,12}$/.test(id)) {
        return new Response(JSON.stringify({ error: "Geçersiz kart ID" }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        });
      }

      const cache = caches.default;
      const cacheKey = new Request(`https://cache.revival.local/api/card-stats?v=2&id=${id}`, { method: "GET" });
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      try {
        const res = await fetch(`https://stats.playrevival.co/cards/${id}`, {
          redirect: "follow",
          headers: { "User-Agent": "RVLTracker/1.0" }
        });
        if (!res.ok) {
          return new Response(JSON.stringify({ error: `Kaynak hatası: HTTP ${res.status}` }), {
            status: 502,
            headers: { "Content-Type": "application/json; charset=utf-8" }
          });
        }
        const html = await res.text();
        const parsed = parseCardStatsHtml(html);
        const body = JSON.stringify({ id, ...parsed, sourceUrl: res.url });
        const jsonRes = new Response(body, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
            "Access-Control-Allow-Origin": "*"
          }
        });
        ctx.waitUntil(cache.put(cacheKey, jsonRes.clone()));
        return jsonRes;
      } catch (err) {
        return new Response(JSON.stringify({ error: "Veri alınamadı" }), {
          status: 502,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        });
      }
    }

    return env.ASSETS.fetch(request);
  }
};
