const connPill = document.getElementById("conn-pill");
const urlInput = document.getElementById("url");
const formatSel = document.getElementById("format");
const qualitySel = document.getElementById("quality");
const dlBtn = document.getElementById("dl-btn");
const msgEl = document.getElementById("msg");
const progEl = document.getElementById("prog");
const pStage = document.getElementById("p-stage");
const pPct = document.getElementById("p-pct");
const pFill = document.getElementById("p-fill");
const pSpeed = document.getElementById("p-speed");
const pEta = document.getElementById("p-eta");

let pollTimer = null;

function setMsg(text, kind = "") {
  msgEl.className = "msg " + kind;
  msgEl.textContent = text;
}

function fillQualityOptions() {
  if (formatSel.value === "audio") {
    qualitySel.innerHTML =
      '<option value="320K" selected>320 kbps</option>' +
      '<option value="192K">192 kbps</option>' +
      '<option value="128K">128 kbps</option>';
  } else if (formatSel.value === "gif") {
    qualitySel.innerHTML =
      '<option value="best" selected>Orijinal</option>' +
      '<option value="720">720p</option>' +
      '<option value="480">480p (Küçük)</option>';
  } else {
    qualitySel.innerHTML =
      '<option value="best">En İyi</option>' +
      '<option value="2160">4K (2160p)</option>' +
      '<option value="1080" selected>1080p (Önerilen)</option>' +
      '<option value="720">720p</option>' +
      '<option value="480">480p</option>';
  }
}

formatSel.addEventListener("change", fillQualityOptions);

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const u = tabs?.[0]?.url || "";
  if (u.startsWith("http")) urlInput.value = u;
});

function checkConn() {
  chrome.runtime.sendMessage({ type: "PING" }, (res) => {
    if (res?.online) {
      connPill.className = "pill on";
      connPill.textContent = `Bağlı v${res.data?.version || ""}`.trim();
      dlBtn.disabled = false;
      pollStatusOnce();
    } else {
      connPill.className = "pill off";
      connPill.textContent = "Kapalı";
      setMsg("Şipşak masaüstü uygulaması kapalı.", "err");
    }
  });
}

function renderStatus(s) {
  if (!s) return;
  if (s.active || s.percent > 0) {
    progEl.style.display = "block";
    pStage.textContent = s.stage || "İşleniyor...";
    pPct.textContent = `${Number(s.percent || 0).toFixed(0)}%`;
    pFill.style.width = `${Math.max(0, Math.min(100, Number(s.percent || 0)))}%`;
    pSpeed.textContent = `Hız: ${s.speed || "-"}`;
    pEta.textContent = `Kalan: ${s.eta || "-"}`;
  }
}

function pollStatusOnce() {
  chrome.runtime.sendMessage({ type: "STATUS" }, (res) => {
    if (res?.online && res.data?.active) {
      renderStatus(res.data);
      pollStatus();
    }
  });
}

function pollStatus() {
  clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    chrome.runtime.sendMessage({ type: "STATUS" }, (res) => {
      if (!res?.online || !res.data) return;
      const s = res.data;
      renderStatus(s);
      if (!s.active && s.last_ok) {
        clearInterval(pollTimer);
        setMsg(s.last_msg || "İndirme tamamlandı!", "ok");
      } else if (!s.active && s.last_error) {
        clearInterval(pollTimer);
        setMsg(s.last_error, "err");
      }
    });
  }, 600);
}

dlBtn.addEventListener("click", () => {
  const url = urlInput.value.trim();
  if (!url) {
    setMsg("Lütfen bir video linki gir.", "err");
    return;
  }
  const isAudio = formatSel.value === "audio";
  dlBtn.disabled = true;
  setMsg("Gönderiliyor...");
  chrome.runtime.sendMessage(
    {
      type: "DOWNLOAD",
      payload: {
        url,
        format: formatSel.value,
        quality: isAudio ? "best" : qualitySel.value,
        fps: "best",
        bitrate: isAudio ? qualitySel.value : "320K",
        source: "popup",
      },
    },
    (res) => {
      dlBtn.disabled = false;
      if (res?.ok) {
        setMsg("İndirme başlatıldı!", "ok");
        pollStatus();
      } else {
        setMsg(res?.error || "İndirme başlatılamadı.", "err");
      }
    }
  );
});

checkConn();

const SITE_KEYS = ["instagram", "x", "reddit", "rule34", "pornhub", "youtube", "tiktok", "spotify", "apple_music"];

