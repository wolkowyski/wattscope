"use strict";
// Runs before the first paint so the page never flashes other colours or another size.
function applyTheme() {
  const saved = localStorage.getItem("wattscope.theme");
  const dark = saved === "dark" || (saved !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  const { dataset } = document.documentElement,
    chosen = (name) => localStorage.getItem(`wattscope.${name}`);
  dataset.theme = dark ? "dark" : "light";
  // Who asks Windows for more contrast gets it here too, unless they chose something else.
  dataset.palette = chosen("palette") ?? (matchMedia("(prefers-contrast: more)").matches ? "contrast" : "ink");
  dataset.colours = chosen("colours") ?? "";
  dataset.size = chosen("size") ?? "";
}
applyTheme();
// The collector knows which language was chosen; this is the one of the last visit.
const lang = localStorage.getItem("wattscope.lang") ?? (navigator.language.startsWith("es") ? "es" : "en");
document.documentElement.lang = lang;
// A phone comes in through another address, and there the page can only look. The public demo has no
// PC behind it, and shows everything.
const remote = !globalThis.wattscopeDemo && !["127.0.0.1", "localhost"].includes(location.hostname);
document.documentElement.classList.toggle("remote", remote);
// In the hand, the page has another order: first a few big figures, and the drawings only if they are opened.
const pocket = remote && matchMedia("(max-width: 860px)").matches;
document.documentElement.classList.toggle("pocket", pocket);
if (remote) {
  // The app of the home screen does not share what the browser keeps, so it opens with the key of this phone.
  const brought = location.hash.match(/^#(\d+\.\w{32})$/)?.[1];
  if (brought) {
    localStorage.setItem("wattscope.key", brought);
    history.replaceState(null, "", "/");
  }
  const own = localStorage.getItem("wattscope.key");
  if (!own) location.replace(`/pair${location.hash}`);
  // This tells the phone how to open it. It is written here, because the key does not travel.
  const app = {
    name: "wattscope",
    short_name: "wattscope",
    display: "standalone",
    start_url: `${location.origin}/#${own}`,
    icons: [{ src: `${location.origin}/icon.png`, sizes: "180x180", type: "image/png" }],
  };
  document.head.append(
    Object.assign(document.createElement("link"), {
      rel: "manifest",
      href: `data:application/manifest+json,${encodeURIComponent(JSON.stringify(app))}`,
    }),
  );
  // Nobody can look at the console of a phone, so what fails is written on the page.
  addEventListener("error", (e) => {
    if (!e.message || document.querySelector(".failed")) return;
    document.body.prepend(
      Object.assign(document.createElement("p"), {
        className: "alert failed",
        textContent: `${lang === "es" ? "Algo de la página falló" : "Something in the page failed"}: ${e.message} (${e.lineno})`,
      }),
    );
  });
}
