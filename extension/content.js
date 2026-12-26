(() => {
  if (window.__bdvExtLoaded) return;
  window.__bdvExtLoaded = true;

  const DL_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-5-5m5 5l5-5M5 20h14"/></svg>';

  const SHADOW_BTN_CSS = `
    .bdv-wrap {
      --bdv-bg: rgba(255, 255, 255, 0.08);
      --bdv-bg-hover: rgba(255, 255, 255, 0.16);
      --bdv-fg: #f2f4f5;
      --bdv-border: rgba(255, 255, 255, 0.12);
      --bdv-fill: rgba(255, 69, 0, 0.45);
      position: relative;
      display: inline-flex;
      align-items: center;
      vertical-align: middle;
      margin-left: 6px;
      z-index: 20;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      flex-shrink: 0;
    }
    .bdv-wrap.bdv-light {
      --bdv-bg: #e5ebee;
      --bdv-bg-hover: #dbe4e9;
      --bdv-fg: #0f1a1c;
      --bdv-border: rgba(0, 0, 0, 0.10);
    }
    .bdv-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 32px;
      min-width: 68px;
      padding: 0 12px;
      border-radius: 999px;
      border: 1px solid var(--bdv-border);
      background: var(--bdv-bg);
      color: var(--bdv-fg);
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
    }
    .bdv-btn:hover { background: var(--bdv-bg-hover); }
    .bdv-btn.bdv-working { min-width: 132px; cursor: default; }
    .bdv-btn.bdv-ok { background: #14532d !important; color: #ecfdf5 !important; border-color: rgba(74,222,128,0.55) !important; }
    .bdv-btn.bdv-err { background: #7f1d1d !important; color: #fef2f2 !important; border-color: rgba(248,113,113,0.55) !important; }
    .bdv-bar { position: absolute; left: 0; top: 0; bottom: 0; width: 0%; background: var(--bdv-fill); pointer-events: none; transition: width 0.25s linear; z-index: 0; }
    .bdv-content { position: relative; z-index: 1; display: inline-flex; align-items: center; gap: 5px; width: 100%; justify-content: center; }
    .bdv-pct { font-size: 11px; font-weight: 700; display: none; }
    .bdv-btn.bdv-working .bdv-pct { display: inline; }
    .bdv-btn.bdv-working .bdv-content { justify-content: space-between; }
    svg { width: 14px; height: 14px; flex-shrink: 0; }
    .bdv-overlay { position: absolute; margin: 0; z-index: 99999; }
    .bdv-overlay.bdv-pos-tl { top: 10px; left: 10px; }
    .bdv-overlay.bdv-pos-tr { top: 10px; right: 10px; }
    .bdv-overlay.bdv-pos-bl { bottom: 10px; left: 10px; }
    .bdv-overlay.bdv-pos-br { bottom: 10px; right: 10px; }
  `;

  const PRESETS = [
    { id: "mp4_1080", group: "Video (MP4)", label: "MP4 • 1080p (Önerilen)", format: "video", quality: "1080", fps: "best", bitrate: "320K" },
    { id: "mp4_best", group: "Video (MP4)", label: "MP4 • En İyi (2K/4K dahil)", format: "video", quality: "best", fps: "best", bitrate: "320K" },
    { id: "mp4_2160", group: "Video (MP4)", label: "MP4 • 4K (2160p)", format: "video", quality: "2160", fps: "best", bitrate: "320K" },
    { id: "mp4_720", group: "Video (MP4)", label: "MP4 • 720p", format: "video", quality: "720", fps: "best", bitrate: "320K" },
    { id: "gif_best", group: "GIF", label: "GIF • Orijinal", format: "gif", quality: "best", fps: "best", bitrate: "320K" },
    { id: "mp3_320", group: "Ses (MP3)", label: "MP3 • 320 kbps", format: "audio", quality: "best", fps: "best", bitrate: "320K" },
    { id: "mp3_192", group: "Ses (MP3)", label: "MP3 • 192 kbps", format: "audio", quality: "best", fps: "best", bitrate: "192K" },
  ];

  const SLIDE_SHORTCUTS = [
    { key: "best", short: "En İyi", presetId: "mp4_best", kind: "best", title: "En iyi kalite MP4 indir" },
    { key: "2160", short: "4K", presetId: "mp4_2160", kind: "video", title: "4K (2160p) MP4 indir" },
    { key: "1080", short: "1080p", presetId: "mp4_1080", kind: "video", title: "1080p MP4 indir" },
    { key: "720", short: "720p", presetId: "mp4_720", kind: "video", title: "720p MP4 indir" },
    { key: "mp3", short: "MP3", presetId: "mp3_320", kind: "audio", title: "MP3 (320 kbps) ses indir" },
    { key: "gif", short: "GIF", presetId: "gif_best", kind: "gif", title: "GIF olarak indir" },
  ];

  let buttonStyle = "classic";
  const qualityCache = new Map();
  const qualityPending = new Map();
  const slideRegistry = new Set();

  function cleanQualityKey(rawUrl) {
    return String(rawUrl || "").trim().split("#")[0];
  }

  function applyButtonStyleToAll() {
    for (const wrap of Array.from(slideRegistry)) {
      if (!wrap.isConnected) {
        slideRegistry.delete(wrap);
        continue;
      }
      wrap._bdvSyncSlideStyle?.();
    }
  }

  function fetchQualitiesForUrl(rawUrl) {
    const key = cleanQualityKey(rawUrl);
    if (!key || !/^https?:\/\//i.test(key)) return Promise.resolve(null);
    const cached = qualityCache.get(key);
    if (cached && Date.now() - cached.ts < 600000) return Promise.resolve(cached);
    if (qualityPending.has(key)) return qualityPending.get(key);

    const p = new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "QUALITIES", url: key }, (res) => {
          qualityPending.delete(key);
          if (chrome.runtime.lastError || !res?.ok || !res.data) {
            const fail = { status: "err", qualities: null, hasAudio: true, ts: Date.now() - 570000 };
            qualityCache.set(key, fail);
            resolve(fail);
            return;
          }
          const okEntry = {
            status: "ok",
            qualities: Array.isArray(res.data.qualities) ? res.data.qualities.map(Number) : [],
            hasAudio: res.data.has_audio !== false,
            ts: Date.now(),
          };
          qualityCache.set(key, okEntry);
          resolve(okEntry);
        });
      } catch {
        qualityPending.delete(key);
        resolve(null);
      }
    });
    qualityPending.set(key, p);
    return p;
  }

  function estimateShortSideFromDom(wrap) {
    const scope = wrap.closest("ytd-watch-flexy, article, shreddit-post") || document;
    const v = scope.querySelector("video.html5-main-video") || scope.querySelector("video");
    if (!v || !v.videoWidth || !v.videoHeight) return 0;
    return Math.min(v.videoWidth, v.videoHeight);
  }

  function syncAppButtonStyle() {
    if (document.visibilityState !== "visible") return;
    try {
      chrome.runtime.sendMessage({ type: "SETTINGS" }, (res) => {
        if (chrome.runtime.lastError || !res?.online || !res.data) return;
        const next = res.data.button_style === "sliding" ? "sliding" : "classic";
        if (next !== buttonStyle) {
          buttonStyle = next;
          applyButtonStyleToAll();
        }
      });
    } catch {}
  }

  const GIF_PRESETS = [
    { id: "gif_best", group: "GIF", label: "GIF • Orijinal", format: "gif", quality: "best", fps: "best", bitrate: "320K" },
    { id: "gif_480", group: "GIF", label: "GIF • 480p (Küçük)", format: "gif", quality: "480", fps: "best", bitrate: "320K" },
    { id: "mp4_best", group: "Video (MP4)", label: "MP4 • Video Olarak", format: "video", quality: "best", fps: "best", bitrate: "320K" },
  ];

  const SUPPORTED_SITE_KEYS = new Set([
    "youtube",
    "instagram",
    "x",
    "reddit",
    "rule34",
    "pornhub",
    "tiktok",
    "spotify",
    "apple_music",
  ]);

  const DEFAULT_BTN_CFG = {
    enabled: true,
    html5: true,
    sites: {
      instagram: true,
      x: true,
      reddit: true,
      rule34: true,
      pornhub: true,
      youtube: true,
      tiktok: true,
      spotify: true,
      apple_music: true,
    },
  };

  function normalizeBtnCfg(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const srcSites = src.sites && typeof src.sites === "object" ? src.sites : {};
    const sites = {};
    for (const k of Object.keys(DEFAULT_BTN_CFG.sites)) {
      sites[k] = srcSites[k] !== false;
    }
    return {
      enabled: src.enabled !== false,
      html5: src.html5 !== false,
      sites,
    };
  }

  const MIN_W = 160;
  const MIN_H = 100;
  const MIN_GIF_W = 140;
  const MIN_GIF_H = 100;

  let activePresetId = "mp4_1080";
  let uiCfg = { blur: 10, opacity: 90, bg: "", fg: "auto" };
  let btnCfg = normalizeBtnCfg(null);
  let btnCfgLoaded = false;
  let sitePositions = {};
  let customOffsets = {};
  let dragMode = false;
  let toastTimer = null;
  let sharedMenu = null;
  let menuAnchorWrap = null;
  let menuOpenedAt = 0;
  let menuOpenedScrollY = 0;

  const videoOverlays = new Map();
  const redditInjected = new Map();
  const igFeedIcons = new Map();

  function getSiteKey() {
    const h = location.hostname.toLowerCase();
    if (h.includes("youtube.com")) return "youtube";
    if (h.includes("instagram.com")) return /^\/reels?(\/|$)/.test(location.pathname) ? "instagram_reels" : "instagram";
    if (h.includes("x.com") || h.includes("twitter.com")) return "x";
    if (h.includes("reddit.com")) return "reddit";
    if (h.includes("rule34")) return "rule34";
    if (h.includes("pornhub.")) return "pornhub";
    if (h.includes("tiktok.com")) return "tiktok";
    if (h === "open.spotify.com" || h.endsWith(".spotify.com")) return "spotify";
    if (h === "music.apple.com") return "apple_music";
    return "generic";
  }

  function getToggleSiteKey() {
    const key = getSiteKey();
    return key === "instagram_reels" ? "instagram" : key;
  }

  function isCurrentSiteAllowed() {
    if (!btnCfg.enabled) return false;
    const gKey = getToggleSiteKey();
    if (SUPPORTED_SITE_KEYS.has(gKey)) {
      return btnCfg.sites[gKey] !== false;
    }
    return btnCfg.html5 !== false;
  }

  function getEffectivePosMode() {
    return sitePositions[getSiteKey()] || "auto";
  }

  function ensureShadowStyle(shadowRoot) {
    if (!shadowRoot || shadowRoot.querySelector('style[data-bdv-sr="1"]')) return;
    const st = document.createElement("style");
    st.setAttribute("data-bdv-sr", "1");
    st.textContent = SHADOW_BTN_CSS;
    shadowRoot.appendChild(st);
  }

  function queryAllDeep(root, selector, out = [], seen = new Set()) {
    if (!root || seen.has(root)) return out;
    seen.add(root);
    try {
      if (root.querySelectorAll) {
        root.querySelectorAll(selector).forEach((el) => out.push(el));
      }
      const children = root.children || [];
      for (let i = 0; i < children.length; i++) {
        const el = children[i];
        const tag = el.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "SVG" || tag === "PATH" || tag === "META" || tag === "LINK") continue;
        if (el.shadowRoot) queryAllDeep(el.shadowRoot, selector, out, seen);
        if (el.children && el.children.length > 0) queryAllDeep(el, selector, out, seen);
      }
    } catch {}
    return out;
  }

  function findLowestCommonAncestor(a, b) {
    if (!a || !b) return null;
    const ancestors = new Set();
    let cur = a;
    while (cur) {
      ancestors.add(cur);
      cur = cur.parentElement;
    }
    cur = b;
    while (cur) {
      if (ancestors.has(cur)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function getIconLabel(el) {
    if (!el) return "";
    const aria = el.getAttribute?.("aria-label") || "";
    if (aria.trim()) return aria.trim();
    const title = el.querySelector?.("title")?.textContent || "";
    return title.trim();
  }

  function hexToLuminance(hex) {
    const clean = (hex || "").replace("#", "");
    if (clean.length !== 6) return 0;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function applyCustomStyle(wrap) {
    if (wrap.classList.contains("bdv-ig-icon") || wrap.classList.contains("bdv-yt-short")) return;
    wrap.style.setProperty("--bdv-blur", `${Number(uiCfg.blur ?? 10)}px`);
    wrap.style.setProperty("--bdv-opacity", String(Math.max(0.35, Math.min(1, Number(uiCfg.opacity ?? 90) / 100))));
    if (uiCfg.bg) {
      wrap.style.setProperty("--bdv-bg", uiCfg.bg);
      wrap.style.setProperty("--bdv-bg-hover", uiCfg.bg);
      const fg = uiCfg.fg === "white" ? "#ffffff" : uiCfg.fg === "black" ? "#09090b" : hexToLuminance(uiCfg.bg) > 155 ? "#09090b" : "#ffffff";
      wrap.style.setProperty("--bdv-fg", fg);
    } else {
      wrap.style.removeProperty("--bdv-bg");
      wrap.style.removeProperty("--bdv-bg-hover");
      wrap.style.removeProperty("--bdv-fg");
    }
  }

  function refreshAllCustomStyles() {
    document.querySelectorAll(".bdv-wrap").forEach(applyCustomStyle);
    redditInjected.forEach((wrap) => applyCustomStyle(wrap));
  }

  function clearAllOverlays(includeRedditFallback = false) {
    for (const [el, wrap] of videoOverlays.entries()) {
      wrap.remove();
      videoOverlays.delete(el);
    }
    const sel = includeRedditFallback ? ".bdv-overlay" : ".bdv-overlay:not(.bdv-reddit-fallback)";
    document.querySelectorAll(sel).forEach((el) => el.remove());
  }

  function clearInjectedNonYt() {
    document.querySelectorAll("[data-bdv-injected]:not(.bdv-yt-main):not(.bdv-yt-short)").forEach((el) => el.remove());
    document.querySelectorAll(".bdv-rule34-bar").forEach((el) => el.remove());
    redditInjected.forEach((wrap) => wrap.remove());
    redditInjected.clear();
    igFeedIcons.forEach((_info, wrap) => wrap.remove());
    igFeedIcons.clear();
    clearAllOverlays(true);
  }

  function restoreNativeYouTubeDownload() {
    document.getElementById("bdv-yt-style")?.remove();
    document.querySelectorAll('[data-bdv-hidden-yt="1"]').forEach((el) => {
      const prev = el.dataset.bdvPrevDisplay || "";
      if (prev) el.style.display = prev;
      else el.style.removeProperty("display");
      delete el.dataset.bdvHiddenYt;
      delete el.dataset.bdvPrevDisplay;
    });
  }

  function clearAllButtons() {
    closeMenu();
    document.querySelectorAll(".bdv-yt-main, .bdv-yt-short").forEach((el) => el.remove());
    clearInjectedNonYt();
    clearAllOverlays(true);
    restoreNativeYouTubeDownload();
  }

  try {
    chrome.storage.local.get(["bdv_preset", "bdv_ui_cfg", "bdv_btn_cfg", "bdv_button_style"], (r) => {
      if (r?.bdv_preset && PRESETS.some((p) => p.id === r.bdv_preset)) activePresetId = r.bdv_preset;
      if (r?.bdv_ui_cfg) { uiCfg = { ...uiCfg, ...r.bdv_ui_cfg }; refreshAllCustomStyles(); }
      if (r?.bdv_button_style === "sliding" || r?.bdv_button_style === "classic") {
        buttonStyle = r.bdv_button_style;
      }
      btnCfg = normalizeBtnCfg(r?.bdv_btn_cfg);
      btnCfgLoaded = true;
      scan();
      applyButtonStyleToAll();
      syncAppButtonStyle();
    });
    setInterval(syncAppButtonStyle, 2500);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") syncAppButtonStyle();
    });
    let _bdvResizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(_bdvResizeTimer);
      _bdvResizeTimer = setTimeout(applyButtonStyleToAll, 140);
    });
    window.addEventListener("yt-navigate-finish", () => {
      setTimeout(applyButtonStyleToAll, 250);
    });
    setTimeout(() => {
      if (!btnCfgLoaded) {
        btnCfgLoaded = true;
        scan();
      }
    }, 500);
    chrome.storage.sync.get(["bdv_site_positions", "bdv_custom_offsets"], (r) => {
      if (r?.bdv_site_positions && typeof r.bdv_site_positions === "object") sitePositions = r.bdv_site_positions;
      if (r?.bdv_custom_offsets && typeof r.bdv_custom_offsets === "object") customOffsets = r.bdv_custom_offsets;
      scheduleScan();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local") {
        if (changes.bdv_ui_cfg?.newValue) {
          uiCfg = { ...uiCfg, ...changes.bdv_ui_cfg.newValue };
          refreshAllCustomStyles();
        }
        if (changes.bdv_preset?.newValue && PRESETS.some((p) => p.id === changes.bdv_preset.newValue)) {
          activePresetId = changes.bdv_preset.newValue;
        }
        if (changes.bdv_button_style) {
          buttonStyle = changes.bdv_button_style.newValue === "sliding" ? "sliding" : "classic";
          applyButtonStyleToAll();
        }
        if (changes.bdv_btn_cfg) {
          btnCfg = normalizeBtnCfg(changes.bdv_btn_cfg.newValue);
          btnCfgLoaded = true;
          if (!isCurrentSiteAllowed()) clearAllButtons();
          else scan();
        }
      }
      if (area === "sync") {
        if (changes.bdv_site_positions) {
          sitePositions = changes.bdv_site_positions.newValue || {};
          clearInjectedNonYt();
          scheduleScan();
        }
        if (changes.bdv_custom_offsets) {
          customOffsets = changes.bdv_custom_offsets.newValue || {};
          clearInjectedNonYt();
          scheduleScan();
        }
      }
    });
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg?.type) return false;
      if (msg.type === "BDV_SET_DRAG_MODE") {
        dragMode = Boolean(msg.enabled);
        document.documentElement.classList.toggle("bdv-drag-mode", dragMode);
        showToast(dragMode ? "Elle konumlandırma açık: İndir butonunu sürükleyip bırak." : "Elle konumlandırma kapatıldı.");
        sendResponse({ ok: true });
        return true;
      }
      if (msg.type === "BDV_RESET_SITE_POS") {
        const key = msg.siteKey || getSiteKey();
        delete customOffsets[key];
        sitePositions[key] = "auto";
        chrome.storage.sync.set({ bdv_site_positions: sitePositions, bdv_custom_offsets: customOffsets });
        clearInjectedNonYt();
        scheduleScan();
        sendResponse({ ok: true });
        return true;
      }
      if (msg.type === "BDV_GET_SITE_KEY") {
        sendResponse({ siteKey: getSiteKey() });
        return true;
      }
      return false;
    });
  } catch {
    btnCfgLoaded = true;
  }

  function detectSiteClass() {
    const h = location.hostname;
    if (h.includes("youtube.com")) return "bdv-site-youtube";
    if (h.includes("x.com") || h.includes("twitter.com")) return "bdv-site-x";
    if (h.includes("instagram.com")) return "bdv-site-instagram";
    if (h.includes("tiktok.com")) return "bdv-site-tiktok";
    if (h.includes("reddit.com")) return "bdv-site-reddit";
    if (h.includes("pornhub.")) return "bdv-site-pornhub";
    if (h.includes("rule34")) return "bdv-site-rule34";
    return "bdv-site-generic";
  }

  function isLightPage() {
    const h = location.hostname;
    if (h.includes("youtube.com")) return !document.documentElement.hasAttribute("dark");
    if (h.includes("rule34")) return true;
    try {
      const bg = getComputedStyle(document.body).backgroundColor;
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (m && bg !== "rgba(0, 0, 0, 0)") return (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) > 175;
    } catch {}
    return false;
  }

  function applyThemeClasses(wrap) {
    wrap.classList.add(detectSiteClass());
    wrap.classList.toggle("bdv-light", isLightPage());
    applyCustomStyle(wrap);
  }

  function ensureYouTubeStyle() {
    if (!location.hostname.includes("youtube.com")) return;
    if (document.getElementById("bdv-yt-style")) return;
    const st = document.createElement("style");
    st.id = "bdv-yt-style";
    st.textContent = `
      ytd-watch-metadata ytd-download-button-renderer,
      ytd-watch-metadata #actions button[aria-label="İndir"]:not(.bdv-btn),
      ytd-watch-metadata #actions button[aria-label="Download"]:not(.bdv-btn),
      ytd-watch-metadata #actions button[aria-label="Videoyu indir"]:not(.bdv-btn),
      ytd-watch-metadata #actions button[aria-label="Download video"]:not(.bdv-btn) {
        display: none !important;
      }
      ytd-watch-metadata #actions-inner ytd-menu-renderer #top-level-buttons-computed {
        display: flex !important;
        align-items: center !important;
        flex-wrap: nowrap !important;
      }
      .bdv-wrap.bdv-site-youtube.bdv-yt-main {
        display: inline-flex !important;
        align-items: center !important;
        flex-shrink: 0 !important;
        margin-left: 8px !important;
        vertical-align: middle !important;
      }
      .bdv-wrap.bdv-site-youtube.bdv-yt-main .bdv-btn {
        height: 40px !important;
        min-height: 40px !important;
        padding: 0 20px !important;
        font-size: 14.5px !important;
        font-weight: 700 !important;
        border-radius: 999px !important;
      }
      .bdv-wrap.bdv-site-youtube.bdv-yt-main.bdv-sliding-enabled {
        height: 40px !important;
      }
      .bdv-wrap.bdv-site-youtube.bdv-yt-main.bdv-sliding-enabled .bdv-btn {
        height: 100% !important;
        min-height: 0 !important;
        padding: 0 18px !important;
        border: none !important;
        box-shadow: none !important;
        background: transparent !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      .bdv-wrap.bdv-site-youtube.bdv-yt-main.bdv-sliding-enabled .bdv-btn:hover {
        background: var(--bdv-bg-hover) !important;
      }
      .bdv-wrap.bdv-site-youtube.bdv-yt-main .bdv-content { gap: 8px !important; }
      .bdv-wrap.bdv-site-youtube.bdv-yt-main .bdv-btn svg { width: 19px !important; height: 19px !important; }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  function isNativeDownloadLabel(raw) {
    const t = (raw || "").replace(/\s+/g, " ").trim().toLocaleLowerCase("tr-TR");
    return (
      t === "indir" || t === "download" || t === "videoyu indir" ||
      t === "download video" || t === "indirildi" || t === "downloaded" || t === "çevrimdışı indir"
    );
  }

  function hideNativeYouTubeDownload() {
    const actionsRoot = document.querySelector("ytd-watch-metadata #actions") || document.querySelector("ytd-watch-metadata");
    if (!actionsRoot) return;
    actionsRoot.querySelectorAll("ytd-download-button-renderer").forEach((el) => {
      if (el.querySelector(".bdv-wrap")) return;
      if (!el.dataset.bdvHiddenYt) {
        el.dataset.bdvHiddenYt = "1";
        el.dataset.bdvPrevDisplay = el.style.display || "";
      }
      el.style.setProperty("display", "none", "important");
    });
    actionsRoot.querySelectorAll("button").forEach((btn) => {
      if (btn.classList.contains("bdv-btn") || btn.closest(".bdv-wrap")) return;
      const aria = btn.getAttribute("aria-label") || "";
      const txt = btn.textContent || "";
      if (!isNativeDownloadLabel(aria) && !isNativeDownloadLabel(txt)) return;
      const hostEl = btn.closest("ytd-download-button-renderer, yt-button-view-model, button-view-model, ytd-button-renderer") || btn;
      if (hostEl.querySelector(".bdv-wrap")) return;
      const target = (hostEl !== btn && hostEl.querySelectorAll("button").length > 1) ? btn : hostEl;
      if (!target.dataset.bdvHiddenYt) {
        target.dataset.bdvHiddenYt = "1";
        target.dataset.bdvPrevDisplay = target.style.display || "";
      }
      target.style.setProperty("display", "none", "important");
    });
  }

  function showToast(text, kind = "info", ms = 3800) {
    let el = document.getElementById("bdv-toast");
    if (!el) { el = document.createElement("div"); el.id = "bdv-toast"; document.body.appendChild(el); }
    el.className = `bdv-toast ${kind}`;
    el.textContent = text;
    el.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.display = "none"; }, ms);
  }

  const CMP_OPTIONS = [
    { value: "crf23", label: "Hafif (CRF 23)", badge: "CRF 23" },
    { value: "crf28", label: "Orta (CRF 28)", badge: "CRF 28" },
    { value: "crf32", label: "Güçlü (CRF 32)", badge: "CRF 32" },
    { value: "target_mb", label: "Hedef boyut (MB)", badge: "MB" },
  ];

  let cmpCfg = {};
  try {
    chrome.storage.local.get(["bdv_cmp_cfg"], (r) => {
      if (r && r.bdv_cmp_cfg && typeof r.bdv_cmp_cfg === "object") {
        cmpCfg = r.bdv_cmp_cfg;
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.bdv_cmp_cfg) {
        const nv = changes.bdv_cmp_cfg.newValue;
        cmpCfg = (nv && typeof nv === "object") ? nv : {};
      }
    });
  } catch {}

  function getPresetCmp(presetId) {
    const raw = (cmpCfg && typeof cmpCfg === "object") ? cmpCfg[presetId] : null;
    const enabled = Boolean(raw && raw.enabled);
    const allowed = new Set(["crf23", "crf28", "crf32", "target_mb"]);
    const preset = (raw && allowed.has(raw.preset)) ? raw.preset : "crf28";
    const mbNum = Math.round(Number(raw && raw.target_mb));
    const target_mb = (Number.isFinite(mbNum) && mbNum >= 2) ? Math.min(10240, mbNum) : 50;
    return { enabled, preset, target_mb };
  }

  function setPresetCmp(presetId, nextState) {
    const prev = getPresetCmp(presetId);
    const merged = {
      enabled: nextState.enabled !== undefined ? Boolean(nextState.enabled) : prev.enabled,
      preset: nextState.preset !== undefined ? nextState.preset : prev.preset,
      target_mb: nextState.target_mb !== undefined ? nextState.target_mb : prev.target_mb,
    };
    const mbNum = Math.round(Number(merged.target_mb));
    merged.target_mb = (Number.isFinite(mbNum) && mbNum >= 2) ? Math.min(10240, mbNum) : 50;
    cmpCfg = { ...cmpCfg, [presetId]: merged };
    try { chrome.storage.local.set({ bdv_cmp_cfg: cmpCfg }); } catch {}
    return merged;
  }

  function formatCmpBadge(cmp) {
    if (!cmp || !cmp.enabled) return "";
    if (cmp.preset === "target_mb") return `${cmp.target_mb} MB`;
    const found = CMP_OPTIONS.find((o) => o.value === cmp.preset);
    return found ? found.badge : "CRF 28";
  }

  function closeMenu() {
    if (sharedMenu) sharedMenu.classList.remove("open");
    if (menuAnchorWrap) { menuAnchorWrap.classList.remove("bdv-active"); menuAnchorWrap = null; }
  }

  function stopBubble(e) {
    e.stopPropagation();
  }

  function openMenuFor(wrap, btn, getUrl, startDownloadFn, isGif = false) {
    if (sharedMenu && sharedMenu.classList.contains("open") && menuAnchorWrap === wrap) { closeMenu(); return; }
    if (!sharedMenu) {
      sharedMenu = document.createElement("div");
      sharedMenu.className = "bdv-menu";
      ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach((ev) => {
        sharedMenu.addEventListener(ev, stopBubble);
      });
      document.body.appendChild(sharedMenu);
    }
    sharedMenu.innerHTML = "";
    const head = document.createElement("div");
    head.className = "bdv-menu-head";
    head.innerHTML = isGif ? "<span>Şipşak</span><span>GIF Seç</span>" : "<span>Şipşak</span><span>Format Seç</span>";
    sharedMenu.appendChild(head);

    const positionMenu = () => {
      const r = btn.getBoundingClientRect();
      const mw = Math.max(262, sharedMenu.offsetWidth || 262);
      const mh = sharedMenu.offsetHeight || 320;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      let left = r.right - mw;
      if (left < 10) left = Math.max(10, r.left);
      if (left + mw > vw - 10) left = vw - mw - 10;
      let top = r.bottom + 8;
      if (top + mh > vh - 10) top = Math.max(10, r.top - mh - 8);
      sharedMenu.style.left = `${Math.round(left)}px`;
      sharedMenu.style.top = `${Math.round(top)}px`;
    };

    const triggerDownload = (p) => {
      activePresetId = p.id;
      try { chrome.storage.local.set({ bdv_preset: p.id }); } catch {}
      closeMenu();
      const targetUrl = getUrl();
      if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
        showToast("Medya linki bulunamadı.", "err");
        console.warn("[BDV] Geçersiz medya URL:", targetUrl);
        return;
      }
      startDownloadFn(targetUrl, p);
    };

    const closeOtherPanels = (keepPanel) => {
      sharedMenu.querySelectorAll(".bdv-cmp-panel").forEach((el) => {
        if (el !== keepPanel) el.style.display = "none";
      });
      sharedMenu.querySelectorAll(".bdv-menu-row.cmp-open").forEach((el) => {
        el.classList.remove("cmp-open");
      });
    };

    const list = isGif ? GIF_PRESETS : PRESETS;
    let lastGroup = "";
    list.forEach((p) => {
      if (p.group !== lastGroup) {
        if (lastGroup) {
          const sep = document.createElement("div");
          sep.style.cssText = "height:1px;background:rgba(255,255,255,0.12);margin:4px 6px;";
          sharedMenu.appendChild(sep);
        }
        const gLabel = document.createElement("div");
        gLabel.textContent = p.group;
        gLabel.style.cssText = "font-size:10px;font-weight:700;opacity:0.65;padding:4px 10px 2px;letter-spacing:0.04em;text-transform:uppercase;pointer-events:none;user-select:none;";
        sharedMenu.appendChild(gLabel);
        lastGroup = p.group;
      }

      if (p.format === "video") {
        const row = document.createElement("div");
        row.className = "bdv-menu-row";
        if (p.id === activePresetId) row.classList.add("selected");

        const item = document.createElement("button");
        item.type = "button";
        item.className = "bdv-menu-item";
        if (p.id === activePresetId) item.classList.add("selected");

        const lbl = document.createElement("span");
        lbl.className = "bdv-menu-lbl";
        lbl.textContent = p.label;

        const badge = document.createElement("span");
        badge.className = "bdv-cmp-badge";

        item.appendChild(lbl);
        item.appendChild(badge);

        const cmpBtn = document.createElement("button");
        cmpBtn.type = "button";
        cmpBtn.className = "bdv-cmp-trigger";
        cmpBtn.setAttribute("aria-label", "Sıkıştırma ayarları");
        cmpBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="7" x2="10" y2="7"></line><line x1="14" y1="7" x2="20" y2="7"></line><circle cx="12" cy="7" r="2"></circle><line x1="4" y1="17" x2="7" y2="17"></line><line x1="11" y1="17" x2="20" y2="17"></line><circle cx="9" cy="17" r="2"></circle></svg>`;

        const panel = document.createElement("div");
        panel.className = "bdv-cmp-panel";
        panel.style.display = "none";
        ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "keydown", "keyup", "keypress", "input", "change"].forEach((ev) => {
          panel.addEventListener(ev, stopBubble);
        });

        const tgRow = document.createElement("label");
        tgRow.className = "bdv-cmp-toggle-row";
        const tgTxt = document.createElement("span");
        tgTxt.textContent = "Sıkıştır (H.264)";
        const sw = document.createElement("span");
        sw.className = "bdv-cmp-sw";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        const swTrack = document.createElement("span");
        swTrack.className = "bdv-cmp-track";
        sw.appendChild(cb);
        sw.appendChild(swTrack);
        tgRow.appendChild(tgTxt);
        tgRow.appendChild(sw);

        const opts = document.createElement("div");
        opts.className = "bdv-cmp-opts";

        const sel = document.createElement("select");
        sel.className = "bdv-cmp-select";
        CMP_OPTIONS.forEach((o) => {
          const opt = document.createElement("option");
          opt.value = o.value;
          opt.textContent = o.label;
          sel.appendChild(opt);
        });

        const mbWrap = document.createElement("div");
        mbWrap.className = "bdv-cmp-mb";
        const mbLbl = document.createElement("span");
        mbLbl.textContent = "Hedef:";
        const mbInput = document.createElement("input");
        mbInput.type = "number";
        mbInput.min = "2";
        mbInput.max = "10240";
        mbInput.step = "1";
        const mbUnit = document.createElement("span");
        mbUnit.textContent = "MB";
        mbWrap.appendChild(mbLbl);
        mbWrap.appendChild(mbInput);
        mbWrap.appendChild(mbUnit);

        opts.appendChild(sel);
        opts.appendChild(mbWrap);

        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.className = "bdv-cmp-dl";

        panel.appendChild(tgRow);
        panel.appendChild(opts);
        panel.appendChild(dlBtn);

        const syncUi = () => {
          const st = getPresetCmp(p.id);
          row.classList.toggle("has-cmp", st.enabled);
          badge.textContent = formatCmpBadge(st);
          badge.style.display = st.enabled ? "inline-flex" : "none";
          cmpBtn.title = st.enabled ? "Sıkıştırma açık — düzenlemek için tıkla" : "Sıkıştırma aç / kapat";
          cb.checked = st.enabled;
          sel.value = st.preset;
          if (document.activeElement !== mbInput) {
            mbInput.value = String(st.target_mb);
          }
          opts.style.display = st.enabled ? "flex" : "none";
          mbWrap.style.display = (st.enabled && st.preset === "target_mb") ? "flex" : "none";
          dlBtn.textContent = st.enabled ? "Sıkıştırarak İndir" : "Orijinal İndir";
        };
        syncUi();

        ["pointerdown", "mousedown"].forEach((ev) => {
          item.addEventListener(ev, stopBubble);
          cmpBtn.addEventListener(ev, stopBubble);
        });

        item.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          triggerDownload(p);
        });

        cmpBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const willOpen = panel.style.display === "none";
          closeOtherPanels(willOpen ? panel : null);
          panel.style.display = willOpen ? "flex" : "none";
          row.classList.toggle("cmp-open", willOpen);
          syncUi();
          positionMenu();
        });

        cb.addEventListener("change", () => {
          setPresetCmp(p.id, { enabled: cb.checked });
          syncUi();
          positionMenu();
        });

        sel.addEventListener("change", () => {
          setPresetCmp(p.id, { preset: sel.value });
          syncUi();
          positionMenu();
        });

        mbInput.addEventListener("input", () => {
          const v = Math.round(Number(mbInput.value));
          if (Number.isFinite(v) && v >= 2) {
            setPresetCmp(p.id, { target_mb: Math.min(10240, v) });
            const st = getPresetCmp(p.id);
            badge.textContent = formatCmpBadge(st);
          }
        });

        const normalizeMbInput = () => {
          const v = Math.round(Number(mbInput.value));
          const st = setPresetCmp(p.id, { target_mb: (Number.isFinite(v) && v >= 2) ? Math.min(10240, v) : getPresetCmp(p.id).target_mb });
          mbInput.value = String(st.target_mb);
          syncUi();
        };
        mbInput.addEventListener("change", normalizeMbInput);
        mbInput.addEventListener("blur", normalizeMbInput);

        dlBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          triggerDownload(p);
        });

        row.appendChild(item);
        row.appendChild(cmpBtn);
        sharedMenu.appendChild(row);
        sharedMenu.appendChild(panel);
      } else {
        const item = document.createElement("button");
        item.type = "button";
        item.textContent = p.label;
        if (p.id === activePresetId) item.classList.add("selected");
        ["pointerdown", "mousedown"].forEach((ev) => item.addEventListener(ev, stopBubble));
        item.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          triggerDownload(p);
        });
        sharedMenu.appendChild(item);
      }
    });

    menuAnchorWrap = wrap;
    menuOpenedAt = Date.now();
    menuOpenedScrollY = window.scrollY;
    wrap.classList.add("bdv-active");
    sharedMenu.classList.add("open");
    positionMenu();
  }

  document.addEventListener("click", (e) => {
    const path = e.composedPath ? e.composedPath() : [];
    const insideBdv = path.some(
      (n) => n?.classList?.contains?.("bdv-wrap") || n?.classList?.contains?.("bdv-menu")
    );
    if (!insideBdv) closeMenu();
  });

  function enableDragOnOverlay(wrap, anchor) {
    let dragging = false;
    let startX = 0, startY = 0, origLeft = 0, origTop = 0;

    wrap.addEventListener("pointerdown", (e) => {
      if (!dragMode) return;
      e.preventDefault(); e.stopPropagation();
      dragging = true;
      wrap.setPointerCapture?.(e.pointerId);
      const wr = wrap.getBoundingClientRect();
      const ar = anchor.getBoundingClientRect();
      startX = e.clientX; startY = e.clientY;
      origLeft = wr.left - ar.left; origTop = wr.top - ar.top;
    });

    wrap.addEventListener("pointermove", (e) => {
      if (!dragging || !dragMode) return;
      e.preventDefault();
      const ar = anchor.getBoundingClientRect();
      const nextLeft = Math.max(0, Math.min(ar.width - wrap.offsetWidth, origLeft + (e.clientX - startX)));
      const nextTop = Math.max(0, Math.min(ar.height - wrap.offsetHeight, origTop + (e.clientY - startY)));
      wrap.classList.remove("bdv-pos-tl", "bdv-pos-tr", "bdv-pos-bl", "bdv-pos-br");
      wrap.style.left = `${nextLeft}px`;
      wrap.style.top = `${nextTop}px`;
      wrap.style.right = "auto";
      wrap.style.bottom = "auto";
    });

    wrap.addEventListener("pointerup", () => {
      if (!dragging) return;
      dragging = false;
      const ar = anchor.getBoundingClientRect();
      if (ar.width > 0 && ar.height > 0) {
        const key = getSiteKey();
        const leftPct = Math.max(0, Math.min(95, (parseFloat(wrap.style.left || "0") / ar.width) * 100));
        const topPct = Math.max(0, Math.min(95, (parseFloat(wrap.style.top || "0") / ar.height) * 100));
        customOffsets[key] = { leftPct, topPct };
        chrome.storage.sync.set({ bdv_custom_offsets: customOffsets });
        showToast("Konum kaydedildi.", "ok", 2200);
      }
    });
  }

  function createButton(getUrl, { compact = false, overlay = false, isGif = false, ytMain = false, ytShort = false, iconOnly = false, extraClass = "", posCorner = "tl" } = {}) {
    const wrap = document.createElement("div");
    wrap.className =
      "bdv-wrap" +
      (compact ? " bdv-compact" : "") +
      (overlay ? ` bdv-overlay bdv-pos-${posCorner}` : "") +
      (ytMain ? " bdv-yt-main" : "") +
      (ytShort ? " bdv-yt-short" : "") +
      (iconOnly ? " bdv-ig-icon" : "") +
      (extraClass ? ` ${extraClass}` : "");
    wrap.dataset.bdvInjected = "1";
    applyThemeClasses(wrap);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bdv-btn";
    btn.setAttribute("aria-label", isGif ? "GIF indir" : "İndir");
    btn.title = isGif ? "Şipşak — GIF olarak indir" : "Şipşak — Format seçip indir";

    const bar = document.createElement("span");
    bar.className = "bdv-bar";

    const content = document.createElement("span");
    content.className = "bdv-content";
    content.innerHTML = `${DL_ICON}<span class="bdv-lbl">İndir</span><span class="bdv-pct">0%</span>`;

    const lbl = content.querySelector(".bdv-lbl");
    const pctEl = content.querySelector(".bdv-pct");

    const canEverSlide = !overlay && !iconOnly && !ytShort;
    let slideTray = null;
    let slideInner = null;
    let slideCloseTimer = null;
    let slideFocusTimer = null;
    let lastQualUrl = "";
    let slideChips = [];
    let lastChipSig = "";

    if (canEverSlide) {
      slideTray = document.createElement("div");
      slideTray.className = "bdv-slide-tray";
      slideTray.setAttribute("role", "toolbar");
      slideTray.setAttribute("aria-label", "Hızlı indirme seçenekleri");
      slideTray.setAttribute("aria-hidden", "true");
      slideInner = document.createElement("div");
      slideInner.className = "bdv-slide-inner";
      slideTray.appendChild(slideInner);
      wrap.appendChild(slideTray);
    }

    btn.appendChild(bar);
    btn.appendChild(content);
    wrap.appendChild(btn);

    let shortCap = null;
    if (ytShort) {
      shortCap = document.createElement("span");
      shortCap.className = "bdv-short-cap";
      shortCap.textContent = "İndir";
      shortCap.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.click();
      });
      wrap.appendChild(shortCap);
    }

    let pollTimer = null, resetTimer = null, busy = false, activeFormat = "video";

    function estimateTrayNeed() {
      const n = Math.max(2, slideChips.length || 4);
      return n * 52 + 28;
    }

    function canSlideNow() {
      if (!canEverSlide || buttonStyle !== "sliding" || busy) return false;
      if (!wrap.isConnected) return false;
      const wRect = wrap.getBoundingClientRect();
      if (wRect.width === 0 || wRect.height === 0) return false;
      if (window.innerWidth < 700) return false;

      const isOpen = wrap.classList.contains("bdv-slide-open");
      const openTrayW = isOpen ? (slideInner?.scrollWidth || 0) : 0;
      const btnLeft = btn.getBoundingClientRect().left;
      const neededW = Math.max(150, Math.min(340, openTrayW || estimateTrayNeed()));

      if (btnLeft - neededW < 12) return false;

      if (ytMain) {
        const topRow = wrap.closest("#top-row") || document.querySelector("ytd-watch-metadata #top-row");
        const owner = topRow?.querySelector("#owner");
        const actions = topRow?.querySelector("#actions");
        if (owner && actions) {
          const ownerRect = owner.getBoundingClientRect();
          const actionsRect = actions.getBoundingClientRect();
          if (Math.abs(ownerRect.top - wRect.top) < 40) {
            const firstAction = Array.from(actions.querySelectorAll("button, ytd-button-renderer, yt-button-view-model")).find((el) => {
              if (wrap.contains(el)) return false;
              const r = el.getBoundingClientRect();
              return r.width > 12 && r.height > 12 && r.left < btnLeft - 2;
            });
            const leftEdge = firstAction ? firstAction.getBoundingClientRect().left : btnLeft;
            const freeGap = leftEdge - ownerRect.right + (isOpen ? openTrayW : 0);
            if (freeGap < neededW) return false;
          } else if (actionsRect.width < neededW + 170) {
            return false;
          }
        }
        return true;
      }

      const barEl = wrap.parentElement;
      if (!barEl) return false;
      const barRect = barEl.getBoundingClientRect();
      const outerRect = (barEl.parentElement || barEl).getBoundingClientRect();
      const usableW = Math.max(barRect.width, outerRect.width);
      if (usableW < neededW + 180) return false;

      const siblings = Array.from(barEl.children).filter((ch) => ch !== wrap && ch.getBoundingClientRect().width > 0);
      const sibW = siblings.reduce((acc, el) => acc + el.getBoundingClientRect().width + 6, 0);
      const btnW = btn.getBoundingClientRect().width || wRect.width;
      if (sibW + btnW + neededW > usableW - 8) return false;
      return true;
    }

    function computeVisibleShortcuts(qualEntry) {
      const targetIsGif = Boolean(isGif || /\.gif(\?|#|$)/i.test(cleanQualityKey(getUrl())));
      if (targetIsGif) {
        return SLIDE_SHORTCUTS.filter((item) => item.kind === "best" || item.kind === "gif");
      }

      let availQuals = null;
      let hasAudio = true;

      if (qualEntry?.status === "ok" && Array.isArray(qualEntry.qualities)) {
        availQuals = new Set(qualEntry.qualities);
        hasAudio = qualEntry.hasAudio !== false;
      } else {
        const shortSide = estimateShortSideFromDom(wrap);
        if (shortSide > 0) {
          availQuals = new Set();
          if (shortSide >= 2000) availQuals.add(2160);
          if (shortSide >= 900) availQuals.add(1080);
          if (shortSide >= 650) availQuals.add(720);
        } else {
          // Bilinmiyorsa 4K'yı doğrulama gelene kadar gösterme
          availQuals = new Set([1080, 720]);
        }
      }

      return SLIDE_SHORTCUTS.filter((item) => {
        if (item.kind === "best") return true;
        if (item.kind === "video") return availQuals.has(Number(item.key));
        if (item.kind === "audio") return hasAudio;
        if (item.kind === "gif") return false;
        return false;
      });
    }

    function renderSlideChips(qualEntry) {
      if (!slideInner) return;
      const items = computeVisibleShortcuts(qualEntry);
      const isOpen = wrap.classList.contains("bdv-slide-open");
      const sig = items.map((i) => i.key).join(",");
      if (sig === lastChipSig && slideChips.length === items.length) {
        setChipTabStops(isOpen);
        return;
      }
      lastChipSig = sig;
      slideInner.innerHTML = "";
      slideChips = [];

      items.forEach((item) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "bdv-slide-chip";
        chip.textContent = item.short;
        chip.title = item.title;
        chip.setAttribute("aria-label", item.title);
        chip.tabIndex = isOpen ? 0 : -1;
        ["pointerdown", "mousedown", "pointerup", "mouseup"].forEach((ev) => {
          chip.addEventListener(ev, (e) => { if (!dragMode) stopBubble(e); });
        });
        chip.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (dragMode || busy) return;
          const preset = PRESETS.find((p) => p.id === item.presetId);
          if (!preset) return;
          const targetUrl = getUrl();
          if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
            showToast("Bu videonun linki bulunamadı.", "err");
            return;
          }
          closeSlideTray(true);
          startDownload(targetUrl, preset);
        });
        slideInner.appendChild(chip);
        slideChips.push(chip);
      });

      if (items.length > 0) {
        const sep = document.createElement("span");
        sep.className = "bdv-slide-sep";
        sep.setAttribute("aria-hidden", "true");
        slideInner.appendChild(sep);
      }
    }

    function setChipTabStops(open) {
      slideChips.forEach((c) => { c.tabIndex = open ? 0 : -1; });
      if (slideTray) slideTray.setAttribute("aria-hidden", open ? "false" : "true");
      if (canEverSlide) btn.setAttribute("aria-expanded", open ? "true" : "false");
    }

    function closeSlideTray(immediate = false) {
      clearTimeout(slideCloseTimer);
      if (!canEverSlide) return;
      const doClose = () => {
        wrap.classList.remove("bdv-slide-open");
        setChipTabStops(false);
      };
      if (immediate) doClose();
      else slideCloseTimer = setTimeout(() => {
        if (!wrap.matches(":hover") && !wrap.contains(document.activeElement)) doClose();
      }, 260);
    }

    function ensureSlideQualities(force = false) {
      if (!canEverSlide) return;
      const u = cleanQualityKey(getUrl());
      if (!u || !/^https?:\/\//i.test(u)) return;
      const cached = qualityCache.get(u);
      if (cached && Date.now() - cached.ts < 600000 && !force) {
        lastQualUrl = u;
        renderSlideChips(cached);
        return;
      }
      if (u !== lastQualUrl || slideChips.length === 0) {
        lastQualUrl = u;
        renderSlideChips(null);
      }
      fetchQualitiesForUrl(u).then((entry) => {
        if (!wrap.isConnected) return;
        if (cleanQualityKey(getUrl()) !== u) return;
        renderSlideChips(entry);
        if (wrap.classList.contains("bdv-slide-open") && !canSlideNow()) {
          closeSlideTray(true);
          wrap.classList.remove("bdv-sliding-enabled");
        }
      });
    }

    function syncSlideStyle() {
      if (!canEverSlide) return;
      if (buttonStyle !== "sliding" || busy) {
        wrap.classList.remove("bdv-sliding-enabled", "bdv-slide-open");
        setChipTabStops(false);
        return;
      }
      const ok = canSlideNow();
      if (!ok) {
        wrap.classList.remove("bdv-sliding-enabled", "bdv-slide-open");
        setChipTabStops(false);
        return;
      }
      wrap.classList.add("bdv-sliding-enabled");
      const u = cleanQualityKey(getUrl());
      if (u !== lastQualUrl || slideChips.length === 0) {
        renderSlideChips(qualityCache.get(u) || null);
      }
      if (ytMain && u && !qualityCache.has(u)) {
        ensureSlideQualities(false);
      }
    }

    function openSlideTray() {
      if (!canEverSlide || buttonStyle !== "sliding" || busy) return;
      clearTimeout(slideCloseTimer);
      syncSlideStyle();
      if (!wrap.classList.contains("bdv-sliding-enabled")) return;
      ensureSlideQualities(false);
      wrap.classList.add("bdv-slide-open");
      setChipTabStops(true);
    }

    if (canEverSlide) {
      wrap._bdvSyncSlideStyle = syncSlideStyle;
      slideRegistry.add(wrap);
      setChipTabStops(false);
      wrap.addEventListener("mouseenter", openSlideTray);
      wrap.addEventListener("mouseleave", () => closeSlideTray(false));
      wrap.addEventListener("focusin", () => {
        clearTimeout(slideFocusTimer);
        openSlideTray();
      });
      wrap.addEventListener("focusout", () => {
        clearTimeout(slideFocusTimer);
        slideFocusTimer = setTimeout(() => {
          if (!wrap.contains(document.activeElement) && !wrap.matches(":hover")) {
            closeSlideTray(true);
          }
        }, 120);
      });
      wrap.addEventListener("keydown", (e) => {
        if (!wrap.classList.contains("bdv-sliding-enabled")) return;
        const focusables = [...slideChips, btn];
        const idx = focusables.indexOf(document.activeElement);
        if (e.key === "Escape" && wrap.classList.contains("bdv-slide-open")) {
          e.preventDefault();
          e.stopPropagation();
          closeSlideTray(true);
          btn.focus();
        } else if (e.key === "ArrowLeft" && idx > 0) {
          if (!wrap.classList.contains("bdv-slide-open")) openSlideTray();
          e.preventDefault();
          focusables[idx - 1]?.focus();
        } else if (e.key === "ArrowRight" && idx >= 0 && idx < focusables.length - 1) {
          e.preventDefault();
          focusables[idx + 1]?.focus();
        }
      });
      setTimeout(syncSlideStyle, 60);
    }

    btn.addEventListener("mouseenter", () => { if (!busy && isGif && !iconOnly && !ytShort) lbl.textContent = "GIF İndir"; });
    btn.addEventListener("mouseleave", () => { if (!busy && isGif && !iconOnly && !ytShort) lbl.textContent = "İndir"; });

    function resetBtn() {
      clearInterval(pollTimer); clearTimeout(resetTimer);
      busy = false;
      btn.classList.remove("bdv-working", "bdv-ok", "bdv-err");
      wrap.classList.remove("bdv-active");
      bar.style.width = "0%"; lbl.textContent = "İndir"; pctEl.textContent = "0%";
      if (shortCap) shortCap.textContent = "İndir";
      if (canEverSlide) syncSlideStyle();
    }

    function setWorking(text, pct) {
      if (canEverSlide) closeSlideTray(true);
      btn.classList.remove("bdv-ok", "bdv-err");
      btn.classList.add("bdv-working");
      wrap.classList.add("bdv-active");
      const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
      bar.style.width = `${safePct}%`; lbl.textContent = text; pctEl.textContent = `${safePct.toFixed(0)}%`;
      if (shortCap) shortCap.textContent = text === "Başlatılıyor" ? "Bekle" : text === "Birleştiriliyor" ? "Birleş." : text === "GIF yapılıyor" ? "GIF" : text === "MP3 yapılıyor" ? "MP3" : "İniyor";
    }

    function setFinished(ok, text) {
      clearInterval(pollTimer); busy = false;
      btn.classList.remove("bdv-working");
      btn.classList.toggle("bdv-ok", ok); btn.classList.toggle("bdv-err", !ok);
      bar.style.width = ok ? "100%" : "0%";
      lbl.textContent = (iconOnly || ytShort) ? (ok ? "✓" : "!") : text;
      if (shortCap) shortCap.textContent = ok ? "İndi" : "Hata";
      resetTimer = setTimeout(resetBtn, ok ? 3200 : 4000);
    }

    function startPolling() {
      clearInterval(pollTimer);
      let ticks = 0, offlineHits = 0;
      pollTimer = setInterval(() => {
        ticks += 1;
        if (ticks > 360) { resetBtn(); return; }
        chrome.runtime.sendMessage({ type: "STATUS" }, (res) => {
          if (chrome.runtime.lastError || !res?.online || !res.data) {
            offlineHits += 1;
            if (offlineHits >= 4) resetBtn();
            return;
          }
          offlineHits = 0;
          const s = res.data;
          if (s.active) {
            const pct = Number(s.percent || 0);
            const stage = s.stage?.toLowerCase().includes("sıkıştır") ? "Sıkıştırılıyor" : s.stage?.includes("birleştir") ? "Birleştiriliyor" : s.stage?.includes("GIF") ? "GIF yapılıyor" : s.stage?.includes("dönüştür") ? "MP3 yapılıyor" : "İndiriliyor";
            setWorking(stage, pct);
          } else if (s.last_ok) {
            const doneText = activeFormat === "audio" ? "✓ Ses İndi" : activeFormat === "gif" ? "✓ GIF İndi" : "✓ Video İndi";
            setFinished(true, doneText);
            showToast(s.last_msg || "İndirme tamamlandı!", "ok");
          } else if (s.last_error) {
            setFinished(false, "Hata");
            showToast(s.last_error, "err", 5000);
          }
        });
      }, 600);
    }

    function startDownload(targetUrl, preset) {
      clearTimeout(resetTimer); busy = true;
      activeFormat = preset.format === "audio" ? "audio" : preset.format === "gif" ? "gif" : "video";
      const cmp = activeFormat === "video" ? getPresetCmp(preset.id) : { enabled: false, preset: "crf28", target_mb: 50 };
      setWorking(cmp.enabled ? "Sıkıştırılıyor" : "Başlatılıyor", 2);
      const payload = {
        url: targetUrl,
        format: activeFormat,
        quality: preset.quality,
        fps: preset.fps,
        bitrate: preset.bitrate,
        compress_enabled: cmp.enabled,
        compress_preset: cmp.preset,
        compress_target_mb: cmp.target_mb,
        source: "video_button",
      };
      console.info("[BDV] İndirme isteği:", payload);
      chrome.runtime.sendMessage({ type: "DOWNLOAD", payload }, (res) => {
        if (chrome.runtime.lastError) {
          console.warn("[BDV] runtime error:", chrome.runtime.lastError.message);
          setFinished(false, "Yenile");
          showToast("Eklentiyi chrome://extensions sayfasından yenile.", "err");
          return;
        }
        if (res?.ok) {
          setWorking("İndiriliyor", 5);
          startPolling();
        } else {
          console.warn("[BDV] İndirme reddedildi:", res);
          setFinished(false, res?.offline ? "Kapalı" : "Hata");
          showToast(
            res?.offline ? "Şipşak uygulaması kapalı. Açıp tekrar dene." : res?.error || "İndirme başlatılamadı.",
            "err",
            5200
          );
        }
      });
    }

    ["pointerdown", "mousedown", "pointerup", "mouseup"].forEach((ev) => {
      btn.addEventListener(ev, (e) => { if (!dragMode) stopBubble(e); });
    });
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (dragMode || busy) return;
      if (canEverSlide) closeSlideTray(true);
      openMenuFor(wrap, btn, getUrl, startDownload, isGif);
    });

    return wrap;
  }

  function cleanXStatusUrl(raw) {
    if (!raw || !/^https?:\/\//i.test(raw)) return "";
    try {
      const u = new URL(raw);
      u.pathname = u.pathname.replace(/\/(photo|video)\/\d+.*$/i, "").replace(/\/analytics.*$/i, "");
      u.search = "";
      u.hash = "";
      return u.toString();
    } catch {
      return raw.split("/photo/")[0].split("/video/")[0].split("?")[0];
    }
  }

  function extractIgShortcodeUrl(rawUrl) {
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return "";
    try {
      const u = new URL(rawUrl, location.origin);
      if (!/(^|\.)instagram\.com$/i.test(u.hostname)) return "";
      const p = u.pathname;
      if (/^\/reels\/(audio|videos|effects|trending|saved)\b/i.test(p) || /^\/reels?\/?$/i.test(p)) return "";
      const m = p.match(/^\/(?:[^/]+\/)?(reel|reels|p)\/([A-Za-z0-9_-]{5,})(?:\/|$)/i);
      if (!m) return "";
      const code = m[2];
      if (/^(audio|videos|effects|trending|saved)$/i.test(code)) return "";
      const kind = m[1].toLowerCase() === "p" ? "p" : "reel";
      return `https://www.instagram.com/${kind}/${code}/`;
    } catch {
      return "";
    }
  }

  function findBestIgShortcodeInScope(scope, refEl) {
    if (!scope || scope === document.body || scope === document.documentElement) return "";
    const rr = refEl?.getBoundingClientRect?.() || { top: 0, height: 0 };
    const refMidY = rr.top + rr.height / 2;
    const byUrl = new Map();

    scope.querySelectorAll("a[href]").forEach((a) => {
      const normalized = extractIgShortcodeUrl(a.href);
      if (!normalized) return;
      const hasTime = Boolean(a.querySelector("time"));
      const ar = a.getBoundingClientRect();
      const dist = rr.height > 0 && ar.height > 0 ? Math.abs((ar.top + ar.height / 2) - refMidY) : 99999;
      const prev = byUrl.get(normalized);
      if (!prev) {
        byUrl.set(normalized, { url: normalized, hasTime, dist });
      } else {
        prev.hasTime = prev.hasTime || hasTime;
        prev.dist = Math.min(prev.dist, dist);
      }
    });

    if (byUrl.size === 0) return "";
    const items = Array.from(byUrl.values());
    if (items.length === 1) return items[0].url;
    items.sort((a, b) => (Number(b.hasTime) - Number(a.hasTime)) || (a.dist - b.dist));
    return items[0].url;
  }

  function isGifMedia(el) {
    if (!el) return false;
    if (el.tagName === "IMG") return /\.gif(\?|$)/i.test(el.currentSrc || el.src || "");
    if (el.tagName === "VIDEO") {
      const src = (el.currentSrc || el.src || "").toLowerCase();
      const host = location.hostname.toLowerCase();
      if (/\.gifv?(\?|$)|tweet_video|giphy|tenor/.test(src)) return true;
      if (host.includes("giphy.") || host.includes("tenor.")) return true;
      if (host.includes("x.com") || host.includes("twitter.com")) {
        const photoBox = el.closest('[data-testid="tweetPhoto"]');
        if (photoBox && Array.from(photoBox.querySelectorAll("span")).some((s) => s.textContent?.trim() === "GIF")) {
          return true;
        }
        return false;
      }
    }
    return false;
  }

  function isAudioOnlySrc(url) {
    const lower = url.toLowerCase();
    return /mime=audio|audio_only|\/audio\//i.test(lower) || /[?&]itag=(139|140|141|249|250|251)(&|$)/i.test(lower) || /\.(m4a|mp3|opus|ogg|aac)(\?|$)/i.test(lower);
  }

  function directMediaSrc(el) {
    if (!el) return null;
    if (el.tagName === "IMG") {
      const s = el.currentSrc || el.src;
      return s && /^https?:\/\//i.test(s) ? s : null;
    }
    const candidates = [el.currentSrc, el.src];
    el.querySelectorAll("source").forEach((s) => candidates.push(s.src));
    for (const c of candidates) {
      if (!c || c.startsWith("blob:") || c.startsWith("data:")) continue;
      if (isAudioOnlySrc(c)) continue;
      if (/^https?:\/\//i.test(c) && /\.(mp4|webm|m3u8|mov|gif)(\?|$)/i.test(c)) return c;
    }
    return null;
  }

  function resolveRule34Url(media) {
    const origLink = Array.from(document.querySelectorAll("a")).find(
      (a) => /^\s*original\s+image\s*$/i.test(a.textContent || "") && /^https?:\/\//i.test(a.href || "")
    );
    if (origLink?.href) return origLink.href;
    return directMediaSrc(media) || location.href;
  }

  function resolveVideoUrl(video, extraCard = null) {
    const host = location.hostname;
    if (host.includes("youtube.com")) {
      if (location.pathname.startsWith("/shorts/") || location.pathname.startsWith("/watch")) return location.href.split("?")[0] + (location.pathname.startsWith("/watch") ? location.search : "");
      const card = video.closest("ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer");
      return card?.querySelector('a#thumbnail[href*="/watch"], a[href*="/shorts/"]')?.href || location.href;
    }
    if (host.includes("x.com") || host.includes("twitter.com")) {
      const article = video.closest('article[data-testid="tweet"]');
      if (article) {
        const timeLinks = Array.from(article.querySelectorAll("a time"))
          .map((t) => t.closest("a"))
          .filter((a) => a && a.href && !a.closest('[data-testid="quoteTweet"]'));
        if (timeLinks[0]?.href) return cleanXStatusUrl(timeLinks[0].href);
        const anyStatus = Array.from(article.querySelectorAll('a[href*="/status/"]')).find(
          (a) => !a.closest('[data-testid="quoteTweet"]')
        );
        if (anyStatus?.href) return cleanXStatusUrl(anyStatus.href);
      }
      if (location.pathname.includes("/status/")) return cleanXStatusUrl(location.href);
      return directMediaSrc(video) || "";
    }
    if (host.includes("reddit.com")) {
      const post = video.closest?.("shreddit-post");
      const pl = post?.getAttribute("permalink");
      return pl ? `https://www.reddit.com${pl}` : directMediaSrc(video) || location.href;
    }
    if (host.includes("instagram.com")) {
      const locShort = extractIgShortcodeUrl(location.href);
      const card = extraCard || video.closest("article, div[role='dialog']");
      const inValidScope = card && card !== document.body && card !== document.documentElement;

      if (inValidScope && card.tagName === "ARTICLE") {
        const scoped = findBestIgShortcodeInScope(card, video);
        if (scoped) return scoped;
      }
      if (locShort) return locShort;
      if (inValidScope) {
        const scoped = findBestIgShortcodeInScope(card, video);
        if (scoped) return scoped;
      }
      return directMediaSrc(video) || "";
    }
    if (host.includes("rule34")) return resolveRule34Url(video);
    if (host.includes("pornhub.")) return location.href;
    return directMediaSrc(video) || location.href;
  }

  function getYouTubeTargetBar() {
    const candidates = [
      document.querySelector("ytd-watch-metadata #actions-inner ytd-menu-renderer #top-level-buttons-computed"),
      document.querySelector("ytd-watch-metadata #top-level-buttons-computed"),
      document.querySelector("#actions #top-level-buttons-computed"),
      document.querySelector("ytd-watch-metadata #actions-inner"),
    ];
    return candidates.find((el) => el && el.offsetParent !== null) || candidates.find(Boolean) || null;
  }

  function injectYouTubeBar() {
    if (!location.pathname.startsWith("/watch")) {
      document.querySelectorAll(".bdv-yt-main").forEach((el) => el.remove());
      restoreNativeYouTubeDownload();
      return;
    }
    ensureYouTubeStyle();
    hideNativeYouTubeDownload();
    document.querySelectorAll("ytd-watch-metadata [data-bdv-injected]:not(.bdv-yt-main)").forEach((el) => el.remove());
    const bar = getYouTubeTargetBar();
    if (!bar) return;
    const existing = Array.from(document.querySelectorAll(".bdv-yt-main"));
    if (existing.length > 0) {
      const primary = existing[0];
      existing.slice(1).forEach((el) => el.remove());
      if (primary.parentElement !== bar) bar.appendChild(primary);
      return;
    }
    bar.appendChild(createButton(() => location.href, { ytMain: true }));
  }

  function getShortsActionContainer(reel) {
    const candidates = [
      reel.querySelector("reel-action-bar-view-model #button-bar"),
      reel.querySelector("reel-action-bar-view-model"),
      reel.querySelector("ytd-reel-player-overlay-renderer #actions"),
      reel.querySelector("#actions"),
    ];
    return candidates.find((el) => el && el.offsetParent !== null) || candidates.find(Boolean) || null;
  }

  function injectYouTubeShortsBar() {
    const reels = Array.from(document.querySelectorAll("ytd-reel-video-renderer"));
    if (reels.length === 0) {
      const activeActions = document.querySelector("ytd-shorts reel-action-bar-view-model, ytd-shorts #actions");
      if (!activeActions) return false;
      if (activeActions.querySelector(".bdv-yt-short")) return true;
      activeActions.appendChild(createButton(() => location.href.split("?")[0], { ytShort: true }));
      return true;
    }

    let injectedAny = false;
    reels.forEach((reel) => {
      const actions = getShortsActionContainer(reel);
      if (!actions) return;
      if (actions.querySelector(".bdv-yt-short")) {
        injectedAny = true;
        return;
      }

      const getShortUrl = () => {
        const link = reel.querySelector('a[href*="/shorts/"]')?.href;
        if (link && /^https?:\/\//i.test(link)) return link.split("?")[0];
        return location.href.split("?")[0];
      };

      const wrap = createButton(getShortUrl, { ytShort: true });

      const shareBtn =
        actions.querySelector("#share-button") ||
        Array.from(actions.querySelectorAll("button[aria-label], [aria-label]")).find((el) =>
          /^(paylaş|share|bu videoyu paylaş|share this video)$/i.test((el.getAttribute("aria-label") || "").trim())
        );

      if (shareBtn) {
        let slot = shareBtn;
        while (slot && slot.parentElement && slot.parentElement !== actions) {
          slot = slot.parentElement;
        }
        if (slot && slot.parentElement === actions) {
          actions.insertBefore(wrap, slot.nextSibling);
          injectedAny = true;
          return;
        }
      }

      const menuBtn = actions.querySelector("#menu-button, ytd-menu-renderer");
      if (menuBtn && menuBtn.parentElement === actions) {
        actions.insertBefore(wrap, menuBtn);
      } else {
        actions.appendChild(wrap);
      }
      injectedAny = true;
    });
    return injectedAny;
  }

  function findIgActionControls(root, pattern, { onlySvg = false } = {}) {
    const out = [];
    const seen = new Set();
    const list = onlySvg
      ? root.querySelectorAll("svg")
      : root.querySelectorAll("svg, div[role='button'], button");
    list.forEach((el) => {
      const lbl = getIconLabel(el);
      if (!lbl || !pattern.test(lbl)) return;
      const ctrl = el.closest('div[role="button"], button') || el;
      if (seen.has(ctrl)) return;
      const r = (ctrl.querySelector?.("svg") || ctrl).getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      seen.add(ctrl);
      out.push(ctrl);
    });
    return out;
  }

  function findIgSaveControls(root) {
    let saves = findIgActionControls(root, /kaydet|save|bookmark|koleksiyon/i).filter((el) => {
      const lbl = getIconLabel(el.querySelector?.("svg") || el);
      return !/taslak|draft|ayar|setting|kaydedildi.*profil/i.test(lbl);
    });
    if (saves.length === 0) {
      saves = findIgActionControls(root, /^(kaldır|remove|kaydedilenlerden kaldır)$/i, { onlySvg: true });
    }
    return saves;
  }

  function findIgShareControls(root) {
    return findIgActionControls(root, /paylaş|share|gönderiyi paylaş|share post|direct|gönder/i);
  }

  function positionIgFeedIcon(wrap, row, saveBtn) {
    const saveSvg = saveBtn.querySelector?.("svg") || saveBtn;
    const rr = row.getBoundingClientRect();
    const sr = saveSvg.getBoundingClientRect();
    if (rr.width === 0 || sr.width === 0) return;
    const gap = 14;
    const rightPx = Math.max(0, rr.right - sr.left + gap);
    const centerY = (sr.top + sr.height / 2) - rr.top;
    wrap.style.position = "absolute";
    wrap.style.right = `${Math.round(rightPx)}px`;
    wrap.style.left = "auto";
    wrap.style.top = `${Math.round(centerY)}px`;
    wrap.style.bottom = "auto";
    wrap.style.transform = "translateY(-50%)";
    wrap.style.margin = "0";
  }

  function refreshIgFeedIcons() {
    for (const [wrap, info] of igFeedIcons.entries()) {
      if (!wrap.isConnected || !info.saveBtn.isConnected || !info.row.isConnected) {
        wrap.remove();
        igFeedIcons.delete(wrap);
      } else {
        positionIgFeedIcon(wrap, info.row, info.saveBtn);
      }
    }
  }

  function injectInstagramFeedBar() {
    refreshIgFeedIcons();
    let injectedAny = false;
    const scopes = Array.from(document.querySelectorAll("article"));
    document.querySelectorAll('div[role="dialog"]').forEach((d) => {
      if (d.querySelector('video, img[src*=".gif"]') && findIgSaveControls(d).length > 0) scopes.push(d);
    });
    if (scopes.length === 0 && /^\/p\/[^/]+/.test(location.pathname)) {
      const main = document.querySelector("main");
      if (main) scopes.push(main);
    }

    scopes.forEach((scope) => {
      if (scope.querySelector(".bdv-ig-feed")) { injectedAny = true; return; }
      const media = scope.querySelector('video, img[src*=".gif"]');
      if (!media) return;
      const mr = media.getBoundingClientRect();

      const saveBtns = findIgSaveControls(scope);
      const belowSaves = saveBtns.filter((b) => b.getBoundingClientRect().top >= mr.bottom - 35);
      const saveBtn = belowSaves[0] || saveBtns[0];
      if (!saveBtn) return;

      const sr = saveBtn.getBoundingClientRect();
      const otherControls = findIgActionControls(scope, /beğen|like|yorum|comment|paylaş|share|yeniden|repost/i)
        .filter((b) => Math.abs(b.getBoundingClientRect().top - sr.top) < 40 && b.getBoundingClientRect().left < sr.left);

      const row = (otherControls[0] && findLowestCommonAncestor(otherControls[0], saveBtn)) || saveBtn.parentElement;
      if (!row || row === document.body) return;

      const rowCs = getComputedStyle(row);
      if (rowCs.position === "static") row.style.position = "relative";
      if (rowCs.overflow === "hidden") row.style.overflow = "visible";

      const wrap = createButton(() => resolveVideoUrl(media, scope), {
        isGif: isGifMedia(media),
        iconOnly: true,
        extraClass: "bdv-ig-feed",
      });
      row.appendChild(wrap);
      igFeedIcons.set(wrap, { row, saveBtn });
      positionIgFeedIcon(wrap, row, saveBtn);
      injectedAny = true;
    });
    return injectedAny;
  }

  function injectInstagramReelsBar() {
    const videos = Array.from(document.querySelectorAll("video"));
    const allSaves = findIgSaveControls(document);
    const allShares = findIgShareControls(document);
    let injectedAny = false;

    videos.forEach((video) => {
      const vr = video.getBoundingClientRect();
      if (vr.width < 150 || vr.height < 180) return;

      let saveBtn = allSaves.find((b) => {
        const br = b.getBoundingClientRect();
        return br.left >= vr.right - 80 && br.left <= vr.right + 180 && br.top >= vr.top - 60 && br.bottom <= vr.bottom + 100;
      });
      if (!saveBtn) {
        saveBtn = allSaves.find((b) => {
          const br = b.getBoundingClientRect();
          return br.left >= vr.left + vr.width * 0.6 && br.left <= vr.right + 180 && br.top >= vr.top - 60 && br.bottom <= vr.bottom + 100;
        });
      }
      if (!saveBtn) return;

      const sr = saveBtn.getBoundingClientRect();
      const shareBtn = allShares
        .filter((b) => {
          const br = b.getBoundingClientRect();
          return Math.abs(br.left - sr.left) < 44 && br.top < sr.top && (sr.top - br.bottom) < 200;
        })
        .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];

      let col = shareBtn ? findLowestCommonAncestor(shareBtn, saveBtn) : null;
      if (!col || col === document.body) {
        let cur = saveBtn.parentElement;
        for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
          const cs = getComputedStyle(cur);
          if (cs.display.includes("flex") && cs.flexDirection.startsWith("column") && cur.children.length >= 3) {
            col = cur;
            break;
          }
          cur = cur.parentElement;
        }
      }
      if (!col || col === document.body) return;

      if (col.querySelector(".bdv-ig-reel")) {
        const oldOv = videoOverlays.get(video);
        if (oldOv) { oldOv.remove(); videoOverlays.delete(video); }
        injectedAny = true;
        return;
      }

      let slot = saveBtn;
      while (slot && slot.parentElement && slot.parentElement !== col) {
        slot = slot.parentElement;
      }
      if (!slot || slot.parentElement !== col) return;

      const card = findLowestCommonAncestor(video, col);
      const wrap = createButton(() => resolveVideoUrl(video, card), {
        isGif: isGifMedia(video),
        iconOnly: true,
        extraClass: "bdv-ig-reel",
      });

      const gap = parseFloat(getComputedStyle(col).rowGap || getComputedStyle(col).gap || "0");
      wrap.style.margin = gap >= 10 ? "0" : "6px 0";

      col.insertBefore(wrap, slot);

      const oldOv = videoOverlays.get(video);
      if (oldOv) { oldOv.remove(); videoOverlays.delete(video); }
      injectedAny = true;
    });

    if (!injectedAny) {
      injectedAny = Array.from(document.querySelectorAll(".bdv-ig-reel")).some((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < (window.innerHeight || 1000);
      });
    }
    return injectedAny;
  }

  const X_LEFT_ARIA_RE = /yan[ıiİI]t|reply|yeniden|repost|retweet|be[ğgĞG]en|like/i;
  const X_RIGHT_ARIA_RE = /yer\s*[iıİI][şsŞS]aret|bookmark|payla[şsŞS]|share|kaydet|saved/i;

  function isXLeftBtn(btn) {
    if (!btn) return false;
    const tid = btn.getAttribute("data-testid") || "";
    if (/^(reply|retweet|unretweet|like|unlike)$/i.test(tid)) return true;
    return X_LEFT_ARIA_RE.test(btn.getAttribute("aria-label") || "");
  }

  function isXRightBtn(btn) {
    if (!btn) return false;
    const tid = btn.getAttribute("data-testid") || "";
    if (/^(bookmark|removeBookmark|share)$/i.test(tid)) return true;
    return X_RIGHT_ARIA_RE.test(btn.getAttribute("aria-label") || "");
  }

  function getLowestCommonAncestor(a, b, limit) {
    const seen = new Set();
    let cur = a;
    while (cur && cur !== limit?.parentElement) {
      seen.add(cur);
      cur = cur.parentElement;
    }
    cur = b;
    while (cur && cur !== limit?.parentElement) {
      if (seen.has(cur)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function isHorizontalFlex(el) {
    if (!el) return false;
    const st = getComputedStyle(el);
    return (st.display === "flex" || st.display === "inline-flex") && st.flexDirection !== "column";
  }

  function findXTweetContainerAndGroup(videoEl) {
    const isActionGroup = (g) => {
      if (!g) return false;
      const btns = Array.from(g.querySelectorAll("button"));
      return btns.some((b) => isXLeftBtn(b) || isXRightBtn(b));
    };

    const article = videoEl.closest("article");
    if (article) {
      const matched = Array.from(article.querySelectorAll('[role="group"]')).filter(isActionGroup);
      if (matched.length > 0) {
        return { container: article, group: matched[matched.length - 1] };
      }
    }

    let cur = videoEl;
    for (let depth = 0; depth < 18 && cur && cur !== document.body; depth++) {
      cur = cur.parentElement;
      if (!cur) break;
      const matched = Array.from(cur.querySelectorAll('[role="group"]')).filter(isActionGroup);
      if (matched.length > 0) {
        return { container: cur, group: matched[matched.length - 1] };
      }
    }
    return null;
  }

  function injectXBar() {
    let injectedAny = false;
    const seenGroups = new Set();
    const candidates = document.querySelectorAll("video");

    candidates.forEach((media) => {
      const found = findXTweetContainerAndGroup(media);
      if (!found) return;
      const { container, group } = found;
      if (seenGroups.has(group)) return;
      seenGroups.add(group);
      if (group.querySelector("[data-bdv-injected], .bdv-x-icon") || container.querySelector(".bdv-x-icon")) {
        injectedAny = true;
        return;
      }

      const getTweetUrl = () => {
        const timeLinks = Array.from(container.querySelectorAll("a time"))
          .map((t) => t.closest("a"))
          .filter((a) => a && a.href && !a.closest('[data-testid="quoteTweet"]'));
        if (timeLinks[0]?.href) return cleanXStatusUrl(timeLinks[0].href);
        const anyStatus = Array.from(container.querySelectorAll('a[href*="/status/"]')).find(
          (a) => !a.closest('[data-testid="quoteTweet"]')
        );
        return cleanXStatusUrl(anyStatus?.href || (location.pathname.includes("/status/") ? location.href : ""));
      };

      const wrap = createButton(getTweetUrl, {
        compact: true,
        iconOnly: true,
        isGif: isGifMedia(media),
        extraClass: "bdv-x-icon",
      });

      const leftBtns = Array.from(group.querySelectorAll("button")).filter(isXLeftBtn);
      let rightBtns = Array.from(group.querySelectorAll("button")).filter(isXRightBtn);
      if (rightBtns.length === 0) {
        const gRect = group.getBoundingClientRect();
        rightBtns = Array.from(container.querySelectorAll("button")).filter((b) => {
          if (!isXRightBtn(b)) return false;
          const bRect = b.getBoundingClientRect();
          return gRect.height === 0 || bRect.height === 0 || Math.abs(bRect.top - gRect.top) < 40;
        });
      }

      let placed = false;
      if (rightBtns.length > 0 && leftBtns.length > 0) {
        const targetRight = rightBtns[0];
        const lastLeft = leftBtns[leftBtns.length - 1];
        const row = getLowestCommonAncestor(lastLeft, targetRight, container) || group;

        let leftCell = lastLeft;
        while (leftCell.parentElement && leftCell.parentElement !== row) leftCell = leftCell.parentElement;

        let rightCell = targetRight;
        while (rightCell.parentElement && rightCell.parentElement !== row) rightCell = rightCell.parentElement;

        if (rightCell.parentElement === row && leftCell.parentElement === row && rightCell !== leftCell) {
          let beforeNode = rightCell;
          while (
            beforeNode.previousElementSibling &&
            beforeNode.previousElementSibling !== leftCell &&
            beforeNode.previousElementSibling.querySelector("button") &&
            !Array.from(beforeNode.previousElementSibling.querySelectorAll("button")).some(isXLeftBtn)
          ) {
            beforeNode = beforeNode.previousElementSibling;
          }

          if (beforeNode === rightCell) {
            let inner = rightCell;
            while (
              inner.children.length === 1 &&
              inner.firstElementChild.tagName !== "BUTTON" &&
              inner.firstElementChild.querySelector("button")
            ) {
              inner = inner.firstElementChild;
            }
            if (inner.querySelectorAll("button").length >= 2 && isHorizontalFlex(inner)) {
              inner.insertBefore(wrap, inner.firstElementChild);
              placed = true;
            }
          }
          if (!placed && beforeNode.parentElement === row) {
            row.insertBefore(wrap, beforeNode);
            placed = true;
          }
        }
      }

      if (!placed) {
        const lastChild = group.lastElementChild;
        if (lastChild && lastChild.querySelectorAll("button").length >= 2 && isHorizontalFlex(lastChild)) {
          lastChild.insertBefore(wrap, lastChild.firstElementChild);
        } else {
          group.appendChild(wrap);
        }
      }
      injectedAny = true;
    });
    return injectedAny;
  }

  function findRedditShareInPost(post) {
    const candidates = queryAllDeep(
      post,
      'shreddit-post-share-button, [slot="share-button"], button[aria-label*="share" i], button[aria-label*="paylaş" i], button'
    );
    return candidates.find((el) => {
      const tag = el.tagName;
      if (tag === "SHREDDIT-POST-SHARE-BUTTON" || el.getAttribute("slot") === "share-button") return true;
      const lbl = (el.getAttribute("aria-label") || el.textContent || "").trim();
      return /^(share|paylaş)$/i.test(lbl);
    }) || null;
  }

  function injectRedditBar() {
    for (const [post, wrap] of redditInjected.entries()) {
      if (!post.isConnected || !wrap.isConnected) {
        wrap.remove();
        redditInjected.delete(post);
      }
    }

    let injectedAny = false;
    const posts = document.querySelectorAll("shreddit-post");
    posts.forEach((post) => {
      if (redditInjected.has(post) && redditInjected.get(post)?.isConnected) {
        injectedAny = true;
        return;
      }
      const postType = (post.getAttribute("post-type") || "").toLowerCase();
      const contentHref = (post.getAttribute("content-href") || "").toLowerCase();
      const mediaList = queryAllDeep(post, "video, shreddit-player, shreddit-player-2, img[src*='.gif']");
      const hasMedia =
        postType === "video" ||
        postType === "gif" ||
        /v\.redd\.it|\.gif(\?|$)|\.mp4(\?|$)|redgifs|gfycat/i.test(contentHref) ||
        mediaList.some((m) => m.tagName !== "IMG" || /\.gif(\?|$)/i.test(m.currentSrc || m.src || ""));
      if (!hasMedia) return;

      const permalink = post.getAttribute("permalink");
      const getPostUrl = () => (permalink ? `https://www.reddit.com${permalink}` : location.href);
      const isGif = postType === "gif" || /\.gif(\?|$)/i.test(contentHref);

      const shareEl = findRedditShareInPost(post);
      const bar = shareEl?.parentElement || queryAllDeep(post, '[slot="action-bar"], .action-bar, [data-testid="action-row"]')[0];

      if (bar) {
        const rootNode = bar.getRootNode();
        if (rootNode instanceof ShadowRoot) ensureShadowStyle(rootNode);
        const wrap = createButton(getPostUrl, { compact: true, isGif });
        if (shareEl && shareEl.parentElement === bar) {
          bar.insertBefore(wrap, shareEl.nextSibling);
        } else {
          bar.appendChild(wrap);
        }
        redditInjected.set(post, wrap);
        injectedAny = true;
      } else if (mediaList[0]) {
        const target = mediaList[0];
        const anchor = target.parentElement || post;
        const rootNode = anchor.getRootNode();
        if (rootNode instanceof ShadowRoot) ensureShadowStyle(rootNode);
        if (getComputedStyle(anchor).position === "static") anchor.style.position = "relative";
        const wrap = createButton(getPostUrl, { compact: true, overlay: true, isGif, posCorner: "tl", extraClass: "bdv-reddit-fallback" });
        anchor.appendChild(wrap);
        redditInjected.set(post, wrap);
        injectedAny = true;
      }
    });

    if (posts.length === 0) {
      document.querySelectorAll(".thing[data-url]").forEach((thing) => {
        if (thing.querySelector("[data-bdv-injected]")) { injectedAny = true; return; }
        const dataUrl = thing.getAttribute("data-url") || "";
        if (!/v\.redd\.it|\.gif(\?|$)|\.mp4(\?|$)|redgifs|gfycat/i.test(dataUrl)) return;
        const list = thing.querySelector("ul.flat-list.buttons");
        if (!list) return;
        const permalink = thing.getAttribute("data-permalink");
        const li = document.createElement("li");
        li.appendChild(createButton(() => (permalink ? `https://www.reddit.com${permalink}` : dataUrl), { compact: true }));
        list.appendChild(li);
        injectedAny = true;
      });
    }
    return injectedAny;
  }

  function getRule34Media() {
    return (
      document.querySelector("#gelcomVideoPlayer") ||
      document.querySelector("#image") ||
      document.querySelector("#post-view video") ||
      document.querySelector(".content video")
    );
  }

  function injectRule34Bar() {
    const media = getRule34Media();
    if (!media) return false;
    if (document.querySelector(".bdv-rule34-bar")) return true;
    const holder = document.createElement("div");
    holder.className = "bdv-rule34-bar";
    const wrap = createButton(() => resolveRule34Url(media), { compact: true, isGif: isGifMedia(media) });
    holder.appendChild(wrap);

    const postView = document.querySelector("#post-view");
    const contentEl = document.querySelector("#content");
    if (postView) postView.insertBefore(holder, postView.firstChild);
    else if (contentEl) contentEl.insertBefore(holder, contentEl.firstChild);
    else if (media.parentElement) media.parentElement.insertBefore(holder, media);
    else return false;
    return true;
  }

  function injectPornhubBar() {
    if (document.querySelector("[data-bdv-injected].bdv-ph-bar")) return true;
    const actionRow =
      document.querySelector(".video-actions-menu, .video-actions-tabs, #player + .video-wrapper .video-actions-menu") ||
      Array.from(document.querySelectorAll("div, ul")).find((el) => {
        const t = (el.textContent || "").toLowerCase();
        return el.children.length >= 2 && el.children.length <= 12 && (t.includes("share") || t.includes("paylaş")) && (t.includes("favorite") || t.includes("favori"));
      });
    if (!actionRow) return false;
    actionRow.appendChild(createButton(() => location.href, { compact: true, extraClass: "bdv-ph-bar" }));
    return true;
  }

  function hasSiteButtonCovering(el) {
    if (getEffectivePosMode() !== "auto") return false;
    const gKey = getToggleSiteKey();
    if (gKey === "youtube" && location.pathname.startsWith("/watch")) return true;
    const container = el.closest?.("article, shreddit-post, .thing, ytd-reel-video-renderer, #post-view");
    if (container) {
      if (container.querySelector?.("[data-bdv-injected]:not(.bdv-overlay), .bdv-rule34-bar")) return true;
      if (redditInjected.has(container) && redditInjected.get(container)?.isConnected) return true;
    }
    return false;
  }

  function findAnchorParent(el) {
    let p = el.parentElement;
    for (let i = 0; i < 3 && p; i++) {
      const style = getComputedStyle(p);
      if (style.display !== "contents" && p.tagName !== "PICTURE" && p.tagName !== "BODY" && p.tagName !== "HTML") break;
      p = p.parentElement;
    }
    if (!p || p === document.body || p === document.documentElement) return null;

    if (location.hostname.includes("instagram.com") || location.hostname.includes("tiktok.com")) {
      const vr = el.getBoundingClientRect();
      let cur = p;
      for (let i = 0; i < 5 && cur.parentElement && cur.parentElement !== document.body; i++) {
        const parent = cur.parentElement;
        const pr = parent.getBoundingClientRect();
        if (pr.width > vr.width + 120 || pr.height > vr.height + 120) break;
        cur = parent;
      }
      p = cur;
    }
    return p;
  }

  function updateOverlayVisibility(el, wrap) {
    if (document.fullscreenElement) { wrap.style.display = "none"; return; }
    const r = el.getBoundingClientRect();
    const minW = el.tagName === "IMG" ? MIN_GIF_W : MIN_W;
    const minH = el.tagName === "IMG" ? MIN_GIF_H : MIN_H;
    wrap.style.display = r.width >= minW && r.height >= minH ? "inline-flex" : "none";
  }

  function resolveHtml5VideoUrl(video) {
    if (!video) return location.href;
    const candidates = [
      video.currentSrc,
      video.getAttribute("src"),
      video.src,
      video.getAttribute("data-src"),
      video.getAttribute("data-video-url"),
      ...Array.from(video.querySelectorAll("source")).map((s) => s.src || s.getAttribute("src")),
    ];
    for (const raw of candidates) {
      if (!raw) continue;
      const trimmed = String(raw).trim();
      if (!trimmed || /^blob:/i.test(trimmed) || /^data:/i.test(trimmed)) continue;
      try {
        const abs = new URL(trimmed, location.href).href;
        if (/^https?:\/\//i.test(abs)) return abs;
      } catch {}
    }
    const fallback = (typeof resolveVideoUrl === "function") ? resolveVideoUrl(video) : "";
    if (fallback && /^https?:\/\//i.test(fallback)) return fallback;
    return location.href;
  }

  function attachOverlay(el, getUrl, isGif, corner = "tl") {
    const anchor = findAnchorParent(el);
    if (!anchor) return;
    if (getComputedStyle(anchor).position === "static") anchor.style.position = "relative";
    const rootNode = anchor.getRootNode();
    if (rootNode instanceof ShadowRoot) ensureShadowStyle(rootNode);
    const wrap = createButton(getUrl, {
      compact: true,
      overlay: true,
      iconOnly: true,
      isGif,
      posCorner: corner,
      extraClass: "bdv-mini-icon",
    });
    const key = getSiteKey();
    if (customOffsets[key]) {
      wrap.classList.remove("bdv-pos-tl", "bdv-pos-tr", "bdv-pos-bl", "bdv-pos-br");
      wrap.style.left = `${customOffsets[key].leftPct}%`;
      wrap.style.top = `${customOffsets[key].topPct}%`;
      wrap.style.right = "auto";
      wrap.style.bottom = "auto";
    }
    enableDragOnOverlay(wrap, anchor);
    anchor.appendChild(wrap);
    videoOverlays.set(el, wrap);
    updateOverlayVisibility(el, wrap);
  }

  function syncVideoOverlays(corner = "tl") {
    if (!isCurrentSiteAllowed()) { clearAllOverlays(true); return; }
    for (const [el, wrap] of videoOverlays.entries()) {
      if (!el.isConnected || !wrap.isConnected || hasSiteButtonCovering(el)) {
        wrap.remove();
        videoOverlays.delete(el);
      }
    }
    document.querySelectorAll("video").forEach((video) => {
      if (hasSiteButtonCovering(video)) return;
      if (!videoOverlays.has(video)) attachOverlay(video, () => resolveHtml5VideoUrl(video), isGifMedia(video), corner);
      else updateOverlayVisibility(video, videoOverlays.get(video));
    });
    document.querySelectorAll('img[src*=".gif"]').forEach((img) => {
      if (!isGifMedia(img) || hasSiteButtonCovering(img)) return;
      if (!videoOverlays.has(img)) attachOverlay(img, () => directMediaSrc(img) || location.href, true, corner);
      else updateOverlayVisibility(img, videoOverlays.get(img));
    });
  }

  function parseDurationTextToSec(raw) {
    const clean = String(raw || "").trim();
    const m = clean.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (!m) return 0;
    const h = Number(m[1] || 0);
    const min = Number(m[2] || 0);
    const sec = Number(m[3] || 0);
    return h * 3600 + min * 60 + sec;
  }

  function upgradeMusicCoverUrl(raw) {
    const u = String(raw || "").trim();
    if (!u) return "";
    if (u.includes("i.scdn.co/image/")) {
      return u
        .replace("ab67616d000011eb", "ab67616d0000b273")
        .replace("ab67616d00004851", "ab67616d0000b273");
    }
    if (u.includes("mzstatic.com/image/thumb/")) {
      return u.replace(/\/\d+x\d+bb(\.[a-z0-9]+)(\?.*)?$/i, "/1000x1000bb$1$2");
    }
    return u;
  }

  function readSpotifyNowPlaying() {
    const bar =
      document.querySelector('aside[data-testid="now-playing-bar"], [data-testid="now-playing-bar"], footer') ||
      document;
    const ms = navigator.mediaSession?.metadata || null;
    const titleEl = bar.querySelector('[data-testid="context-item-link"], a[href*="/track/"]');
    const title = (titleEl?.textContent || ms?.title || "").trim();

    const artistNodes = Array.from(
      bar.querySelectorAll('[data-testid="context-item-info-artist"], a[href*="/artist/"]')
    );
    const artistList = [];
    artistNodes.forEach((a) => {
      const t = (a.textContent || "").trim();
      if (t && !artistList.some((x) => x.toLowerCase() === t.toLowerCase())) {
        artistList.push(t);
      }
    });
    const artist = artistList.join(", ") || (ms?.artist || "").trim();
    const album = (ms?.album || "").trim();

    const durText = bar.querySelector('[data-testid="playback-duration"]')?.textContent || "";
    const duration = parseDurationTextToSec(durText);

    const imgEl = bar.querySelector('[data-testid="now-playing-widget"] img, img');
    const coverRaw = imgEl?.src || ms?.artwork?.[ms.artwork.length - 1]?.src || ms?.artwork?.[0]?.src || "";
    const cover = upgradeMusicCoverUrl(coverRaw);

    const hrefRaw = titleEl?.getAttribute("href") || "";
    let url = location.href;
    if (/\/track\/[A-Za-z0-9]+/i.test(hrefRaw)) {
      try { url = new URL(hrefRaw, location.origin).toString(); } catch {}
    }

    return { url, title, artist, album, duration, cover };
  }

  function readAppleNowPlaying() {
    const ms = navigator.mediaSession?.metadata || null;
    let title = (ms?.title || "").trim();
    let artist = (ms?.artist || "").trim();
    const album = (ms?.album || "").trim();
    const msArt = ms?.artwork?.[ms.artwork.length - 1]?.src || ms?.artwork?.[0]?.src || "";
    let cover = upgradeMusicCoverUrl(msArt);

    if (!title) {
      const bar = document.querySelector(".player-bar__floating-player, .player-bar");
      const metaEl = bar?.querySelector('[data-testid="mini-player-metadata"], amp-lcd, .lcd__content');
      const lines = (metaEl?.innerText || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (lines[0]) title = lines[0];
      if (!artist && lines[1]) artist = lines[1];
      if (!cover) {
        const img = bar?.querySelector("img");
        if (img?.src) cover = upgradeMusicCoverUrl(img.src);
      }
    }

    return {
      url: location.href,
      title,
      artist,
      album,
      duration: 0,
      cover,
    };
  }

  function createMusicIconButton(getMeta, extraClass, source) {
    const wrap = document.createElement("div");
    wrap.className = `bdv-wrap bdv-ig-icon ${extraClass}`;
    wrap.dataset.bdvInjected = "1";
    applyThemeClasses(wrap);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bdv-btn";
    btn.setAttribute("aria-label", "Çalan şarkıyı en yüksek kalite indir");
    btn.title = "Şipşak — Çalan şarkıyı en yüksek kalite indir (320 kbps MP3 + kapak)";

    const bar = document.createElement("span");
    bar.className = "bdv-bar";

    const content = document.createElement("span");
    content.className = "bdv-content";
    content.innerHTML = `${DL_ICON}<span class="bdv-lbl">İndir</span><span class="bdv-pct">0%</span>`;
    const lbl = content.querySelector(".bdv-lbl");
    const pctEl = content.querySelector(".bdv-pct");

    btn.appendChild(bar);
    btn.appendChild(content);
    wrap.appendChild(btn);

    let pollTimer = null, resetTimer = null, busy = false;

    function resetBtn() {
      clearInterval(pollTimer);
      clearTimeout(resetTimer);
      busy = false;
      btn.classList.remove("bdv-working", "bdv-ok", "bdv-err");
      wrap.classList.remove("bdv-active");
      bar.style.width = "0%";
      lbl.textContent = "İndir";
      pctEl.textContent = "0%";
    }

    function setWorking(pct) {
      btn.classList.remove("bdv-ok", "bdv-err");
      btn.classList.add("bdv-working");
      wrap.classList.add("bdv-active");
      const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
      bar.style.width = `${safePct}%`;
      pctEl.textContent = `${safePct.toFixed(0)}%`;
    }

    function setFinished(ok) {
      clearInterval(pollTimer);
      busy = false;
      btn.classList.remove("bdv-working");
      btn.classList.toggle("bdv-ok", ok);
      btn.classList.toggle("bdv-err", !ok);
      bar.style.width = ok ? "100%" : "0%";
      lbl.textContent = ok ? "✓" : "!";
      resetTimer = setTimeout(resetBtn, ok ? 3200 : 4000);
    }

    function startPolling() {
      clearInterval(pollTimer);
      let ticks = 0, offlineHits = 0;
      pollTimer = setInterval(() => {
        ticks += 1;
        if (ticks > 360) { resetBtn(); return; }
        chrome.runtime.sendMessage({ type: "STATUS" }, (res) => {
          if (chrome.runtime.lastError || !res?.online || !res.data) {
            offlineHits += 1;
            if (offlineHits >= 4) resetBtn();
            return;
          }
          offlineHits = 0;
          const s = res.data;
          if (s.active) {
            setWorking(Number(s.percent || 0));
          } else if (s.last_ok) {
            setFinished(true);
            showToast(s.last_msg || "Şarkı indirildi!", "ok");
          } else if (s.last_error) {
            setFinished(false);
            showToast(s.last_error, "err", 5200);
          }
        });
      }, 600);
    }

    ["pointerdown", "mousedown", "pointerup", "mouseup"].forEach((ev) => {
      btn.addEventListener(ev, (e) => stopBubble(e));
    });

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;
      const meta = getMeta();
      if (!meta || !meta.title) {
        showToast("Şu an çalan şarkı bilgisi bulunamadı.", "err");
        return;
      }
      clearTimeout(resetTimer);
      busy = true;
      setWorking(4);
      const payload = {
        url: meta.url || location.href,
        title: meta.title,
        thumbnail: meta.cover || "",
        format: "audio",
        quality: "best",
        fps: "best",
        bitrate: "320K",
        music_artist: meta.artist || "",
        music_album: meta.album || "",
        music_duration: Math.max(0, Math.round(Number(meta.duration || 0))),
        source,
      };
      chrome.runtime.sendMessage({ type: "DOWNLOAD", payload }, (res) => {
        if (chrome.runtime.lastError) {
          setFinished(false);
          showToast("Eklentiyi chrome://extensions sayfasından yenile.", "err");
          return;
        }
        if (res?.ok) {
          setWorking(8);
          showToast(`Başlatıldı: ${meta.artist ? `${meta.artist} - ` : ""}${meta.title}`, "ok");
          startPolling();
        } else {
          setFinished(false);
          showToast(
            res?.offline ? "Şipşak uygulaması kapalı. Açıp tekrar dene." : res?.error || "İndirme başlatılamadı.",
            "err",
            5200
          );
        }
      });
    });

    return wrap;
  }

  function injectSpotifyBar() {
    const volBar = document.querySelector('[data-testid="volume-bar"]');
    const volBtn =
      volBar ||
      document.querySelector('[data-testid="volume-bar-toggle-mute-button"]') ||
      Array.from(document.querySelectorAll('aside[data-testid="now-playing-bar"] button[aria-label], footer button[aria-label]')).find((b) =>
        /(^|[^a-z])(volume|mute|sessiz|ses)([^a-z]|$)/i.test(b.getAttribute("aria-label") || "")
      );
    if (!volBtn) return false;

    const anchor = volBar && volBar.parentElement ? volBar : volBtn;
    const parent = anchor.parentElement;
    if (!parent) return false;

    const existing = document.querySelector(".bdv-sp-icon");
    if (existing) {
      if (existing.parentElement === parent && existing.nextElementSibling === anchor) return true;
      parent.insertBefore(existing, anchor);
      return true;
    }

    const wrap = createMusicIconButton(readSpotifyNowPlaying, "bdv-sp-icon", "spotify_button");
    parent.insertBefore(wrap, anchor);
    return true;
  }

  function findAppleMusicAnchor(bar) {
    const skip = bar.querySelector(".skip");
    if (skip && skip.parentElement) {
      return { parent: skip.parentElement, before: skip.nextSibling };
    }
    const playWrap = bar.querySelector("amp-playback-controls-play");
    if (playWrap && playWrap.parentElement) {
      return { parent: playWrap.parentElement, before: playWrap };
    }
    return { parent: bar, before: null };
  }

  function computeAppleFloatRightPx(bar, barRect) {
    const ctrlRe = /(^|[^a-z])(volume|mute|ses|sessiz|up\s*next|queue|s[ıi]ra|lyrics|s[öo]z)([^a-z]|$)/i;
    const moreRe = /(^|[^a-z])(more|daha fazla|options|se[çc]enek|contextual|actions)([^a-z]|$)/i;
    const rawEls = queryAllDeep(bar, 'button, [role="button"], amp-playback-controls-volume').filter((el) => {
      if (el.closest(".bdv-wrap")) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 14 || r.height < 14 || r.width > 54) return false;
      const st = getComputedStyle(el);
      return st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity || 1) > 0.05;
    });

    const moreEls = rawEls.filter((el) => {
      const s = `${el.getAttribute("aria-label") || ""} ${el.getAttribute("data-testid") || ""} ${String(el.className || "")}`;
      return moreRe.test(s);
    });

    let rightCtrls = rawEls.filter((el) => {
      if (moreEls.includes(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.left < barRect.left + barRect.width * 0.52) return false;
      const s = `${el.tagName} ${el.getAttribute("aria-label") || ""} ${el.getAttribute("data-testid") || ""} ${String(el.className || "")}`;
      return ctrlRe.test(s);
    });

    if (rightCtrls.length === 0) {
      rightCtrls = rawEls.filter((el) => {
        if (moreEls.includes(el)) return false;
        const r = el.getBoundingClientRect();
        return r.left >= barRect.right - 220 && r.right <= barRect.right + 16;
      });
    }

    const iconSize = 28;
    let rightPx = 140;
    if (rightCtrls.length > 0) {
      const leftEdge = Math.min(...rightCtrls.map((el) => el.getBoundingClientRect().left));
      rightPx = Math.round(barRect.right - leftEdge + 6);

      const nearbyMore = moreEls
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.right <= leftEdge + 4 && r.right >= leftEdge - 95)
        .sort((a, b) => b.right - a.right)[0];

      if (nearbyMore) {
        const gap = leftEdge - nearbyMore.right;
        if (gap >= iconSize + 6) {
          rightPx = Math.round(barRect.right - leftEdge + (gap - iconSize) / 2);
        } else {
          rightPx = Math.round(barRect.right - nearbyMore.left + 6);
        }
      }
    }

    const maxRight = Math.max(16, Math.round(barRect.width - iconSize - 14));
    return Math.max(14, Math.min(maxRight, rightPx));
  }

  function injectAppleMusicBar() {
    const bar = document.querySelector(".player-bar__floating-player, .player-bar");
    if (!bar) return false;
    const barRect = bar.getBoundingClientRect();
    if (barRect.width < 120 || barRect.height < 24) return false;

    const isMini = bar.classList.contains("player-bar--mini-player") || barRect.width < 520;
    let wrap = queryAllDeep(bar, ".bdv-am-icon")[0] || document.querySelector(".bdv-am-icon");
    if (!wrap) {
      wrap = createMusicIconButton(readAppleNowPlaying, "bdv-am-icon", "apple_music_button");
    }

    if (!isMini) {
      if (getComputedStyle(bar).position === "static") {
        bar.style.position = "relative";
      }
      wrap.classList.add("bdv-am-float");
      wrap.dataset.bdvAmMode = "float";
      if (wrap.parentElement !== bar) {
        bar.appendChild(wrap);
      }
      const nextRight = `${computeAppleFloatRightPx(bar, barRect)}px`;
      if (wrap.style.right !== nextRight) {
        wrap.style.right = nextRight;
      }
      return true;
    }

    wrap.classList.remove("bdv-am-float");
    wrap.style.removeProperty("right");
    wrap.dataset.bdvAmMode = "mini";

    const spot = findAppleMusicAnchor(bar);
    if (!spot?.parent) return false;
    const rootNode = spot.parent.getRootNode();
    if (rootNode && rootNode !== document && rootNode.host) {
      ensureShadowStyle(rootNode);
    }
    if (wrap.parentElement !== spot.parent || (spot.before ? wrap.nextSibling !== spot.before : wrap !== spot.parent.lastElementChild)) {
      if (spot.before) spot.parent.insertBefore(wrap, spot.before);
      else spot.parent.appendChild(wrap);
    }
    return true;
  }

  function isAppleMusicPlaylistPage() {
    return /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:library\/)?playlist\//i.test(location.pathname);
  }

  function sendBdvDownload(payload) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "DOWNLOAD", payload }, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, runtimeErr: true });
          return;
        }
        resolve(res || { ok: false, error: "Yanıt alınamadı." });
      });
    });
  }

  function collectAppleMusicPlaylistTracks() {
    const baseUrl = location.href.split("#")[0];
    const playlistName = (
      document.querySelector('[data-testid="non-editable-product-title"], .headings__title, main h1, h1')?.textContent ||
      "Apple Music Playlist"
    ).trim();
    const headerImg = document.querySelector(".headings img, .artwork-component img, main header img");
    const playlistCover = upgradeMusicCoverUrl(headerImg?.currentSrc || headerImg?.src || "");

    const rows = Array.from(document.querySelectorAll('[data-testid="track-list-item"], .songs-list-row'));
    const seen = new Set();
    const tracks = [];

    rows.forEach((row, idx) => {
      const r = row.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;

      const titleEl = row.querySelector('[data-testid="track-title"], .songs-list-row__song-name');
      const title = (titleEl?.getAttribute("aria-label") || titleEl?.textContent || "").trim();
      if (!title) return;

      let artist = "";
      const artistLinks = Array.from(
        row.querySelectorAll('.songs-list-row__by-line a, [data-testid="track-column-secondary"] a, a[href*="/artist/"]')
      );
      if (artistLinks.length > 0) {
        const list = [];
        artistLinks.forEach((a) => {
          const t = (a.textContent || "").trim();
          if (t && !list.some((x) => x.toLowerCase() === t.toLowerCase())) list.push(t);
        });
        artist = list.join(", ");
      }
      if (!artist) {
        const secEl = row.querySelector('.songs-list-row__by-line, [data-testid="track-column-secondary"], .songs-list-row__col--secondary');
        artist = (secEl?.textContent || "").replace(/\s+/g, " ").trim();
      }
      if (!artist) {
        const rowAria = (row.getAttribute("aria-label") || "").trim();
        if (rowAria.toLowerCase().startsWith(`${title.toLowerCase()},`)) {
          artist = rowAria.slice(title.length + 1).trim();
        }
      }

      const albumEl = row.querySelector('[data-testid="track-column-tertiary"], .songs-list-row__col--tertiary');
      const album = (albumEl?.textContent || "").replace(/\s+/g, " ").trim() || playlistName;

      let duration = 0;
      const durEl = row.querySelector('[data-testid="track-duration"], .songs-list-row__length, time');
      if (durEl?.textContent) {
        duration = parseDurationTextToSec(durEl.textContent);
      }
      if (!duration) {
        const m = (row.textContent || "").match(/\b(\d{1,2}:\d{2})\b/);
        if (m) duration = parseDurationTextToSec(m[1]);
      }

      const rowImg = row.querySelector("img");
      const cover = upgradeMusicCoverUrl(rowImg?.currentSrc || rowImg?.src || "") || playlistCover;

      const songLink = row.querySelector('a[href*="/song/"], a[href*="?i="]');
      let trackUrl = `${baseUrl}#track=${idx + 1}`;
      if (songLink?.getAttribute("href")) {
        try {
          trackUrl = new URL(songLink.getAttribute("href"), location.origin).toString();
        } catch {}
      }

      const sig = `${title.toLowerCase()}||${artist.toLowerCase()}`;
      if (seen.has(sig)) return;
      seen.add(sig);

      tracks.push({ url: trackUrl, title, artist, album, duration, cover });
    });

    return { playlistName, tracks };
  }

  function createAppleMusicPlaylistButton() {
    const wrap = document.createElement("div");
    wrap.className = "bdv-wrap bdv-ig-icon bdv-am-pl-icon";
    wrap.dataset.bdvInjected = "1";
    wrap.dataset.bdvPlPath = location.pathname;
    applyThemeClasses(wrap);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bdv-btn";
    btn.setAttribute("aria-label", "Çalma listesini indir");
    btn.title = "Şipşak — Çalma listesindeki tüm şarkıları indir (320 kbps MP3 + kapak)";

    const bar = document.createElement("span");
    bar.className = "bdv-bar";

    const content = document.createElement("span");
    content.className = "bdv-content";
    content.innerHTML = `${DL_ICON}<span class="bdv-lbl">Liste</span><span class="bdv-pct">0/0</span>`;
    const lbl = content.querySelector(".bdv-lbl");
    const pctEl = content.querySelector(".bdv-pct");

    btn.appendChild(bar);
    btn.appendChild(content);
    wrap.appendChild(btn);

    let busy = false;
    let resetTimer = null;

    function resetBtn() {
      clearTimeout(resetTimer);
      busy = false;
      btn.classList.remove("bdv-working", "bdv-ok", "bdv-err");
      wrap.classList.remove("bdv-active");
      bar.style.width = "0%";
      lbl.textContent = "Liste";
      pctEl.textContent = "0/0";
    }

    ["pointerdown", "mousedown", "pointerup", "mouseup"].forEach((ev) => {
      btn.addEventListener(ev, (e) => stopBubble(e));
    });

    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;

      const { playlistName, tracks } = collectAppleMusicPlaylistTracks();
      if (tracks.length === 0) {
        showToast("Çalma listesindeki şarkılar okunamadı. Sayfa yüklendikten sonra tekrar dene.", "err", 4800);
        return;
      }

      clearTimeout(resetTimer);
      busy = true;
      btn.classList.remove("bdv-ok", "bdv-err");
      btn.classList.add("bdv-working");
      wrap.classList.add("bdv-active");
      pctEl.textContent = `0/${tracks.length}`;
      bar.style.width = "4%";
      showToast(`"${playlistName}" sıraya ekleniyor (${tracks.length} şarkı)...`, "ok");

      let queued = 0;
      let failed = 0;
      let stoppedOffline = false;

      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        const res = await sendBdvDownload({
          url: t.url,
          title: t.title,
          thumbnail: t.cover || "",
          format: "audio",
          quality: "best",
          fps: "best",
          bitrate: "320K",
          music_artist: t.artist || "",
          music_album: t.album || playlistName,
          music_duration: Math.max(0, Math.round(Number(t.duration || 0))),
          source: "apple_music_playlist",
        });

        if (res?.runtimeErr) {
          stoppedOffline = true;
          showToast("Eklentiyi chrome://extensions sayfasından yenile.", "err", 5200);
          break;
        }
        if (res?.offline) {
          stoppedOffline = true;
          showToast("Şipşak uygulaması kapalı. Açıp tekrar dene.", "err", 5200);
          break;
        }
        if (res?.ok) {
          queued += 1;
        } else {
          failed += 1;
        }
        pctEl.textContent = `${queued}/${tracks.length}`;
        bar.style.width = `${Math.round(((i + 1) / tracks.length) * 100)}%`;
        if (i < tracks.length - 1) {
          await new Promise((r) => setTimeout(r, 40));
        }
      }

      busy = false;
      btn.classList.remove("bdv-working");
      const ok = !stoppedOffline && queued > 0;
      btn.classList.toggle("bdv-ok", ok);
      btn.classList.toggle("bdv-err", !ok);
      bar.style.width = ok ? "100%" : "0%";
      lbl.textContent = ok ? "✓" : "!";

      if (!stoppedOffline && queued > 0) {
        const msg = failed > 0
          ? `${queued} şarkı sıraya eklendi (${failed} eklenemedi).`
          : `${queued} şarkı sıraya eklendi! Şipşak'ta sırayla inecek.`;
        showToast(msg, "ok", 5200);
      }
      resetTimer = setTimeout(resetBtn, 3600);
    });

    return wrap;
  }

  function findApplePlaylistHeaderBand() {
    const playRe = /^(play|oynat|çal|resume|devam\s*et)$/i;
    const buttons = Array.from(document.querySelectorAll('main button, button[data-testid="play-button"]')).filter((b) => {
      if (b.closest('.bdv-wrap, .player-bar, .player-bar__floating-player, [data-testid="track-list-item"], .songs-list-row, .songs-list, nav, aside')) {
        return false;
      }
      const r = b.getBoundingClientRect();
      if (r.width < 56 || r.height < 28 || r.bottom < 0 || r.top > window.innerHeight * 0.92) return false;
      const st = getComputedStyle(b);
      if (st.visibility === "hidden" || st.display === "none") return false;
      const txt = (b.textContent || "").replace(/\s+/g, " ").trim();
      const aria = (b.getAttribute("aria-label") || "").trim();
      const tid = b.getAttribute("data-testid") || "";
      return playRe.test(txt) || playRe.test(aria) || /^(play|oynat|çal)\b/i.test(aria) || tid === "play-button";
    });

    const playBtn = buttons[0];
    if (!playBtn) return null;

    const playRect = playBtn.getBoundingClientRect();
    const playCy = playRect.top + playRect.height / 2;

    const bandBtns = Array.from(document.querySelectorAll("main button")).filter((b) => {
      if (b.closest('.bdv-wrap, .player-bar, .player-bar__floating-player, [data-testid="track-list-item"], .songs-list-row, .songs-list, nav, aside')) {
        return false;
      }
      const r = b.getBoundingClientRect();
      if (r.width < 20 || r.height < 20 || r.width > 260 || r.height > Math.max(54, playRect.height + 16)) return false;
      const st = getComputedStyle(b);
      if (st.visibility === "hidden" || st.display === "none" || Number(st.opacity || 1) < 0.05) return false;
      if (Math.abs((r.top + r.height / 2) - playCy) > 18) return false;
      return r.left >= playRect.left - 180 && r.left <= playRect.right + 180;
    });

    if (!bandBtns.includes(playBtn)) bandBtns.push(playBtn);

    const lastBtn = bandBtns.reduce((best, b) => (
      b.getBoundingClientRect().right > best.getBoundingClientRect().right ? b : best
    ), playBtn);

    const rightPeers = bandBtns
      .filter((b) => b !== playBtn && b.getBoundingClientRect().left >= playRect.right - 2)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    const leftPeers = bandBtns
      .filter((b) => b !== playBtn && b.getBoundingClientRect().right <= playRect.left + 2)
      .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);

    let gapPx = 10;
    if (rightPeers.length > 0) {
      const g = Math.round(rightPeers[0].getBoundingClientRect().left - playRect.right);
      if (g >= 4 && g <= 20) gapPx = g;
    } else if (leftPeers.length > 0) {
      const g = Math.round(playRect.left - leftPeers[0].getBoundingClientRect().right);
      if (g >= 4 && g <= 20) gapPx = g;
    }

    let host = playBtn.parentElement;
    for (let i = 0; i < 6 && host && host !== document.body; i++) {
      const containsAll = bandBtns.every((b) => host.contains(b));
      if (containsAll) {
        const st = getComputedStyle(host);
        if (st.overflowX !== "hidden" && st.overflowX !== "clip" && st.overflowY !== "hidden" && st.overflowY !== "clip") {
          break;
        }
      }
      host = host.parentElement;
    }
    if (!host || host === document.body) {
      host = document.querySelector("main") || playBtn.parentElement;
    }

    return { host, playBtn, playRect, playCy, lastBtn, gapPx };
  }

  function injectAppleMusicPlaylistButton() {
    if (!isAppleMusicPlaylistPage()) {
      document.querySelectorAll(".bdv-am-pl-icon").forEach((el) => el.remove());
      return false;
    }

    const found = findApplePlaylistHeaderBand();
    if (!found?.host) return false;

    const { host, playRect, playCy, lastBtn, gapPx } = found;
    if (getComputedStyle(host).position === "static") {
      host.style.position = "relative";
    }

    const hostRect = host.getBoundingClientRect();
    const lastRect = lastBtn.getBoundingClientRect();
    const playH = Math.max(32, Math.min(44, Math.round(playRect.height || 40)));
    const leftPx = Math.round(lastRect.right - hostRect.left - host.clientLeft + host.scrollLeft + gapPx);
    const topPx = Math.round(playCy - hostRect.top - host.clientTop + host.scrollTop - playH / 2);

    let wrap = document.querySelector(".bdv-am-pl-icon");
    if (!wrap) {
      wrap = createAppleMusicPlaylistButton();
    } else if (wrap.dataset.bdvPlPath !== location.pathname) {
      wrap.dataset.bdvPlPath = location.pathname;
    }

    wrap.classList.add("bdv-am-pl-float");
    wrap.style.setProperty("--bdv-pl-size", `${playH}px`);
    wrap.style.marginLeft = "0px";
    wrap.style.left = `${leftPx}px`;
    wrap.style.top = `${topPx}px`;

    if (wrap.parentElement !== host) {
      host.appendChild(wrap);
    }
    return true;
  }

  function scan() {
    if (!btnCfgLoaded) return;
    if (!isCurrentSiteAllowed()) {
      clearAllButtons();
      return;
    }

    const gKey = getToggleSiteKey();
    const posMode = getEffectivePosMode();

    if (posMode === "hide") {
      clearAllButtons();
      return;
    }

    if (gKey === "youtube") {
      if (location.pathname.startsWith("/shorts/")) {
        document.querySelectorAll(".bdv-yt-main").forEach((el) => el.remove());
        restoreNativeYouTubeDownload();
        if (["tl", "tr", "bl", "br"].includes(posMode)) {
          document.querySelectorAll(".bdv-yt-short").forEach((el) => el.remove());
          syncVideoOverlays(posMode);
        } else {
          injectYouTubeShortsBar();
          clearAllOverlays(false);
        }
        document.querySelectorAll(".bdv-wrap").forEach(applyThemeClasses);
        return;
      }
      document.querySelectorAll(".bdv-yt-short").forEach((el) => el.remove());
      if (location.pathname.startsWith("/watch")) {
        if (["tl", "tr", "bl", "br"].includes(posMode)) {
          document.querySelectorAll(".bdv-yt-main").forEach((el) => el.remove());
          restoreNativeYouTubeDownload();
          syncVideoOverlays(posMode);
        } else {
          clearAllOverlays(false);
          injectYouTubeBar();
        }
      } else {
        injectYouTubeBar();
        syncVideoOverlays(posMode === "auto" ? "tl" : posMode);
      }
      document.querySelectorAll(".bdv-wrap").forEach(applyThemeClasses);
      return;
    }

    if (gKey === "generic") {
      syncVideoOverlays(["tl", "tr", "bl", "br"].includes(posMode) ? posMode : "tl");
      document.querySelectorAll(".bdv-wrap").forEach(applyThemeClasses);
      return;
    }

    if (["tl", "tr", "bl", "br"].includes(posMode)) {
      clearInjectedNonYt();
      syncVideoOverlays(posMode);
      document.querySelectorAll(".bdv-wrap").forEach(applyThemeClasses);
      return;
    }

    if (gKey === "tiktok") {
      syncVideoOverlays("tl");
      document.querySelectorAll(".bdv-wrap").forEach(applyThemeClasses);
      return;
    }

    if (gKey === "instagram") {
      if (/^\/reels?(\/|$)/.test(location.pathname)) {
        document.querySelectorAll(".bdv-ig-feed").forEach((el) => el.remove());
        igFeedIcons.clear();
        injectInstagramReelsBar();
      } else {
        document.querySelectorAll(".bdv-ig-reel").forEach((el) => el.remove());
        const placed = injectInstagramFeedBar();
        if (!placed) injectInstagramReelsBar();
      }
    } else if (gKey === "x") {
      injectXBar();
    } else if (gKey === "reddit") {
      injectRedditBar();
    } else if (gKey === "rule34") {
      injectRule34Bar();
    } else if (gKey === "pornhub") {
      injectPornhubBar();
    } else if (gKey === "spotify") {
      injectSpotifyBar();
    } else if (gKey === "apple_music") {
      injectAppleMusicBar();
      injectAppleMusicPlaylistButton();
    }

    clearAllOverlays(false);
    document.querySelectorAll(".bdv-wrap").forEach(applyThemeClasses);
  }

  let scanTimer = null;
  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 160);
  }

  function handleScroll() {
    if (sharedMenu && sharedMenu.classList.contains("open")) {
      if (Date.now() - menuOpenedAt >= 250 && Math.abs(window.scrollY - menuOpenedScrollY) > 20) {
        closeMenu();
      }
    }
    if (btnCfgLoaded && isCurrentSiteAllowed() && (location.hostname.includes("instagram.com") || location.pathname.startsWith("/shorts/"))) {
      scheduleScan();
    }
  }

  function handleVisibilityChange() {
    if (!btnCfgLoaded || !isCurrentSiteAllowed()) return;
    refreshIgFeedIcons();
    if (getToggleSiteKey() === "apple_music") {
      injectAppleMusicBar();
      injectAppleMusicPlaylistButton();
    }
    for (const [el, wrap] of videoOverlays.entries()) {
      if (!el.isConnected) { wrap.remove(); videoOverlays.delete(el); }
      else updateOverlayVisibility(el, wrap);
    }
  }

  setInterval(scan, 1200);
  window.addEventListener("yt-navigate-finish", scheduleScan);
  window.addEventListener("popstate", scheduleScan);
  window.addEventListener("scroll", handleScroll, { passive: true, capture: true });
  window.addEventListener("resize", handleVisibilityChange, { passive: true });
  document.addEventListener("fullscreenchange", handleVisibilityChange);
  new MutationObserver(scheduleScan).observe(document.documentElement, { childList: true, subtree: true });
})();