/* ---------- in the window of wattscope ---------- */
// Without a browser around, the bar of the title is the one of Windows: it goes in the colour of the page.
const ownWindow = globalThis.chrome?.webview;
if (ownWindow) {
  const tellPaper = () =>
    ownWindow.postMessage(getComputedStyle(document.documentElement).getPropertyValue("--paper").trim());
  new MutationObserver(tellPaper).observe(document.documentElement, {
    attributeFilter: ["data-theme", "data-palette", "style"],
  });
  tellPaper();
}
