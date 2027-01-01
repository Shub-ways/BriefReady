// Layout and contrast rules, run inside the page. Each returns a list of offenders.
export const AUDITS = {
  "no sideways scrolling": `
    const extra = document.documentElement.scrollWidth - innerWidth;
    return extra > 0 ? [extra + "px"] : [];`,
  "nothing cut off at the sides": `
    return [...document.querySelectorAll("main *")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && (r.right > innerWidth + 1 || r.left < -1) &&
        !e.closest(".visually-hidden") && getComputedStyle(e).visibility !== "hidden";
    }).slice(0, 4).map((e) => e.tagName + "." + e.className);`,
  "text contrast is at least 4.5:1": `
    const parse = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return m.length < 4 ? [...m, 1] : m; };
    const light = (c) => {
      const [r, g, b] = c.slice(0, 3).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const behind = (e) => {
      for (; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c[3] === 1) return c;
      }
      return [255, 255, 255];
    };
    return [...document.querySelectorAll("body *")].flatMap((e) => {
      if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return [];
      if (e.closest(".visually-hidden, :disabled") || !e.checkVisibility()) return [];
      const a = light(parse(getComputedStyle(e).color)), b = light(behind(e));
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      return ratio < 4.5 ? [ratio.toFixed(2) + " " + e.textContent.slice(0, 30)] : [];
    });`,
  "controls are at least 24 by 24 pixels": `
    return [...document.querySelectorAll("button, select, textarea, input, a")].filter((e) => e.checkVisibility())
      .map((e) => (e.type === "checkbox" || e.type === "radio" ? e.closest("label") ?? e : e))
      .filter((e) => { const r = e.getBoundingClientRect(); return !e.closest(".summary-card") && (r.height < 24 || r.width < 24); })
      .map((e) => (e.getAttribute("aria-label") ?? e.textContent).slice(0, 40));`,
};
