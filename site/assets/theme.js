// Keep the theme in sync with user choices after the initial paint.
(() => {
  const root = document.documentElement;
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const storageKey = "locale-qa-theme";
  const parseChoice = (value) =>
    value === "light" || value === "dark" ? value : null;
  let choice = null;
  let storage = null;
  try {
    storage = window.localStorage;
    choice = parseChoice(storage.getItem(storageKey));
  } catch {
    // Theme switching still works when storage is unavailable.
  }

  const applyTheme = () => {
    const theme = choice ?? (system.matches ? "dark" : "light");
    root.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === "dark" ? "#1e1e2e" : "#ffffff";
    window.dispatchEvent(new Event("website-theme-change"));
  };

  applyTheme();
  system.addEventListener("change", () => {
    if (choice === null) applyTheme();
  });
  window.addEventListener("storage", (event) => {
    if (
      storage !== null &&
      event.storageArea === storage &&
      (event.key === storageKey || event.key === null)
    ) {
      try {
        choice = parseChoice(storage.getItem(storageKey));
      } catch {
        return;
      }
      applyTheme();
    }
  });

  const initializeToggle = async () => {
    const button = document.querySelector("[data-theme-toggle]");
    if (button === null) return;
    const { t } = await import("./i18n.js");
    const updateLabel = () => {
      const label =
        root.dataset.theme === "dark"
          ? t("Switch to light mode")
          : t("Switch to dark mode");
      button.setAttribute("aria-label", label);
      button.title = label;
    };
    window.addEventListener("website-theme-change", updateLabel);
    button.addEventListener("click", () => {
      choice = root.dataset.theme === "dark" ? "light" : "dark";
      try {
        storage?.setItem(storageKey, choice);
      } catch {
        // Retain choice for the current page session.
      }
      applyTheme();
    });
    updateLabel();
    button.hidden = false;
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      initializeToggle().catch((cause) => {
        console.error("Theme toggle initialization failed", cause);
      });
    });
  } else {
    initializeToggle().catch((cause) => {
      console.error("Theme toggle initialization failed", cause);
    });
  }
})();
