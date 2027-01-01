/* What the page does beyond HTML and CSS. All of it is optional: without this
   file the menu is a row of links, a screenshot is a link to its picture, the ways to
   install stand one below the other, and the theme is that of the system. */

(function () {
  "use strict";

  // ── Bar and menu ───────────────────────────────────────────────────────

  const bar = document.getElementById("bar");
  const menuButton = document.getElementById("menu-toggle");
  const nav = document.getElementById("bar-nav");
  // Not there while the page is in one language only.
  const languages = document.getElementById("languages");

  const onScroll = () => bar.classList.toggle("scrolled", window.scrollY > 24);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  function setMenu(open) {
    bar.classList.toggle("open", open);
    menuButton.setAttribute("aria-expanded", String(open));
  }
  menuButton.addEventListener("click", () => setMenu(!bar.classList.contains("open")));
  nav.addEventListener("click", (event) => {
    if (event.target.closest("a")) setMenu(false);
  });
  document.addEventListener("click", (event) => {
    if (!bar.contains(event.target)) setMenu(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // The inner one first: on a phone the languages are in the menu.
    if (languages?.open) {
      languages.open = false;
      languages.querySelector("summary").focus();
    } else if (bar.classList.contains("open")) {
      setMenu(false);
      menuButton.focus();
    }
  });
  // The links come before the button in the page: from the button of the open
  // menu, Tab goes to the first of them instead of past the menu.
  menuButton.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || event.shiftKey || !bar.classList.contains("open")) return;
    event.preventDefault();
    nav.querySelector("a").focus();
  });
  // Tabbing out of the open menu closes it, so the focus is never behind it.
  bar.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !bar.contains(event.relatedTarget)) setMenu(false);
  });

  // ── Languages ──────────────────────────────────────────────────────────

  // The script in the <head> of the English page reads the same key (tools/localize.py).
  const LANGUAGE_KEY = "simplepaperless.site.language";

  document.addEventListener("click", (event) => {
    if (languages && !languages.contains(event.target)) languages.open = false;
    const link = event.target.closest("a[hreflang]");
    if (!link) return;
    try {
      localStorage.setItem(LANGUAGE_KEY, link.hreflang);
    } catch {
      // Storage is blocked: the link leads to the page all the same.
    }
  });
  languages?.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !languages.contains(event.relatedTarget)) languages.open = false;
  });

  // ── Light and dark ─────────────────────────────────────────────────────

  // The script in the <head> reads the same key, before the first paint.
  const THEME_KEY = "simplepaperless.site.theme";
  const root = document.documentElement;
  const themeButton = document.getElementById("theme-toggle");
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

  function showTheme() {
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : systemDark.matches;
    themeButton.setAttribute("aria-label", dark ? themeButton.dataset.toLight : themeButton.dataset.toDark);
    // Until somebody chooses, the two tags follow the system by themselves.
    if (!root.dataset.theme) return dark;
    const band = getComputedStyle(root).getPropertyValue("--band").trim();
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = band;
    return dark;
  }
  themeButton.addEventListener("click", () => {
    root.dataset.theme = showTheme() ? "light" : "dark";
    showTheme();
    try {
      localStorage.setItem(THEME_KEY, root.dataset.theme);
    } catch {
      // Storage is blocked: the choice holds for this page.
    }
  });
  systemDark.addEventListener("change", showTheme);
  showTheme();

  // ── The scene of "How it works" ────────────────────────────────────────

  const flowButton = document.getElementById("flow-toggle");
  flowButton?.addEventListener("click", () => {
    const paused = flowButton.closest(".flow").classList.toggle("paused");
    flowButton.setAttribute("aria-label", paused ? flowButton.dataset.play : flowButton.dataset.pause);
  });

  // ── Tabs: the ways to install ──────────────────────────────────────────

  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const panelOf = (tab) => document.getElementById(tab.getAttribute("aria-controls"));

  function choose(chosen) {
    for (const tab of tabs) {
      tab.setAttribute("aria-selected", String(tab === chosen));
      // One stop for Tab; the arrow keys go from one tab to the other.
      tab.tabIndex = tab === chosen ? 0 : -1;
      panelOf(tab).classList.toggle("chosen", tab === chosen);
    }
  }
  for (const [index, tab] of tabs.entries()) {
    // Set here, because without this script there are no tabs to be the panel of.
    panelOf(tab).setAttribute("role", "tabpanel");
    panelOf(tab).setAttribute("aria-labelledby", tab.id);
    tab.addEventListener("click", () => choose(tab));
    tab.addEventListener("keydown", (event) => {
      const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const target = tabs.at(next % tabs.length);
      choose(target);
      target.focus();
    });
  }

  // ── Copy buttons ───────────────────────────────────────────────────────

  for (const button of document.querySelectorAll("[data-copy]")) {
    const label = button.querySelector("span");
    const idle = label.textContent;
    button.addEventListener("click", async () => {
      const code = document.getElementById(button.dataset.copy);
      try {
        await navigator.clipboard.writeText(code.textContent);
      } catch {
        // No permission: select the text, so that the keyboard can copy it.
        window.getSelection().selectAllChildren(code);
        return;
      }
      button.classList.add("copied");
      label.textContent = button.dataset.copied;
      setTimeout(() => {
        button.classList.remove("copied");
        label.textContent = idle;
      }, 2000);
    });
  }

  // ── Lightbox ───────────────────────────────────────────────────────────

  const lightbox = document.getElementById("lightbox");
  if (lightbox && lightbox.showModal) {
    const picture = lightbox.querySelector("img");
    const view = lightbox.querySelector(".lightbox-view");
    const caption = document.getElementById("lightbox-caption");
    let shots = [];
    let current = 0;

    function show(index) {
      current = (index + shots.length) % shots.length;
      const shot = shots[current];
      const small = shot.querySelector("img");
      picture.width = small.getAttribute("width");
      picture.height = small.getAttribute("height");
      picture.classList.toggle("landscape", picture.width > picture.height);
      picture.alt = small.alt;
      picture.src = shot.href;
      caption.textContent = shot.dataset.caption;
      view.scrollTo(0, 0);
    }

    document.addEventListener("click", (event) => {
      const shot = event.target.closest("a.shot");
      // A click that asks for a new tab stays what it is: the link to the picture.
      if (!shot || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      shots = [...document.querySelectorAll("a.shot")];
      show(shots.indexOf(shot));
      lightbox.showModal();
    });
    lightbox.addEventListener("click", (event) => {
      const step = event.target.closest("[data-step]");
      if (step) show(current + Number(step.dataset.step));
      else if (event.target.closest("[data-close]") || event.target === view) lightbox.close();
    });
    lightbox.addEventListener("keydown", (event) => {
      // In the picture's own scroll area the arrow keys move the picture, if it is larger.
      if (event.target === view && view.scrollWidth > view.clientWidth) return;
      if (event.key === "ArrowLeft") show(current - 1);
      if (event.key === "ArrowRight") show(current + 1);
    });
    lightbox.addEventListener("close", () => {
      picture.removeAttribute("src");
      shots[current]?.focus({ preventScroll: false });
    });
  }

  // ── Reveal on scroll ───────────────────────────────────────────────────

  const hidden = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) {
    for (const element of hidden) element.classList.add("seen");
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        target.classList.add("seen");
        observer.unobserve(target);
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  );
  for (const element of hidden) observer.observe(element);
})();