function normalizeBtnCfg(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const srcSites = src.sites && typeof src.sites === "object" ? src.sites : {};
  const sites = {};
  for (const k of SITE_KEYS) {
    sites[k] = srcSites[k] !== false;
  }
  return {
    enabled: src.enabled !== false,
    html5: src.html5 !== false,
    sites,
  };
}

const bEnabled = document.getElementById("b-enabled");
const bHtml5 = document.getElementById("b-html5");
const bSubGroup = document.getElementById("b-sub-group");
const bReset = document.getElementById("b-reset");
const bSiteInputs = {};
for (const k of SITE_KEYS) {
  bSiteInputs[k] = document.getElementById(`b-site-${k}`);
}

let btnCfg = normalizeBtnCfg(null);

function syncBtnCfgUI() {
  bEnabled.checked = btnCfg.enabled;
  bHtml5.checked = btnCfg.html5;
  bHtml5.disabled = !btnCfg.enabled;
  bSubGroup.classList.toggle("dim", !btnCfg.enabled);
  bReset.disabled = !btnCfg.enabled;
  for (const k of SITE_KEYS) {
    if (bSiteInputs[k]) {
      bSiteInputs[k].checked = btnCfg.sites[k];
      bSiteInputs[k].disabled = !btnCfg.enabled;
    }
  }
}

function saveBtnCfg() {
  chrome.storage.local.set({ bdv_btn_cfg: btnCfg });
}

chrome.storage.local.get(["bdv_btn_cfg"], (r) => {
  btnCfg = normalizeBtnCfg(r?.bdv_btn_cfg);
  syncBtnCfgUI();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.bdv_btn_cfg) {
    btnCfg = normalizeBtnCfg(changes.bdv_btn_cfg.newValue);
    syncBtnCfgUI();
  }
});

bEnabled.addEventListener("change", () => {
  btnCfg.enabled = bEnabled.checked;
  syncBtnCfgUI();
  saveBtnCfg();
});

bHtml5.addEventListener("change", () => {
  btnCfg.html5 = bHtml5.checked;
  saveBtnCfg();
});

for (const k of SITE_KEYS) {
  if (bSiteInputs[k]) {
    bSiteInputs[k].addEventListener("change", () => {
      btnCfg.sites[k] = bSiteInputs[k].checked;
      saveBtnCfg();
    });
  }
}

bReset.addEventListener("click", () => {
  btnCfg = normalizeBtnCfg(null);
  syncBtnCfgUI();
  saveBtnCfg();
});

const cBlur = document.getElementById("c-blur");
const cBlurV = document.getElementById("c-blur-v");
const cOp = document.getElementById("c-op");
const cOpV = document.getElementById("c-op-v");
const cBg = document.getElementById("c-bg");
const cFg = document.getElementById("c-fg");
const cReset = document.getElementById("c-reset");

let uiCfg = { blur: 10, opacity: 86, bg: "", fg: "auto" };

function syncCfgInputs() {
  cBlur.value = uiCfg.blur;
  cBlurV.textContent = `${uiCfg.blur}px`;
  cOp.value = uiCfg.opacity;
  cOpV.textContent = `${uiCfg.opacity}%`;
  if (uiCfg.bg) cBg.value = uiCfg.bg;
  cFg.value = uiCfg.fg || "auto";
}

function saveCfg() {
  chrome.storage.local.set({ bdv_ui_cfg: uiCfg });
}

chrome.storage.local.get(["bdv_ui_cfg"], (r) => {
  if (r?.bdv_ui_cfg) uiCfg = { ...uiCfg, ...r.bdv_ui_cfg };
  syncCfgInputs();
});

cBlur.addEventListener("input", () => {
  uiCfg.blur = Number(cBlur.value);
  cBlurV.textContent = `${uiCfg.blur}px`;
  saveCfg();
});
cOp.addEventListener("input", () => {
  uiCfg.opacity = Number(cOp.value);
  cOpV.textContent = `${uiCfg.opacity}%`;
  saveCfg();
});
cBg.addEventListener("input", () => {
  uiCfg.bg = cBg.value;
  saveCfg();
});
document.querySelectorAll(".chip[data-bg]").forEach((ch) => {
  ch.addEventListener("click", () => {
    uiCfg.bg = ch.dataset.bg;
    if (uiCfg.bg) cBg.value = uiCfg.bg;
    saveCfg();
  });
});
cFg.addEventListener("change", () => {
  uiCfg.fg = cFg.value;
  saveCfg();
});
cReset.addEventListener("click", () => {
  uiCfg = { blur: 10, opacity: 86, bg: "", fg: "auto" };
  syncCfgInputs();
  saveCfg();
});