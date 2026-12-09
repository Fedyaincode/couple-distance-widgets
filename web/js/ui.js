// Небольшие UI-помощники: экранирование, тосты, нижние «шторки».

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function $(sel, root = document) {
  return root.querySelector(sel);
}

export function $$(sel, root = document) {
  return [...root.querySelectorAll(sel)];
}

export function toast(message, type = "info", ms = 2800) {
  const root = document.getElementById("toast-root");
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = message;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 300);
  }, ms);
}

let activeSheet = null;

/**
 * Открывает нижнюю шторку.
 * @param {string} title
 * @param {string} bodyHtml
 * @param {(panel: HTMLElement, close: () => void) => void} [onMount]
 */
export function openSheet(title, bodyHtml, onMount) {
  closeSheet(true);
  const root = document.getElementById("sheet-root");
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-grip"></div>
      <header class="sheet-head">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="Закрыть">✕</button>
      </header>
      <div class="sheet-body">${bodyHtml}</div>
    </section>`;
  root.appendChild(wrap);
  document.body.classList.add("no-scroll");
  requestAnimationFrame(() => wrap.classList.add("open"));

  const close = () => closeSheet();
  wrap.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) close();
  });
  const onKey = (e) => e.key === "Escape" && close();
  document.addEventListener("keydown", onKey);
  activeSheet = { wrap, onKey };
  onMount?.(wrap.querySelector(".sheet"), close);
  return close;
}

export function closeSheet(immediate = false) {
  if (!activeSheet) return;
  const { wrap, onKey } = activeSheet;
  activeSheet = null;
  document.removeEventListener("keydown", onKey);
  document.body.classList.remove("no-scroll");
  if (immediate) {
    wrap.remove();
    return;
  }
  wrap.classList.remove("open");
  setTimeout(() => wrap.remove(), 280);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    ta.remove();
    return ok;
  }
}
