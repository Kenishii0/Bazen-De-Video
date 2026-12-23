(() => {
  if (window.__bdvExtLoaded) return;
  window.__bdvExtLoaded = true;

  const DL_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-5-5m5 5l5-5M5 20h14"/></svg>';

  const PRESETS = [
    { id: "mp4_1080", group: "Video (MP4)", label: "MP4 • 1080p (Önerilen)", format: "video", quality: "1080", fps: "best", bitrate: "320K" },
    { id: "mp4_best", group: "Video (MP4)", label: "MP4 • En İyi (2K/4K dahil)", format: "video", quality: "best", fps: "best", bitrate: "320K" },
    { id: "mp4_2160", group: "Video (MP4)", label: "MP4 • 4K (2160p)", format: "video", quality: "2160", fps: "best", bitrate: "320K" },
    { id: "mp4_720", group: "Video (MP4)", label: "MP4 • 720p", format: "video", quality: "720", fps: "best", bitrate: "320K" },
    { id: "gif_best", group: "GIF", label: "GIF • Orijinal", format: "gif", quality: "best", fps: "best", bitrate: "320K" },
    { id: "mp3_320", group: "Ses (MP3)", label: "MP3 • 320 kbps", format: "audio", quality: "best", fps: "best", bitrate: "320K" },
    { id: "mp3_192", group: "Ses (MP3)", label: "MP3 • 192 kbps", format: "audio", quality: "best", fps: "best", bitrate: "192K" },
  ];

  const GIF_PRESETS = [
    { id: "gif_best", group: "GIF", label: "GIF • Orijinal", format: "gif", quality: "best", fps: "best", bitrate: "320K" },
    { id: "gif_480", group: "GIF", label: "GIF • 480p (Küçük)", format: "gif", quality: "480", fps: "best", bitrate: "320K" },
    { id: "mp4_best", group: "Video (MP4)", label: "MP4 • Video Olarak", format: "video", quality: "best", fps: "best", bitrate: "320K" },
  ];

  const MIN_W = 160;
  const MIN_H = 100;
  const MIN_GIF_W = 140;
  const MIN_GIF_H = 100;

  let activePresetId = "mp4_1080";
  let uiCfg = { blur: 10, opacity: 90, bg: "", fg: "auto" };
  let sitePositions = {};     // { siteKey: "auto" | "tl" | "tr" | "bl" | "br" | "hide" }
  let customOffsets = {};     // { siteKey: { leftPct: number, topPct: number } }
  let dragMode = false;
  let toastTimer = null;
  let sharedMenu = null;
  let menuAnchorWrap = null;

  const videoOverlays = new Map();

  function getSiteKey() {
    const h = location.hostname.toLowerCase();
    if (h.includes("youtube.com")) return "youtube";
    if (h.includes("instagram.com")) return location.pathname.startsWith("/reel") ? "instagram_reels" : "instagram";
    if (h.includes("x.com") || h.includes("twitter.com")) return "x";
    if (h.includes("reddit.com")) return "reddit";
    if (h.includes("rule34")) return "rule34";
    if (h.includes("pornhub.")) return "pornhub";
    if (h.includes("tiktok.com")) return "tiktok";
    return "generic";
  }

  function getEffectivePosMode() {
    const key = getSiteKey();
    return sitePositions[key] || "auto";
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
  }

  function clearInjectedNonYt() {
    document.querySelectorAll("[data-bdv-injected]:not(.bdv-yt-main)").forEach((el) => el.remove());
    videoOverlays.clear();
  }

  try {
    chrome.storage.local.get(["bdv_preset", "bdv_ui_cfg"], (r) => {
      if (r?.bdv_preset && PRESETS.some((p) => p.id === r.bdv_preset)) activePresetId = r.bdv_preset;
      if (r?.bdv_ui_cfg) {
        uiCfg = { ...uiCfg, ...r.bdv_ui_cfg };
        refreshAllCustomStyles();
      }
    });
    chrome.storage.sync.get(["bdv_site_positions", "bdv_custom_offsets"], (r) => {
      if (r?.bdv_site_positions && typeof r.bdv_site_positions === "object") sitePositions = r.bdv_site_positions;
      if (r?.bdv_custom_offsets && typeof r.bdv_custom_offsets === "object") customOffsets = r.bdv_custom_offsets;
      scheduleScan();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.bdv_ui_cfg?.newValue) {
        uiCfg = { ...uiCfg, ...changes.bdv_ui_cfg.newValue };
        refreshAllCustomStyles();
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
  } catch {}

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
      el.style.setProperty("display", "none", "important");
    });
    actionsRoot.querySelectorAll("button").forEach((btn) => {
      if (btn.classList.contains("bdv-btn") || btn.closest(".bdv-wrap")) return;
      const aria = btn.getAttribute("aria-label") || "";
      const txt = btn.textContent || "";
      if (!isNativeDownloadLabel(aria) && !isNativeDownloadLabel(txt)) return;
      const hostEl = btn.closest("ytd-download-button-renderer, yt-button-view-model, button-view-model, ytd-button-renderer") || btn;
      if (hostEl.querySelector(".bdv-wrap")) return;
      if (hostEl !== btn && hostEl.querySelectorAll("button").length > 1) btn.style.setProperty("display", "none", "important");
      else hostEl.style.setProperty("display", "none", "important");
    });
  }

  function showToast(text, kind = "info", ms = 3600) {
    let el = document.getElementById("bdv-toast");
    if (!el) { el = document.createElement("div"); el.id = "bdv-toast"; document.body.appendChild(el); }
    el.className = `bdv-toast ${kind}`;
    el.textContent = text;
    el.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.display = "none"; }, ms);
  }

  function closeMenu() {
    if (sharedMenu) sharedMenu.classList.remove("open");
    if (menuAnchorWrap) { menuAnchorWrap.classList.remove("bdv-active"); menuAnchorWrap = null; }
  }

  function stopBubble(e) { e.stopPropagation(); }

  function openMenuFor(wrap, btn, getUrl, startDownloadFn, isGif = false) {
    if (sharedMenu && sharedMenu.classList.contains("open") && menuAnchorWrap === wrap) { closeMenu(); return; }
    if (!sharedMenu) {
      sharedMenu = document.createElement("div");
      sharedMenu.className = "bdv-menu";
      sharedMenu.addEventListener("pointerdown", stopBubble);
      sharedMenu.addEventListener("mousedown", stopBubble);
      document.body.appendChild(sharedMenu);
    }
    sharedMenu.innerHTML = "";
    const head = document.createElement("div");
    head.className = "bdv-menu-head";
    head.innerHTML = isGif ? "<span>Bazen De Video</span><span>GIF Seç</span>" : "<span>Bazen De Video</span><span>Format Seç</span>";
    sharedMenu.appendChild(head);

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
      const item = document.createElement("button");
      item.type = "button";
      item.textContent = p.label;
      if (p.id === activePresetId) item.classList.add("selected");
      item.addEventListener("pointerdown", stopBubble);
      item.addEventListener("mousedown", stopBubble);
      item.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        activePresetId = p.id;
        try { chrome.storage.local.set({ bdv_preset: p.id }); } catch {}
        closeMenu();
        const targetUrl = getUrl();
        if (!targetUrl) { showToast("Medya linki bulunamadı.", "err"); return; }
        startDownloadFn(targetUrl, p);
      });
      sharedMenu.appendChild(item);
    });

    menuAnchorWrap = wrap;
    wrap.classList.add("bdv-active");
    sharedMenu.classList.add("open");
    const r = btn.getBoundingClientRect();
    const mw = 225, mh = sharedMenu.offsetHeight || 320;
    const vw = window.innerWidth || 1280, vh = window.innerHeight || 720;
    let left = r.right - mw;
    if (left < 10) left = Math.max(10, r.left);
    if (left + mw > vw - 10) left = vw - mw - 10;
    let top = r.bottom + 8;
    if (top + mh > vh - 10) top = Math.max(10, r.top - mh - 8);
    sharedMenu.style.left = `${Math.round(left)}px`;
    sharedMenu.style.top = `${Math.round(top)}px`;
  }

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".bdv-wrap") && !e.target.closest(".bdv-menu")) closeMenu();
  });

  function enableDragOnOverlay(wrap, anchor) {
    let dragging = false;
    let startX = 0, startY = 0, origLeft = 0, origTop = 0;

    wrap.addEventListener("pointerdown", (e) => {
      if (!dragMode) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      wrap.setPointerCapture?.(e.pointerId);
      const wr = wrap.getBoundingClientRect();
      const ar = anchor.getBoundingClientRect();
      startX = e.clientX; startY = e.clientY;
      origLeft = wr.left - ar.left;
      origTop = wr.top - ar.top;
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

  function createButton(getUrl, { compact = false, overlay = false, isGif = false, ytMain = false, extraClass = "", posCorner = "tl" } = {}) {
    const wrap = document.createElement("div");
    wrap.className =
      "bdv-wrap" +
      (compact ? " bdv-compact" : "") +
      (overlay ? ` bdv-overlay bdv-pos-${posCorner}` : "") +
      (ytMain ? " bdv-yt-main" : "") +
      (extraClass ? ` ${extraClass}` : "");
    wrap.dataset.bdvInjected = "1";
    applyThemeClasses(wrap);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bdv-btn";
    btn.title = isGif ? "Bazen De Video — GIF olarak indir" : "Bazen De Video — Format seçip indir";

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

    let pollTimer = null, resetTimer = null, busy = false, activeFormat = "video";

    btn.addEventListener("mouseenter", () => { if (!busy && isGif) lbl.textContent = "GIF İndir"; });
    btn.addEventListener("mouseleave", () => { if (!busy && isGif) lbl.textContent = "İndir"; });

    function resetBtn() {
      clearInterval(pollTimer); clearTimeout(resetTimer);
      busy = false;
      btn.classList.remove("bdv-working", "bdv-ok", "bdv-err");
      wrap.classList.remove("bdv-active");
      bar.style.width = "0%"; lbl.textContent = "İndir"; pctEl.textContent = "0%";
    }

    function setWorking(text, pct) {
      btn.classList.remove("bdv-ok", "bdv-err");
      btn.classList.add("bdv-working");
      wrap.classList.add("bdv-active");
      const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
      bar.style.width = `${safePct}%`; lbl.textContent = text; pctEl.textContent = `${safePct.toFixed(0)}%`;
    }

    function setFinished(ok, text) {
      clearInterval(pollTimer); busy = false;
      btn.classList.remove("bdv-working");
      btn.classList.toggle("bdv-ok", ok); btn.classList.toggle("bdv-err", !ok);
      bar.style.width = ok ? "100%" : "0%"; lbl.textContent = text;
      resetTimer = setTimeout(resetBtn, ok ? 3200 : 3800);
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
            const stage = s.stage?.includes("birleştir") ? "Birleştiriliyor" : s.stage?.includes("GIF") ? "GIF yapılıyor" : s.stage?.includes("dönüştür") ? "MP3 yapılıyor" : "İndiriliyor";
            setWorking(stage, pct);
          } else if (s.last_ok) {
            const doneText = activeFormat === "audio" ? "✓ Ses İndi" : activeFormat === "gif" ? "✓ GIF İndi" : "✓ Video İndi";
            setFinished(true, doneText);
            showToast(s.last_msg || "İndirme tamamlandı!", "ok");
          } else if (s.last_error) {
            setFinished(false, "Hata");
            showToast(s.last_error, "err", 4800);
          }
        });
      }, 600);
    }

    function startDownload(targetUrl, preset) {
      clearTimeout(resetTimer); busy = true;
      activeFormat = preset.format === "audio" ? "audio" : preset.format === "gif" ? "gif" : "video";
      setWorking("Başlatılıyor", 2);
      chrome.runtime.sendMessage(
        {
          type: "DOWNLOAD",
          payload: { url: targetUrl, format: activeFormat, quality: preset.quality, fps: preset.fps, bitrate: preset.bitrate, source: "video_button" },
        },
        (res) => {
          if (chrome.runtime.lastError) { setFinished(false, "Yenile"); showToast("Eklentiyi chrome://extensions sayfasından yenile.", "err"); return; }
          if (res?.ok) { setWorking("İndiriliyor", 5); startPolling(); }
          else {
            setFinished(false, res?.offline ? "Kapalı" : "Hata");
            showToast(res?.offline ? "Bazen De Video uygulaması kapalı. Açıp tekrar dene." : res?.error || "İndirme başlatılamadı.", "err", 4500);
          }
        }
      );
    }

    btn.addEventListener("pointerdown", (e) => { if (!dragMode) stopBubble(e); });
    btn.addEventListener("mousedown", (e) => { if (!dragMode) stopBubble(e); });
    btn.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      if (dragMode || busy) return;
      openMenuFor(wrap, btn, getUrl, startDownload, isGif);
    });

    return wrap;
  }

  function isGifMedia(el) {
    if (!el) return false;
    if (el.tagName === "IMG") return /\.gif(\?|$)/i.test(el.currentSrc || el.src || "");
    if (el.tagName === "VIDEO") {
      const src = (el.currentSrc || el.src || "").toLowerCase();
      if (/\.gifv?(\?|$)|tweet_video|giphy|tenor/.test(src)) return true;
      if (el.loop && el.muted && !el.controls && el.duration > 0 && el.duration <= 20) return true;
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

  function resolveVideoUrl(video) {
    const host = location.hostname;
    if (host.includes("youtube.com")) {
      if (location.pathname.startsWith("/shorts/") || location.pathname.startsWith("/watch")) return location.href;
      const card = video.closest("ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer");
      return card?.querySelector('a#thumbnail[href*="/watch"], a[href*="/shorts/"]')?.href || location.href;
    }
    if (host.includes("x.com") || host.includes("twitter.com")) {
      const article = video.closest('article[data-testid="tweet"]');
      if (article) {
        const statusFromTime = article.querySelector("a time")?.closest("a")?.href;
        if (statusFromTime) return statusFromTime;
        const anyStatus = article.querySelector('a[href*="/status/"]')?.href;
        if (anyStatus) return anyStatus.split("/photo/")[0].split("/video/")[0];
      }
      return directMediaSrc(video) || (location.pathname.includes("/status/") ? location.href : "");
    }
    if (host.includes("reddit.com")) {
      const post = video.closest("shreddit-post");
      const pl = post?.getAttribute("permalink");
      return pl ? `https://www.reddit.com${pl}` : directMediaSrc(video) || location.href;
    }
    if (host.includes("instagram.com")) {
      const article = video.closest("article");
      const postLink = article?.querySelector('a[href*="/reel/"], a[href*="/p/"]')?.href;
      if (postLink) return postLink;
      if (/\/(reel|reels|p)\//.test(location.pathname)) return location.href;
      return directMediaSrc(video) || "";
    }
    if (host.includes("rule34")) return directMediaSrc(video) || location.href;
    if (host.includes("pornhub.")) return location.href;
    return directMediaSrc(video) || location.href;
  }

  /* --- 1. YouTube (değiştirilmedi) --- */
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

  /* --- 2. Instagram Akışı (Kaydet ikonunun hemen solu) --- */
  function findIgSaveControl(root) {
    const svgs = Array.from(root.querySelectorAll("svg"));
    const saveSvg = svgs.find((s) => /kaydet|save|bookmark|kaldır|remove/i.test(s.getAttribute("aria-label") || ""));
    if (!saveSvg) return null;
    return saveSvg.closest('div[role="button"], button') || saveSvg.parentElement;
  }

  function findIgShareControl(root) {
    const svgs = Array.from(root.querySelectorAll("svg"));
    const shareSvg = svgs.find((s) => /paylaş|share|direct|gönder/i.test(s.getAttribute("aria-label") || ""));
    if (!shareSvg) return null;
    return shareSvg.closest('div[role="button"], button') || shareSvg.parentElement;
  }

  function injectInstagramFeedBar() {
    let injectedAny = false;
    document.querySelectorAll("article").forEach((article) => {
      if (article.querySelector("[data-bdv-injected]")) { injectedAny = true; return; }
      const media = article.querySelector('video, img[src*=".gif"]');
      if (!media) return;
      const saveBtn = findIgSaveControl(article);
      if (!saveBtn || !saveBtn.parentElement) return;
      const getUrl = () => resolveVideoUrl(media);
      const wrap = createButton(getUrl, { compact: true, isGif: isGifMedia(media) });
      saveBtn.parentElement.insertBefore(wrap, saveBtn);
      injectedAny = true;
    });
    return injectedAny;
  }

  /* --- 3. Instagram Reels (Sağ dikey sütun: Paylaş ile Kaydet arasında) --- */
  function injectInstagramReelsBar() {
    const videos = Array.from(document.querySelectorAll("video"));
    let injectedAny = false;
    videos.forEach((video) => {
      const container = video.closest("main, section, article") || document.body;
      if (container.querySelector(".bdv-ig-reel")) { injectedAny = true; return; }
      const shareBtn = findIgShareControl(container);
      const saveBtn = findIgSaveControl(container);
      const wrap = createButton(() => resolveVideoUrl(video), { compact: true, isGif: isGifMedia(video), extraClass: "bdv-ig-reel" });
      if (saveBtn && saveBtn.parentElement) {
        saveBtn.parentElement.insertBefore(wrap, saveBtn);
        injectedAny = true;
      } else if (shareBtn && shareBtn.parentElement) {
        shareBtn.parentElement.insertBefore(wrap, shareBtn.nextSibling);
        injectedAny = true;
      }
    });
    return injectedAny;
  }

  /* --- 4. X (Twitter): alt satırda sağ uçta paylaş/yer imi yanında --- */
  function injectXBar() {
    let injectedAny = false;
    document.querySelectorAll('article[data-testid="tweet"]').forEach((article) => {
      if (article.querySelector("[data-bdv-injected]")) { injectedAny = true; return; }
      const media = article.querySelector("video, [data-testid='videoPlayer']");
      if (!media) return;
      const group = article.querySelector('[role="group"]');
      if (!group) return;
      const getTweetUrl = () => {
        const t = article.querySelector("a time")?.closest("a");
        if (t?.href) return t.href;
        const any = article.querySelector('a[href*="/status/"]')?.href;
        return any ? any.split("/photo/")[0].split("/video/")[0] : location.href;
      };
      group.appendChild(createButton(getTweetUrl, { compact: true, isGif: isGifMedia(article.querySelector("video")) }));
      injectedAny = true;
    });
    return injectedAny;
  }

  /* --- 5. Reddit: gönderinin alt satırında Paylaş butonunun sağında --- */
  function injectRedditBar() {
    let injectedAny = false;
    document.querySelectorAll("shreddit-post").forEach((post) => {
      if (post.querySelector("[data-bdv-injected]")) { injectedAny = true; return; }
      const media = post.querySelector("video, shreddit-player, shreddit-player-2, img[src*='.gif']");
      const isVideo = post.getAttribute("post-type") === "video" || Boolean(media);
      if (!isVideo) return;
      const permalink = post.getAttribute("permalink");
      const getPostUrl = () => (permalink ? `https://www.reddit.com${permalink}` : location.href);
      const bar = post.querySelector('[slot="action-bar"], .action-bar');
      if (!bar) return;
      const shareBtn = Array.from(bar.querySelectorAll("button, shreddit-post-share-button")).find((el) =>
        /share|paylaş/i.test((el.getAttribute("aria-label") || el.textContent || "").trim())
      );
      const wrap = createButton(getPostUrl, { compact: true, isGif: isGifMedia(media) });
      if (shareBtn && shareBtn.parentElement === bar) bar.insertBefore(wrap, shareBtn.nextSibling);
      else bar.appendChild(wrap);
      injectedAny = true;
    });
    return injectedAny;
  }

  /* --- 6. rule34: gönderi sayfasında medyanın hemen üstünde, sola yaslı --- */
  function injectRule34Bar() {
    const media = document.querySelector("#image, #gelcomVideoPlayer, video, .content img#image");
    if (!media || !media.parentElement) return false;
    if (document.querySelector(".bdv-rule34-bar")) return true;
    const holder = document.createElement("div");
    holder.className = "bdv-rule34-bar";
    holder.style.cssText = "display:flex;justify-content:flex-start;margin:0 0 8px 0;";
    const wrap = createButton(() => directMediaSrc(media) || location.href, { compact: true, isGif: isGifMedia(media) });
    holder.appendChild(wrap);
    media.parentElement.insertBefore(holder, media);
    return true;
  }

  /* --- 7. Pornhub: oynatıcı altındaki Beğen/Favori/Paylaş satırında --- */
  function injectPornhubBar() {
    if (document.querySelector("[data-bdv-injected].bdv-ph-bar")) return true;
    const actionRow =
      document.querySelector(".video-actions-menu, .video-actions-tabs, #player + .video-wrapper .video-actions-menu") ||
      Array.from(document.querySelectorAll("div, ul")).find((el) => {
        const t = (el.textContent || "").toLowerCase();
        return el.children.length >= 2 && el.children.length <= 12 && (t.includes("share") || t.includes("paylaş")) && (t.includes("favorite") || t.includes("favori"));
      });
    if (!actionRow) return false;
    const wrap = createButton(() => location.href, { compact: true, extraClass: "bdv-ph-bar" });
    actionRow.appendChild(wrap);
    return true;
  }

  /* --- Overlay (yalnızca kullanıcı köşe seçtiyse veya otomatik konum bulunamadıysa) --- */
  function findAnchorParent(el) {
    let p = el.parentElement;
    for (let i = 0; i < 3 && p; i++) {
      const style = getComputedStyle(p);
      if (style.display !== "contents" && p.tagName !== "PICTURE" && p.tagName !== "BODY" && p.tagName !== "HTML") break;
      p = p.parentElement;
    }
    if (!p || p === document.body || p === document.documentElement) return null;
    return p;
  }

  function updateOverlayVisibility(el, wrap) {
    if (document.fullscreenElement) { wrap.style.display = "none"; return; }
    const r = el.getBoundingClientRect();
    const minW = el.tagName === "IMG" ? MIN_GIF_W : MIN_W;
    const minH = el.tagName === "IMG" ? MIN_GIF_H : MIN_H;
    wrap.style.display = r.width >= minW && r.height >= minH ? "inline-flex" : "none";
  }

  function attachOverlay(el, getUrl, isGif, corner = "tl") {
    const anchor = findAnchorParent(el);
    if (!anchor) return;
    if (getComputedStyle(anchor).position === "static") anchor.style.position = "relative";
    const wrap = createButton(getUrl, { compact: true, overlay: true, isGif, posCorner: corner });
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
    for (const [el, wrap] of videoOverlays.entries()) {
      if (!el.isConnected || !wrap.isConnected) { wrap.remove(); videoOverlays.delete(el); }
    }
    document.querySelectorAll("video").forEach((video) => {
      if (!videoOverlays.has(video)) attachOverlay(video, () => resolveVideoUrl(video), isGifMedia(video), corner);
      else updateOverlayVisibility(video, videoOverlays.get(video));
    });
    document.querySelectorAll('img[src*=".gif"]').forEach((img) => {
      if (!isGifMedia(img)) return;
      if (!videoOverlays.has(img)) attachOverlay(img, () => directMediaSrc(img) || location.href, true, corner);
      else updateOverlayVisibility(img, videoOverlays.get(img));
    });
  }

  function scan() {
    const host = location.hostname;
    const posMode = getEffectivePosMode();

    if (host.includes("youtube.com")) {
      if (posMode === "hide") { document.querySelectorAll(".bdv-yt-main").forEach((el) => el.remove()); return; }
      injectYouTubeBar();
      if (!location.pathname.startsWith("/watch")) {
        syncVideoOverlays(posMode === "auto" ? "tl" : posMode);
      }
      return;
    }

    if (posMode === "hide") {
      clearInjectedNonYt();
      return;
    }

    // Kullanıcı sabit köşe seçtiyse doğrudan o köşeye koy
    if (["tl", "tr", "bl", "br"].includes(posMode)) {
      syncVideoOverlays(posMode);
      return;
    }

    // Otomatik mod: her site kendi konumlandırma fonksiyonunu çalıştırır
    let placed = false;
    if (host.includes("instagram.com")) {
      placed = location.pathname.startsWith("/reel") ? injectInstagramReelsBar() : injectInstagramFeedBar();
    } else if (host.includes("x.com") || host.includes("twitter.com")) {
      placed = injectXBar();
    } else if (host.includes("reddit.com")) {
      placed = injectRedditBar();
    } else if (host.includes("rule34")) {
      placed = injectRule34Bar();
    } else if (host.includes("pornhub.")) {
      placed = injectPornhubBar();
    }

    // Otomatik konum bulunamazsa medyanın sol üstünde (tl) göster
    if (!placed) {
      syncVideoOverlays("tl");
    }

    document.querySelectorAll(".bdv-wrap").forEach(applyThemeClasses);
  }

  let scanTimer = null;
  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 160);
  }

  function handleScrollCloseMenu() {
    if (sharedMenu && sharedMenu.classList.contains("open")) closeMenu();
  }

  function handleVisibilityChange() {
    for (const [el, wrap] of videoOverlays.entries()) {
      if (!el.isConnected) { wrap.remove(); videoOverlays.delete(el); }
      else updateOverlayVisibility(el, wrap);
    }
  }

  scan();
  setInterval(scan, 1200);
  window.addEventListener("yt-navigate-finish", scheduleScan);
  window.addEventListener("popstate", scheduleScan);
  window.addEventListener("scroll", handleScrollCloseMenu, { passive: true, capture: true });
  window.addEventListener("resize", handleVisibilityChange, { passive: true });
  document.addEventListener("fullscreenchange", handleVisibilityChange);
  new MutationObserver(scheduleScan).observe(document.documentElement, { childList: true, subtree: true });
})();