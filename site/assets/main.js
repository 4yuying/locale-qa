async function initializeWebsite() {
  const { t } = await import("./i18n.js");

  function initializeCopyButtons() {
    document.querySelectorAll("[data-copy]").forEach((button) => {
      const label = button.textContent.trim();
      let restoreLabel;
      button.addEventListener("click", async () => {
        const target = document.getElementById(
          button.getAttribute("data-copy"),
        );
        if (target === null) return;

        const status = document.getElementById("copy-status");
        const content = target.textContent.trim();
        const text =
          target.closest(".terminal-prompt") === null
            ? content
            : content.replace(/\s+/g, " ");
        try {
          await navigator.clipboard.writeText(text);
          button.textContent = t("Copied");
          if (status !== null)
            status.textContent = t("Code copied to clipboard.");
        } catch {
          const range = document.createRange();
          range.selectNodeContents(target);
          const selection = window.getSelection();
          if (selection !== null) {
            selection.removeAllRanges();
            selection.addRange(range);
          }
          button.textContent = t("Selected");
          if (status !== null)
            status.textContent = t(
              "Code selected. Use your keyboard to copy it.",
            );
        }

        window.clearTimeout(restoreLabel);
        restoreLabel = window.setTimeout(() => {
          button.textContent = label;
        }, 2000);
      });
    });
  }

  function initializeStepComparisons() {
    document
      .querySelectorAll("[data-step-comparison]")
      .forEach((comparison) => {
        const buttons = comparison.querySelectorAll("[data-select-step]");
        const selectStep = (button) => {
          const selected = button.getAttribute("data-select-step");
          buttons.forEach((candidate) => {
            candidate.setAttribute(
              "aria-pressed",
              String(candidate === button),
            );
          });
          comparison.querySelectorAll("[data-step]").forEach((fragment) => {
            fragment.classList.toggle(
              "is-active",
              fragment.getAttribute("data-step") === selected,
            );
          });
          comparison.querySelectorAll("[data-step-note]").forEach((note) => {
            note.hidden = note.getAttribute("data-step-note") !== selected;
          });
        };
        buttons.forEach((button) => {
          button.addEventListener("click", () => selectStep(button));
        });
        const initial = Array.from(buttons).find(
          (button) => button.getAttribute("aria-pressed") === "true",
        );
        if (initial) selectStep(initial);
      });
  }

  function initializeLinkedDetails() {
    const revealTarget = (fragment) => {
      if (!fragment || !fragment.startsWith("#")) return;
      let id;
      try {
        id = decodeURIComponent(fragment.slice(1));
      } catch {
        return;
      }
      const target = document.getElementById(id);
      if (!target) return;
      let opened = false;
      for (let element = target; element; element = element.parentElement) {
        if (element instanceof HTMLDetailsElement && !element.open) {
          element.open = true;
          opened = true;
        }
      }
      if (opened) target.scrollIntoView({ block: "start" });
    };
    window.addEventListener("hashchange", () =>
      revealTarget(window.location.hash),
    );
    document.querySelectorAll('a[href^="#"]').forEach((link) => {
      link.addEventListener("click", () =>
        revealTarget(link.getAttribute("href")),
      );
    });
    revealTarget(window.location.hash);
  }

  function initializeBackToTop() {
    const link = document.querySelector(".back-to-top");
    if (link === null) return;

    const updateVisibility = () => {
      link.hidden = window.scrollY < 400;
    };
    window.addEventListener("scroll", updateVisibility, { passive: true });
    updateVisibility();

    link.addEventListener("click", (event) => {
      event.preventDefault();
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
      document.querySelector(".brand")?.focus({ preventScroll: true });
    });
  }

  function initializeCasebookFilter() {
    const container = document.querySelector("[data-casebook-filter]");
    if (container === null) return;
    const buttons = container.querySelectorAll("[data-filter-module]");
    const rows = document.querySelectorAll("[data-case-row]");
    const countLabel = document.querySelector("[data-casebook-count]");

    const applyFilter = (moduleName) => {
      let visible = 0;
      rows.forEach((row) => {
        const match =
          moduleName === "all" ||
          row.getAttribute("data-case-row") === moduleName;
        row.hidden = !match;
        if (match) visible += 1;
      });
      buttons.forEach((button) => {
        button.setAttribute(
          "aria-pressed",
          String(button.getAttribute("data-filter-module") === moduleName),
        );
      });
      if (countLabel) {
        countLabel.textContent = t("Showing {count} of 22 paired cases", {
          count: visible,
        });
      }
    };

    buttons.forEach((button) => {
      button.addEventListener("click", () => {
        applyFilter(button.getAttribute("data-filter-module"));
      });
    });
    applyFilter("all");
  }

  initializeCopyButtons();
  initializeStepComparisons();
  initializeLinkedDetails();
  initializeBackToTop();
  initializeCasebookFilter();
}

initializeWebsite().catch((cause) => {
  console.error("Website initialization failed", cause);
});
