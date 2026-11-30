import { t } from "./i18n.js";

function initializeOverflowLab() {
  const lab = document.querySelector("[data-overflow-lab]");
  if (lab === null) return;

  const locales = {
    en: {
      code: "en",
      dir: "ltr",
      label: "Manage privacy",
    },
    de: {
      code: "de",
      dir: "ltr",
      label: "Datenschutzeinstellungen verwalten",
    },
    ja: {
      code: "ja",
      dir: "ltr",
      label: "プライバシー設定を管理する",
    },
    ar: {
      code: "ar",
      dir: "rtl",
      label: "إدارة إعدادات الخصوصية",
    },
    pseudo: {
      code: "en-x-pseudo",
      dir: "ltr",
      label: "[!! Mäñägë prïväçÿ sëttïñgs +35% !!]",
    },
  };

  const button = lab.querySelector("[data-overflow-preview]");
  const localeButtons = lab.querySelectorAll("[data-lab-locale]");
  const modeButtons = lab.querySelectorAll("[data-lab-mode]");
  const widthSlider = lab.querySelector("[data-lab-width]");
  const widthOutput = lab.querySelector("[data-lab-width-out]");
  const stageMeta = lab.querySelector("[data-lab-stage-meta]");
  const readout = lab.querySelector("[data-lab-readout]");

  let currentLocale = "en";
  let currentMode = "broken";
  let currentWidth = 140;

  const measureAndRender = () => {
    const entry = locales[currentLocale];
    button.textContent = entry.label;
    button.lang = entry.code;
    button.dir = entry.dir;
    button.classList.toggle("mode-broken", currentMode === "broken");
    button.classList.toggle("mode-fixed", currentMode === "fixed");

    if (currentMode === "broken") {
      button.style.width = `${currentWidth}px`;
    } else {
      button.style.width = "";
    }

    widthSlider.disabled = currentMode === "fixed";
    widthOutput.textContent =
      currentMode === "fixed" ? t("auto (min 140px)") : `${currentWidth}px`;
    stageMeta.textContent =
      currentMode === "broken"
        ? `button.btn-de · width: ${currentWidth}px; white-space: nowrap; overflow: hidden;`
        : `button.btn-de · min-width: 140px; white-space: normal;`;

    // Force live layout geometry readback in the browser
    const containerWidthPx = Math.round(button.clientWidth);
    const contentWidthPx = Math.round(button.scrollWidth);
    const excessPx = Math.max(0, contentWidthPx - containerWidthPx);
    const clipped = currentMode === "broken" && excessPx > 1;

    button.classList.toggle("is-clipped", clipped);
    readout.classList.toggle("state-fail", clipped);
    readout.classList.toggle("state-pass", !clipped);

    if (clipped) {
      readout.innerHTML =
        `<span class="lab-badge fail">TEXT_TRUNCATED · exit 1</span><br>` +
        `selector: button.btn-de (${entry.code})<br>` +
        `containerWidthPx: ${containerWidthPx} · contentWidthPx: ${contentWidthPx} · <strong>excessPx: +${excessPx}px</strong><br>` +
        `${t("Fix: replace fixed width with min-width and allow wrapping.")}`;
    } else if (currentMode === "fixed") {
      readout.innerHTML =
        `<span class="lab-badge pass">0 critical · exit 0</span><br>` +
        `selector: button.btn-de (${entry.code})<br>` +
        `containerWidthPx: ${containerWidthPx} · contentWidthPx: ${contentWidthPx} · excessPx: 0px<br>` +
        `${t("Verified: label fits cleanly without ellipsis clipping.")}`;
    } else {
      readout.innerHTML =
        `<span class="lab-badge pass">0 critical · exit 0</span><br>` +
        `selector: button.btn-de (${entry.code})<br>` +
        `containerWidthPx: ${containerWidthPx} · contentWidthPx: ${contentWidthPx} · excessPx: 0px<br>` +
        `${t("English fits inside 140px. Switch to German (DE) or Pseudo (+35%) to expose the fixed-width bug.")}`;
    }
  };

  localeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      currentLocale = btn.getAttribute("data-lab-locale");
      localeButtons.forEach((c) =>
        c.setAttribute("aria-pressed", String(c === btn)),
      );
      measureAndRender();
    });
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      currentMode = btn.getAttribute("data-lab-mode");
      modeButtons.forEach((c) =>
        c.setAttribute("aria-pressed", String(c === btn)),
      );
      measureAndRender();
    });
  });

  widthSlider.addEventListener("input", () => {
    currentWidth = Number(widthSlider.value);
    measureAndRender();
  });

  window.addEventListener("resize", measureAndRender, { passive: true });
  measureAndRender();
}

