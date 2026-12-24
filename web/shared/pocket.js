/* ---------- in the hand ---------- */
// On a phone, the first thing are the big figures, and the two big drawings are closed: they need
// usage and temperatures that are not worth the data until somebody opens them.
const FOLDS = ["flow", "inside"],
  unfolded = new Set(pocket ? JSON.parse(localStorage.getItem("wattscope.open") ?? "[]") : FOLDS);
const isFolded = (id) => FOLDS.includes(id) && !unfolded.has(id);
/** Another device asks for everything only if a part that shows it is open. */
const wantsDetail = () => !pocket || unfolded.size > 0;
function fold(id, open) {
  const had = wantsDetail(),
    section = $(id);
  unfolded[open ? "add" : "delete"](id);
  localStorage.setItem("wattscope.open", JSON.stringify([...unfolded]));
  section.classList.toggle("folded", !open);
  section.querySelector(".fold").setAttribute("aria-expanded", open);
  if (open && id === "inside" && !pc3d) wakeScene();
  if (events && had !== wantsDetail()) connect();
  else if (meta) render();
}
if (!pocket) $("board").remove(); // the diagram is the first thing there
/** The page as a phone shows it. */
function unpack() {
  $("board").hidden = false;
  putGlance($("board"), glance());
  for (const id of FOLDS) {
    const title = $(id).querySelector("h2"),
      button = el("button", { type: "button", className: "fold" }, ...title.childNodes);
    title.append(button);
    button.addEventListener("click", () => fold(id, isFolded(id)));
    fold(id, unfolded.has(id));
  }
}
