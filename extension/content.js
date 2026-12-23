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
  let uiCfg = { blur: 10, opacity: 86, bg: "", fg: "auto" };
  let toastTimer = null;
  let sharedMenu = null;
  let menuAnchorWrap = null;

  const videoOverlays = new Map();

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
    wrap.style.setProperty("--bdv-opacity", String(Math.max(0.35, Math.min(1, Number(uiCfg.opacity ?? 86) / 100))));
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

  try {
    chrome.storage.local.get(["bdv_preset", "bdv_ui_cfg"], (r) => {
      if (r?.bdv_preset && PRESETS.some((p) => p.id === r.bdv_preset)) {
        activePresetId = r.bdv_preset;
      }
      if (r?.bdv_ui_cfg) {
        uiCfg = { ...uiCfg, ...r.bdv_ui_cfg };
        refreshAllCustomStyles();
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.bdv_ui_cfg?.newValue) {
        uiCfg = { ...uiCfg, ...changes.bdv_ui_cfg.newValue };
        refreshAllCustomStyles();
      }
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
    if (h.includes("youtube.com")) {
      return !document.documentElement.hasAttribute("dark");
    }
    try {
      const bg = getComputedStyle(document.body).backgroundColor;
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (m) {
        const lum = 0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3];
        if (bg !== "rgba(0, 0, 0, 0)") return lum > 175;
      }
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
      .bdv-wrap.bdv-site-youtube.bdv-yt-main .bdv-content {
        gap: 8px !important;
      }
      .bdv-wrap.bdv-site-youtube.bdv-yt-main .bdv-btn svg {
        width: 19px !important;
        height: 19px !important;
      }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  function isNativeDownloadLabel(raw) {
    const t = (raw || "").replace(/\s+/g, " ").trim().toLocaleLowerCase("tr-TR");
    return (
      t === "indir" ||
      t === "download" ||
      t === "videoyu indir" ||
      t === "download video" ||
      t === "indirildi" ||
      t === "downloaded" ||
      t === "çevrimdışı indir"
    );
  }

  function hideNativeYouTubeDownload() {
    const actionsRoot =
      document.querySelector("ytd-watch-metadata #actions") ||
      document.querySelector("ytd-watch-metadata");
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

      const hostEl =
        btn.closest("ytd-download-button-renderer, yt-button-view-model, button-view-model, ytd-button-renderer") ||
        btn;
      if (hostEl.querySelector(".bdv-wrap")) return;
      if (hostEl !== btn && hostEl.querySelectorAll("button").length > 1) {
        btn.style.setProperty("display", "none", "important");
      } else {
        hostEl.style.setProperty("display", "none", "important");
      }
    });
  }

  function showToast(text, kind = "info", ms = 3600) {
    let el = document.getElementById("bdv-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "bdv-toast";
      document.body.appendChild(el);
    }
    el.className = `bdv-toast ${kind}`;
    el.textContent = text;
    el.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.style.display = "none";
    }, ms);
  }

  function closeMenu() {
    if (sharedMenu) sharedMenu.classList.remove("open");
    if (menuAnchorWrap) {
      menuAnchorWrap.classList.remove("bdv-active");
      menuAnchorWrap = null;
    }
  }

  function stopBubble(e) {
    e.stopPropagation();
  }

  function openMenuFor(wrap, btn, getUrl, startDownloadFn, isGif = false) {
    if (sharedMenu && sharedMenu.classList.contains("open") && menuAnchorWrap === wrap) {
      closeMenu();
      return;
    }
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
    head.innerHTML = isGif
      ? "<span>Bazen De Video</span><span>GIF Seç</span>"
      : "<span>Bazen De Video</span><span>Format Seç</span>";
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
        gLabel.style.cssText =
          "font-size:10px;font-weight:700;opacity:0.65;padding:4px 10px 2px;letter-spacing:0.04em;text-transform:uppercase;pointer-events:none;user-select:none;";
        sharedMenu.appendChild(gLabel);
        lastGroup = p.group;
      }

      const item = document.createElement("button");
      item.type = "button";
      item.textContent = p.label;
      item.title = `${p.group} — ${p.label}`;
      if (p.id === activePresetId) item.classList.add("selected");
      item.addEventListener("pointerdown", stopBubble);
      item.addEventListener("mousedown", stopBubble);
      item.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        activePresetId = p.id;
        try { chrome.storage.local.set({ bdv_preset: p.id }); } catch {}
        closeMenu();
        const targetUrl = getUrl();
        if (!targetUrl) {
          showToast("Video linki bulunamadı.", "err");
          return;
        }
        startDownloadFn(targetUrl, p);
      });
      sharedMenu.appendChild(item);
    });

    menuAnchorWrap = wrap;
    wrap.classList.add("bdv-active");
    sharedMenu.classList.add("open");

    const r = btn.getBoundingClientRect();
    const mw = 225;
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
  }

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".bdv-wrap") && !e.target.closest(".bdv-menu")) closeMenu();
  });

  function createButton(getUrl, { compact = false, overlay = false, isGif = false, ytMain = false } = {}) {
    const wrap = document.createElement("div");
    wrap.className =
      "bdv-wrap" +
      (compact ? " bdv-compact" : "") +
      (overlay ? " bdv-overlay" : "") +
      (ytMain ? " bdv-yt-main" : "");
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

    let pollTimer = null;
    let resetTimer = null;
    let busy = false;
    let activeFormat = "video";

    btn.addEventListener("mouseenter", () => {
      if (!busy && isGif) lbl.textContent = "GIF İndir";
    });
    btn.addEventListener("mouseleave", () => {
      if (!busy && isGif) lbl.textContent = "İndir";
    });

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

    function setWorking(text, pct) {
      btn.classList.remove("bdv-ok", "bdv-err");
      btn.classList.add("bdv-working");
      wrap.classList.add("bdv-active");
      const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
      bar.style.width = `${safePct}%`;
      lbl.textContent = text;
      pctEl.textContent = `${safePct.toFixed(0)}%`;
    }

    function setFinished(ok, text) {
      clearInterval(pollTimer);
      busy = false;
      btn.classList.remove("bdv-working");
      btn.classList.toggle("bdv-ok", ok);
      btn.classList.toggle("bdv-err", !ok);
      bar.style.width = ok ? "100%" : "0%";
      lbl.textContent = text;
      resetTimer = setTimeout(resetBtn, ok ? 3200 : 3800);
    }

    function startPolling() {
      clearInterval(pollTimer);
      let ticks = 0;
      let offlineHits = 0;
      pollTimer = setInterval(() => {
        ticks += 1;
        if (ticks > 360) {
          resetBtn();
          return;
        }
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
            const stage = s.stage?.includes("birleştir")
              ? "Birleştiriliyor"
              : s.stage?.includes("GIF")
              ? "GIF yapılıyor"
              : s.stage?.includes("dönüştür")
              ? "MP3 yapılıyor"
              : "İndiriliyor";
            setWorking(stage, pct);
          } else if (s.last_ok) {
            const doneText = activeFormat === "audio" ? "✓ Ses İndi" : activeFormat === "gif" ? "✓ GIF İndi" : "✓ Video İndi";
            setFinished(true, doneText);
            showToast(s.last_msg || "İndirme tamamlandı! İndirilenler klasörüne kaydedildi.", "ok");
          } else if (s.last_error) {
            setFinished(false, "Hata");
            showToast(s.last_error, "err", 4800);
          }
        });
      }, 600);
    }

    function startDownload(targetUrl, preset) {
      clearTimeout(resetTimer);
      busy = true;
      activeFormat = preset.format === "audio" ? "audio" : preset.format === "gif" ? "gif" : "video";
      setWorking("Başlatılıyor", 2);
      chrome.runtime.sendMessage(
        {
          type: "DOWNLOAD",
          payload: {
            url: targetUrl,
            format: activeFormat,
            quality: preset.quality,
            fps: preset.fps,
            bitrate: preset.bitrate,
            source: "video_button",
          },
        },
        (res) => {
          if (chrome.runtime.lastError) {
            setFinished(false, "Yenile");
            showToast("Eklentiyi chrome://extensions sayfasından yenile.", "err");
            return;
          }
          if (res?.ok) {
            setWorking("İndiriliyor", 5);
            startPolling();
          } else {
            setFinished(false, res?.offline ? "Kapalı" : "Hata");
            showToast(
              res?.offline
                ? "Bazen De Video uygulaması kapalı. Açıp tekrar dene."
                : res?.error || "İndirme başlatılamadı.",
              "err",
              4500
            );
          }
        }
      );
    }

    btn.addEventListener("pointerdown", stopBubble);
    btn.addEventListener("mousedown", stopBubble);
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;
      openMenuFor(wrap, btn, getUrl, startDownload, isGif);
    });

    return wrap;
  }

  function isGifMedia(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (tag === "IMG") {
      const src = (el.currentSrc || el.src || "").toLowerCase();
      return /\.gif(\?|$)/.test(src);
    }
    if (tag === "VIDEO") {
      const src = (el.currentSrc || el.src || "").toLowerCase();
      const host = location.hostname.toLowerCase();
      if (/\.gifv?(\?|$)|tweet_video|giphy|tenor/.test(src)) return true;
      if (host.includes("giphy.") || host.includes("tenor.")) return true;
      if (el.loop && el.muted && !el.controls && el.duration > 0 && el.duration <= 20) return true;
      if (el.closest('[data-testid="tweetPhoto"]')?.querySelector("span")?.textContent?.trim() === "GIF") return true;
    }
    return false;
  }

  function isAudioOnlySrc(url) {
    const lower = url.toLowerCase();
    return (
      /mime=audio|audio_only|\/audio\//i.test(lower) ||
      /[?&]itag=(139|140|141|249|250|251)(&|$)/i.test(lower) ||
      /\.(m4a|mp3|opus|ogg|aac)(\?|$)/i.test(lower)
    );
  }

  function directMediaSrc(video) {
    if (video.tagName === "IMG") {
      const s = video.currentSrc || video.src;
      return s && /^https?:\/\//i.test(s) ? s : null;
    }
    const candidates = [video.currentSrc, video.src];
    video.querySelectorAll("source").forEach((s) => candidates.push(s.src));
    for (const c of candidates) {
      if (!c || c.startsWith("blob:") || c.startsWith("data:")) continue;
      if (isAudioOnlySrc(c)) continue;
      if (/^https?:\/\//i.test(c) && /\.(mp4|webm|m3u8|mov|gif)(\?|$)/i.test(c)) {
        return c;
      }
    }
    return null;
  }

  function findClosestArticleByRect(el) {
    const er = el.getBoundingClientRect();
    const ecx = er.left + er.width / 2;
    const ecy = er.top + er.height / 2;
    let best = null;
    let bestArea = 0;
    document.querySelectorAll('article[data-testid="tweet"], article').forEach((art) => {
      const ar = art.getBoundingClientRect();
      if (ecx >= ar.left && ecx <= ar.right && ecy >= ar.top && ecy <= ar.bottom) {
        const area = ar.width * ar.height;
        if (!best || area < bestArea) {
          best = art;
          bestArea = area;
        }
      }
    });
    return best;
  }

  function resolveVideoUrl(video) {
    const host = location.hostname;

    if (host.includes("youtube.com")) {
      if (location.pathname.startsWith("/shorts/")) return location.href;
      if (location.pathname.startsWith("/watch")) return location.href;
      const card = video.closest("ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer");
      const a = card?.querySelector('a#thumbnail[href*="/watch"], a[href*="/shorts/"]');
      return a?.href || location.href;
    }

    if (host.includes("x.com") || host.includes("twitter.com")) {
      const article = video.closest('article[data-testid="tweet"]') || findClosestArticleByRect(video);
      if (article) {
        const statusFromTime = article.querySelector("a time")?.closest("a")?.href;
        const anyStatus = article.querySelector('a[href*="/status/"]')?.href;
        if (statusFromTime) return statusFromTime;
        if (anyStatus) return anyStatus.split("/photo/")[0].split("/video/")[0];
        const media = directMediaSrc(video);
        if (media) return media;
      }
      const direct = directMediaSrc(video);
      if (direct) return direct;
      if (location.pathname.includes("/status/")) return location.href;
      return "";
    }

    if (host.includes("reddit.com")) {
      const post = video.closest("shreddit-post");
      const pl = post?.getAttribute("permalink");
      return pl ? `https://www.reddit.com${pl}` : location.href;
    }

    if (host.includes("tiktok.com")) {
      if (/\/video\//.test(location.pathname)) return location.href;
      const card = video.closest('[data-e2e*="item"], [class*="DivItemContainer"], article') || video.parentElement;
      const a = card?.querySelector('a[href*="/video/"]');
      return a?.href || location.href;
    }

    if (host.includes("instagram.com")) {
      if (/\/(reel|reels|p)\//.test(location.pathname)) return location.href;
      const card = video.closest("article") || video.parentElement;
      const a = card?.querySelector('a[href*="/reel/"], a[href*="/p/"]');
      return a?.href || location.href;
    }

    if (host.includes("rule34")) {
      return directMediaSrc(video) || location.href;
    }

    if (host.includes("pornhub.") || host.includes("xvideos.") || host.includes("xnxx.") || host.includes("xhamster.")) {
      const card = video.closest(".videoblock, .thumb-block, .pcVideoListItem");
      const a = card?.querySelector('a[href*="view_video"], a[href*="/video"]');
      if (a?.href) return a.href;
      return location.href;
    }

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
      return;
    }

    ensureYouTubeStyle();
    hideNativeYouTubeDownload();

    // Olası eski/kopya overlay butonlarını temizle
    document.querySelectorAll("ytd-watch-metadata [data-bdv-injected]:not(.bdv-yt-main)").forEach((el) => {
      el.remove();
    });

    const bar = getYouTubeTargetBar();
    if (!bar) return;

    const existing = Array.from(document.querySelectorAll(".bdv-yt-main"));
    if (existing.length > 0) {
      const primary = existing[0];
      existing.slice(1).forEach((el) => el.remove());
      if (primary.parentElement !== bar) {
        bar.appendChild(primary);
      }
      return;
    }

    bar.appendChild(createButton(() => location.href, { ytMain: true }));
  }

  function injectXBar() {
    document.querySelectorAll('article[data-testid="tweet"]').forEach((article) => {
      if (article.querySelector("[data-bdv-injected]")) return;
      if (!article.querySelector("video, [data-testid='videoPlayer']")) return;
      const group = article.querySelector('[role="group"]');
      if (!group) return;
      const getTweetUrl = () => {
        const t = article.querySelector("a time")?.closest("a");
        return t?.href || location.href;
      };
      group.appendChild(createButton(getTweetUrl, { compact: true }));
    });
  }

  function injectRedditBar() {
    document.querySelectorAll("shreddit-post").forEach((post) => {
      if (post.querySelector("[data-bdv-injected]")) return;
      const isVideo =
        post.getAttribute("post-type") === "video" ||
        post.querySelector("video, shreddit-player, shreddit-player-2");
      if (!isVideo) return;
      const permalink = post.getAttribute("permalink");
      const getPostUrl = () => (permalink ? `https://www.reddit.com${permalink}` : location.href);
      const bar = post.querySelector('[slot="action-bar"], .action-bar');
      if (bar) bar.appendChild(createButton(getPostUrl, { compact: true }));
    });
  }

  function findAnchorParent(el) {
    let p = el.parentElement;
    if (!p) return null;
    for (let i = 0; i < 3 && p; i++) {
      const style = getComputedStyle(p);
      const tag = p.tagName;
      if (style.display !== "contents" && tag !== "PICTURE" && tag !== "BODY" && tag !== "HTML") {
        break;
      }
      p = p.parentElement;
    }
    if (!p || p === document.body || p === document.documentElement) return null;
    return p;
  }

  function updateOverlayVisibility(el, wrap) {
    if (document.fullscreenElement) {
      wrap.style.display = "none";
      return;
    }
    const r = el.getBoundingClientRect();
    const minW = el.tagName === "IMG" ? MIN_GIF_W : MIN_W;
    const minH = el.tagName === "IMG" ? MIN_GIF_H : MIN_H;
    wrap.style.display = r.width >= minW && r.height >= minH ? "inline-flex" : "none";
  }

  function attachOverlay(el, getUrl, isGif) {
    const anchor = findAnchorParent(el);
    if (!anchor) return;
    if (getComputedStyle(anchor).position === "static") {
      anchor.style.position = "relative";
    }
    const wrap = createButton(getUrl, { compact: true, overlay: true, isGif });
    anchor.appendChild(wrap);
    videoOverlays.set(el, wrap);
    updateOverlayVisibility(el, wrap);
  }

  function syncVideoOverlays() {
    for (const [el, wrap] of videoOverlays.entries()) {
      if (!el.isConnected || !wrap.isConnected) {
        wrap.remove();
        videoOverlays.delete(el);
      }
    }

    const host = location.hostname;
    const skipYtWatch = host.includes("youtube.com") && location.pathname.startsWith("/watch");
    if (skipYtWatch) {
      for (const [el, wrap] of videoOverlays.entries()) {
        wrap.remove();
        videoOverlays.delete(el);
      }
      return;
    }

    document.querySelectorAll("video").forEach((video) => {
      if (!videoOverlays.has(video)) {
        attachOverlay(video, () => resolveVideoUrl(video), isGifMedia(video));
      } else {
        updateOverlayVisibility(video, videoOverlays.get(video));
      }
    });

    document.querySelectorAll('img[src*=".gif"]').forEach((img) => {
      if (!isGifMedia(img)) return;
      if (!videoOverlays.has(img)) {
        attachOverlay(img, () => directMediaSrc(img) || location.href, true);
      } else {
        updateOverlayVisibility(img, videoOverlays.get(img));
      }
    });
  }

  function scan() {
    const host = location.hostname;
    if (host.includes("youtube.com")) injectYouTubeBar();
    else if (host.includes("x.com") || host.includes("twitter.com")) injectXBar();
    else if (host.includes("reddit.com")) injectRedditBar();

    document.querySelectorAll(".bdv-wrap").forEach(applyThemeClasses);
    syncVideoOverlays();
  }

  let scanTimer = null;
  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 160);
  }

  function handleScrollCloseMenu() {
    if (sharedMenu && sharedMenu.classList.contains("open")) {
      closeMenu();
    }
  }

  function handleVisibilityChange() {
    for (const [el, wrap] of videoOverlays.entries()) {
      if (!el.isConnected) {
        wrap.remove();
        videoOverlays.delete(el);
      } else {
        updateOverlayVisibility(el, wrap);
      }
    }
  }

  scan();
  setInterval(scan, 1000);
  window.addEventListener("yt-navigate-finish", scheduleScan);
  window.addEventListener("popstate", scheduleScan);
  window.addEventListener("scroll", handleScrollCloseMenu, { passive: true, capture: true });
  window.addEventListener("resize", handleVisibilityChange, { passive: true });
  document.addEventListener("fullscreenchange", handleVisibilityChange);
  new MutationObserver(scheduleScan).observe(document.documentElement, { childList: true, subtree: true });
})();