function initializeRoundtripLab() {
  const lab = document.querySelector("[data-roundtrip-lab]");
  if (lab === null) return;

  const scenarios = {
    "raw-roundtrip": {
      input: "𠮷野家 · 👩🏽‍💻 · Café",
      brokenReadback: "??野家 · 👩?? · Café",
      fixedReadback: "𠮷野家 · 👩🏽‍💻 · Café",
      code: "UNICODE_TEXT_ROUNDTRIP",
      brokenDetail: t(
        "HTTP 200 returned on save, yet api_readback dropped supplementary Han U+20BB7 (𠮷) and ZWJ emoji modifiers (👩🏽‍💻).",
      ),
      fixedDetail: t(
        "api_readback matches the submitted UTF-8 string across supplementary Han, ZWJ emoji, and accented Latin.",
      ),
    },
    "grapheme-limit": {
      input: "Hi 👩🏽‍💻👩🏽‍💻👩🏽‍💻",
      brokenReadback: "Hi 👩🏽‍💻\uFFFD",
      fixedReadback: "Hi 👩🏽‍💻👩🏽‍💻",
      code: "UNICODE_GRAPHEME_TRUNCATION",
      brokenDetail: t(
        "UTF-16 slice(.slice(0, 10)) split a surrogate pair in half and produced a replacement character (U+FFFD).",
      ),
      fixedDetail: t(
        "Intl.Segmenter grapheme truncation kept whole connected emoji intact with zero orphaned surrogates.",
      ),
    },
    "nfc-storage": {
      input: "Cafe\u0301 (NFD · 5 code points)",
      brokenReadback: "Cafe\u0301 (NFD stored verbatim — search misses NFC)",
      fixedReadback: "Caf\u00e9 (NFC · 4 code points)",
      code: "UNICODE_NORMALIZATION_MISMATCH",
      brokenDetail: t(
        "Decomposed combining mark (e + U+0301) bypassed NFC normalization, breaking canonical search and deduplication.",
      ),
      fixedDetail: t(
        "Server normalized to declared NFC form before persistence; canonical read-back matches expected code points.",
      ),
    },
  };

  const variantButtons = lab.querySelectorAll("[data-rt-variant]");
  const caseButtons = lab.querySelectorAll("[data-rt-case]");
  const sendBtn = lab.querySelector('[data-rt-action="send"]');
  const readBtn = lab.querySelector('[data-rt-action="readback"]');
  const resetBtn = lab.querySelector('[data-rt-action="reset"]');
  const stageTag = lab.querySelector("[data-rt-stage-tag]");
  const valueEl = lab.querySelector("[data-rt-value]");
  const diffEl = lab.querySelector("[data-rt-diff]");
  const statusEl = lab.querySelector("[data-rt-status]");

  let variant = "broken";
  let caseId = "raw-roundtrip";
  let stage = "idle"; // idle | sent | readback

  const render = () => {
    const sc = scenarios[caseId];
    readBtn.disabled = stage !== "sent";

    if (stage === "idle") {
      stageTag.textContent = t("Step 0 · Input payload ready");
      valueEl.textContent = sc.input;
      diffEl.innerHTML = t(
        "Press 1. Send POST to submit the payload to the local API.",
      );
      statusEl.className = "lab-readout";
      statusEl.innerHTML = `<span class="lab-badge info">${caseId} (${variant})</span><br>${t("Waiting for submission. HTTP 200 alone will not verify persistence.")}`;
    } else if (stage === "sent") {
      stageTag.textContent = "Step 1 · POST /api/records → HTTP 200 OK";
      valueEl.textContent = sc.input;
      diffEl.innerHTML = `<strong>HTTP 200 OK</strong> — ${t("request_payload was accepted. Now press 2. Read back to inspect persisted storage.")}`;
      statusEl.className = "lab-readout";
      statusEl.innerHTML = `<span class="lab-badge info">HTTP 200 · unverified</span><br>${t("Outgoing payload succeeded, but persisted bytes have not been checked via api_readback yet.")}`;
    } else {
      const observed = variant === "broken" ? sc.brokenReadback : sc.fixedReadback;
      const failed = variant === "broken";
      stageTag.textContent = `Step 2 · GET /api/records → evidence.source: "api_readback"`;
      valueEl.textContent = observed;
      diffEl.innerHTML = failed
        ? `<strong class="rt-bad">${sc.code} (critical)</strong> — ${sc.brokenDetail}`
        : `<strong class="rt-good">0 critical · exit 0</strong> — ${sc.fixedDetail}`;
      statusEl.className = `lab-readout ${failed ? "state-fail" : "state-pass"}`;
      statusEl.innerHTML = failed
        ? `<span class="lab-badge fail">${sc.code} · exit 1</span><br>scenarioId: ${caseId}-broken · source: api_readback · httpStatus: 200`
        : `<span class="lab-badge pass">0 critical · exit 0</span><br>scenarioId: ${caseId}-fixed · source: api_readback · httpStatus: 200`;
    }
  };

  variantButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      variant = btn.getAttribute("data-rt-variant");
      stage = "idle";
      variantButtons.forEach((c) =>
        c.setAttribute("aria-pressed", String(c === btn)),
      );
      render();
    });
  });

  caseButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      caseId = btn.getAttribute("data-rt-case");
      stage = "idle";
      caseButtons.forEach((c) =>
        c.setAttribute("aria-pressed", String(c === btn)),
      );
      render();
    });
  });

  sendBtn.addEventListener("click", () => {
    stage = "sent";
    render();
  });

  readBtn.addEventListener("click", () => {
    stage = "readback";
    render();
  });

  resetBtn.addEventListener("click", () => {
    stage = "idle";
    render();
  });

  render();
}

