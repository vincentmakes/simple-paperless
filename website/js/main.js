/* What the page does beyond HTML and CSS. All of it is optional: without this
   file the menu is a row of links, and a screenshot is a link to its picture. */

(function () {
  "use strict";

  // ── Bar and menu ───────────────────────────────────────────────────────

  const bar = document.getElementById("bar");
  const menuButton = document.getElementById("menu-toggle");
  const nav = document.getElementById("bar-nav");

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
    if (event.key !== "Escape" || !bar.classList.contains("open")) return;
    setMenu(false);
    menuButton.focus();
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

  // ── Copy buttons ───────────────────────────────────────────────────────

  for (const button of document.querySelectorAll("[data-copy]")) {
    const label = button.querySelector("span");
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
      label.textContent = "Copied";
      setTimeout(() => {
        button.classList.remove("copied");
        label.textContent = "Copy";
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
      // On a phone the picture of the workflow is not shown.
      shots = [...document.querySelectorAll("a.shot")].filter((one) => one.offsetParent !== null);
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
