const LOCAL_API = "http://127.0.0.1:45820";

async function fetchJson(url, opts = {}, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(t);
  }
}

let _lastSyncedButtonStyle = null;
function syncButtonStyleStorage(style) {
  const norm = style === "sliding" ? "sliding" : "classic";
  if (_lastSyncedButtonStyle === norm) return;
  _lastSyncedButtonStyle = norm;
  try {
    chrome.storage.local.set({ bdv_button_style: norm });
  } catch {}
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "PING") {
    fetchJson(`${LOCAL_API}/ping`, {}, 2000)
      .then((r) => sendResponse({ online: r.ok, data: r.data }))
      .catch(() => sendResponse({ online: false }));
    return true;
  }

  if (msg.type === "SETTINGS") {
    fetchJson(`${LOCAL_API}/api/settings`, {}, 2000)
      .then((r) => {
        if (r.ok && r.data) {
          const st = r.data.button_style === "sliding" ? "sliding" : "classic";
          syncButtonStyleStorage(st);
          sendResponse({ online: true, data: { ...r.data, button_style: st } });
        } else {
          sendResponse({ online: false });
        }
      })
      .catch(() => sendResponse({ online: false }));
    return true;
  }

  if (msg.type === "QUALITIES") {
    const encoded = encodeURIComponent(String(msg.url || ""));
    fetchJson(`${LOCAL_API}/api/qualities?url=${encoded}`, {}, 18000)
      .then((r) => {
        if (r.ok && r.data?.ok) sendResponse({ ok: true, data: r.data });
        else sendResponse({ ok: false, error: r.data?.error || `HTTP ${r.status}` });
      })
      .catch(() => sendResponse({ ok: false, offline: true }));
    return true;
  }

  if (msg.type === "STATUS") {
    fetchJson(`${LOCAL_API}/api/status`, {}, 2000)
      .then((r) => {
        if (r.ok && r.data?.button_style) syncButtonStyleStorage(r.data.button_style);
        sendResponse({ online: r.ok, data: r.data });
      })
      .catch(() => sendResponse({ online: false }));
    return true;
  }

  if (msg.type === "DOWNLOAD") {
    fetchJson(
      `${LOCAL_API}/api/download`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(msg.payload),
      },
      5000
    )
      .then((r) => {
        if (r.ok) {
          sendResponse({ ok: true, data: r.data });
        } else {
          sendResponse({
            ok: false,
            offline: false,
            error: r.data?.error || r.data?.raw || `HTTP ${r.status}`,
          });
        }
      })
      .catch(() => {
        sendResponse({
          ok: false,
          offline: true,
          error: "Şipşak masaüstü uygulaması kapalı.",
        });
      });
    return true;
  }

  return false;
});