function initializeHomeNavigation() {
  const menu = document.querySelector("[data-home-nav]");
  if (menu === null) return;
  const currentLabel = menu.querySelector("[data-home-nav-current]");
  if (currentLabel === null) return;
  const entries = Array.from(menu.querySelectorAll('a[href^="#"]'))
    .map((link) => ({
      link,
      target: document.getElementById(link.getAttribute("href").slice(1)),
    }))
    .filter((entry) => entry.target !== null);
  if (entries.length === 0) return;

  let sidebarLayout = window.getComputedStyle(menu).position === "fixed";
  menu.open = sidebarLayout;

  const updatePosition = () => {
    const offset = sidebarLayout ? 40 : 88;
    let current = entries[0];
    entries.forEach((entry) => {
      if (entry.target.getBoundingClientRect().top <= offset) current = entry;
    });
    if (
      window.scrollY + window.innerHeight >=
      document.documentElement.scrollHeight - 2
    ) {
      const selected = entries.find(
        (entry) => entry.link.hash === window.location.hash,
      );
      const selectedTop = selected?.target.getBoundingClientRect().top;
      current =
        selectedTop !== undefined &&
        selectedTop >= 0 &&
        selectedTop < window.innerHeight
          ? selected
          : entries[entries.length - 1];
    }
    entries.forEach((entry) => {
      if (entry === current)
        entry.link.setAttribute("aria-current", "location");
      else entry.link.removeAttribute("aria-current");
    });
    currentLabel.textContent = current.link.textContent;
  };

  const updateLayout = () => {
    const nextSidebarLayout =
      window.getComputedStyle(menu).position === "fixed";
    if (nextSidebarLayout !== sidebarLayout) {
      sidebarLayout = nextSidebarLayout;
      menu.open = sidebarLayout;
    }
    updatePosition();
  };

  let scheduled = false;
  const schedulePosition = () => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(() => {
      scheduled = false;
      updateLayout();
    });
  };

  entries.forEach(({ link, target }) => {
    link.addEventListener("click", () => {
      if (!sidebarLayout) menu.open = false;
      const heading = target.querySelector("h2") ?? target;
      heading.setAttribute("tabindex", "-1");
      window.requestAnimationFrame(() =>
        heading.focus({ preventScroll: true }),
      );
    });
  });

  const summary = menu.querySelector("summary");
  const dismiss = () => {
    if (sidebarLayout || !menu.open) return false;
    menu.open = false;
    return true;
  };

  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && dismiss()) summary?.focus();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!menu.contains(event.target)) dismiss();
  });
  window.addEventListener("scroll", schedulePosition, { passive: true });
  window.addEventListener("resize", schedulePosition, { passive: true });
  window.addEventListener("hashchange", schedulePosition);
  window.addEventListener("load", schedulePosition);
  updateLayout();
}

initializeOverflowLab();
initializeRoundtripLab();
initializeHomeNavigation();
