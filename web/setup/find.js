/* ---------- looking for a setting ---------- */
// Everything in Your PC by its name and its texts, as they are on the page: whatever is added there
// can be found without writing it down here.
const findInput = $("find"),
  foundList = $("found"),
  FOUND = 7;
let findable = [],
  foundNow = [],
  foundAt = -1;
/** Without accents or capitals, as people type it. */
const plainly = (text) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
/** Built each time that somebody comes to look: some texts change with what the PC has. */
function indexAll() {
  findable = [
    {
      title: L("Idioma", "Language"),
      group: L("Arriba, al lado del tema", "At the top, beside the theme"),
      text: "español ingles english spanish",
      node: $("lang"),
    },
  ];
  for (const [name, pane] of panes) {
    if (remote && pane.classList.contains("only-pc")) continue;
    const group = sideLinks.get(name).querySelector("b").textContent,
      add = (node, title) => {
        if (!title || node.closest("[hidden]:not([data-pane])") || (remote && node.closest(".only-pc"))) return;
        findable.push({
          title: title.textContent.trim(),
          group,
          text: `${node.textContent} ${node.dataset.find ?? ""}`,
          node,
        });
      };
    for (const node of pane.querySelectorAll(".set")) add(node, node.querySelector("h3"));
    for (const node of pane.querySelectorAll(".help details")) add(node, node.querySelector("summary"));
    for (const node of pane.querySelectorAll("section:not(.set)"))
      if (!node.querySelector(".set, .help")) add(node, node.querySelector("h2"));
  }
  for (const one of findable) [one.name, one.words] = [plainly(one.title), plainly(one.text)];
}
function searchSettings() {
  const words = plainly(findInput.value).split(/\s+/).filter(Boolean),
    cost = ({ name, words: all }) =>
      words.reduce(
        (sum, word) =>
          sum +
          (name.startsWith(word)
            ? 0
            : name.includes(` ${word}`)
              ? 1
              : name.includes(word)
                ? 2
                : all.includes(word)
                  ? 4
                  : Infinity),
        0,
      );
  foundNow = words.length
    ? findable
        .map((one) => [cost(one), one])
        .filter(([sum]) => sum < Infinity)
        .sort(([a], [b]) => a - b)
        .slice(0, FOUND)
        .map(([, one]) => one)
    : [];
  foundAt = foundNow.length ? 0 : -1;
  foundList.hidden = !words.length;
  $("side").hidden = !!words.length;
  findInput.setAttribute("aria-expanded", String(!!words.length));
  foundList.replaceChildren(
    ...foundNow.map((one, i) => {
      const li = el("li", { id: `found-${i}` }, el("b", {}, one.title), el("small", {}, one.group));
      li.setAttribute("role", "option");
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        openFound(one);
      }); // before the field loses the focus
      return li;
    }),
    ...(foundNow.length || !words.length
      ? []
      : [
          Object.assign(
            el(
              "li",
              { className: "say" },
              L("Nada con esas palabras. Probá con una sola.", "Nothing with those words. Try with a single one."),
            ),
            { role: "presentation" },
          ),
        ]),
  );
  setText(
    $("found-count"),
    !words.length
      ? ""
      : foundNow.length
        ? L(`${foundNow.length} resultados`, `${foundNow.length} results`)
        : L("Sin resultados", "No results"),
  );
  markFound();
}
function markFound() {
  foundNow.forEach((_, i) => $(`found-${i}`).setAttribute("aria-selected", String(i === foundAt)));
  if (foundAt >= 0) findInput.setAttribute("aria-activedescendant", `found-${foundAt}`);
  else findInput.removeAttribute("aria-activedescendant");
}
function closeFound() {
  findInput.value = "";
  searchSettings();
}
/** Goes there and points at it for a moment. */
function openFound({ node }) {
  closeFound();
  findInput.blur();
  if (node.matches("details")) node.open = true;
  if (node === $("lang")) {
    scrollTo({ top: 0 });
    node.focus();
  } else goTo(node);
  node.classList.remove("pointed");
  void node.offsetWidth; // so that it starts again if it was the same one
  node.classList.add("pointed");
  node.addEventListener("animationend", () => node.classList.remove("pointed"), { once: true });
}
findInput.addEventListener("focus", indexAll);
findInput.addEventListener("input", searchSettings);
findInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    return findInput.value ? closeFound() : findInput.blur();
  }
  if (e.key === "Enter") {
    e.preventDefault();
    return foundNow[foundAt] && openFound(foundNow[foundAt]);
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step || !foundNow.length) return;
  e.preventDefault();
  foundAt = (foundAt + step + foundNow.length) % foundNow.length;
  markFound();
});
addEventListener("keydown", (e) => {
  if (
    e.key !== "/" ||
    page !== "pc" ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    document.querySelector("dialog[open]") ||
    e.target.closest?.("input, select, textarea")
  )
    return;
  e.preventDefault();
  findInput.focus();
});
