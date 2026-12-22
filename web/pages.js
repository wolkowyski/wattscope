/* ---------- pages ---------- */
// There is one address and three pages: what goes after the # says which one, or which section of
// one of them. All of them share the same readings, so changing page asks for nothing.
const SLUGS = { ahora: "now", now: "now", historial: "history", history: "history", "tu-pc": "pc", "your-pc": "pc", pantalla: "screen", screen: "screen", obs: "obs" };
const pages = new Map([...document.querySelectorAll("[data-page]")].map((node) => [node.dataset.page, node]));
const menu = $("menu");
let page = "", aim = null, aimUntil = 0; // `aim`: the section to go to, while what comes before it is still filling up
for (const type of ["wheel", "pointerdown", "keydown"]) addEventListener(type, () => { aim = null; }, { passive: true });
/** The mark that slides under the current page. */
function markPage() {
  const a = menu.querySelector("[aria-current]");
  if (!a) return;
  menu.style.setProperty("--mark-x", `${a.offsetLeft}px`);
  menu.style.setProperty("--mark-w", `${a.offsetWidth}px`);
}
function showPage(name) {
  page = name;
  for (const [each, node] of pages) node.hidden = each !== name;
  for (const a of menu.children) a.toggleAttribute("aria-current", a.dataset.to === name);
  menu.querySelector("[aria-current]")?.setAttribute("aria-current", "page");
  markPage();
  showGlance(name);
}
/** Opens the page of a section, if it is in another one, and goes there. */
function goTo(section) {
  const name = section.closest("[data-page]").dataset.page;
  section.closest(".off")?.classList.remove("off"); // somebody hid it, and now asks for it
  if (isFolded(section.id)) fold(section.id, true);
  if (name !== page) {
    showPage(name);
    aim = section;
    aimUntil = performance.now() + (meta ? 1500 : 5000);
  }
  section.scrollIntoView();
  if (meta) render();
}
function route() {
  const hash = location.hash.slice(1).split(":")[0], section = hash && !(hash in SLUGS) && $(hash); // after the colon, what to show on a stream
  if (section && section.closest("[data-page]")) {
    return goTo(section);
  }
  showPage(SLUGS[hash] ?? "now");
  scrollTo({ top: 0, behavior: "instant" });
  if (meta) render();
}
addEventListener("hashchange", route);
addEventListener("resize", markPage);
document.fonts.ready.then(markPage);
// The address does not change if that page is already open: then it goes back to the top.
menu.addEventListener("click", (e) => { if (e.target.hash === location.hash) scrollTo({ top: 0 }); });
$("to-top").addEventListener("click", () => scrollTo({ top: 0 }));

/* The menu beside a long page follows the section that is being read. */
const sideLinks = new Map([...document.querySelectorAll("#side a")].map((a) => [a.hash.slice(1), a])), inView = new Set();
const spy = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) inView[isIntersecting ? "add" : "delete"](target.id);
  const current = [...sideLinks.keys()].find((id) => inView.has(id));
  if (current) for (const [id, a] of sideLinks) a.toggleAttribute("aria-current", id === current);
}, { rootMargin: "-15% 0px -60% 0px" }); // a band in the upper part of the window
for (const id of sideLinks.keys()) spy.observe($(id));

/* What draws itself waits until it is seen: the rule under each title, the chart and the meter. */
const firstSight = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    firstSight.unobserve(target);
    target.classList.add("seen");
    if (target.id === "chart") unroll();
    else if (meta) render();
  }
}, { rootMargin: "0px 0px -12% 0px" });
for (const node of document.querySelectorAll("section, #chart, #meter")) firstSight.observe(node);
const seen = (id) => $(id).classList.contains("seen");
