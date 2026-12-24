/* ---------- the other PCs of the house ---------- */
// Each one runs its own wattscope. The collector of this one asks them, with the key that their
// owners gave, and the answers come with the readings.
let peers = [],
  peersDrawn = "";
function takePeers(fresh) {
  // What another PC answers is only read here, and never put on the page as anything but text.
  peers = fresh.map(({ name, address, now }) => {
    let read = null;
    try {
      read = JSON.parse(now);
    } catch {
      /* something else answers there */
    }
    return { name, address, now: read && Number.isFinite(read.watts) ? read : null };
  });
  renderPeers(samples.at(-1));
}
/** Its share in money, if all of them use the same one. */
function renderPeers(s) {
  if (!meta || !s) return;
  $("peers").hidden = !peers.length;
  if (!peers.length) return;
  const middleOf = (range) => (Array.isArray(range) ? half(range) : null);
  const mine = used(dayStart(0)),
    here = {
      name: L("Esta PC", "This PC"),
      watts: watts,
      heat: s.heat,
      wh: hoursState === "ready" ? mine.total : null,
      cost: rates.price ? mine.cost.total : null,
      currency: currencyInput.value,
    };
  const rows = [
    here,
    ...peers.map(({ name, address, now }) => ({
      name,
      address,
      gone: !now,
      watts: now ? now.watts || middleOf(now.outlet) || 0 : null,
      heat: [now?.cpu?.celsius, now?.gpu?.celsius],
      wh: middleOf(now?.today?.wh),
      cost: middleOf(now?.today?.cost),
      currency: now?.currency,
    })),
  ];
  const top = Math.max(100, ...rows.map((row) => row.watts ?? 0)),
    same = rows.every((row) => row.gone || row.currency === here.currency),
    sum = (key) => rows.reduce((all, row) => all + (row[key] ?? 0), 0);
  const body = $("peers-rows");
  while (body.children.length > rows.length) body.lastChild.remove();
  while (body.children.length < rows.length)
    body.append(
      el(
        "li",
        {},
        el("b"),
        el("i", { className: "bar-line" }, el("i")),
        el("span", { className: "p-watts" }),
        el("span"),
        el("span"),
        el("a", { target: "_blank", rel: "noopener noreferrer" }, L("Abrir", "Open")),
      ),
    );
  rows.forEach((row, i) => {
    const [name, bar, now, heat, spent, open] = body.children[i].children,
      link = !remote && row.address ? `http://${row.address}/` : "";
    body.children[i].classList.toggle("gone", !!row.gone);
    setText(name, row.name);
    bar.firstChild.style.width = `${((row.watts ?? 0) / top) * 100}%`;
    setText(now, row.gone ? L("No responde", "No answer") : wholeW(row.watts));
    setText(
      heat,
      row.heat.some((c) => c != null)
        ? row.heat
            .map((c, k) => c != null && `${["CPU", "GPU"][k]} ${celsius(c)}`)
            .filter(Boolean)
            .join(", ")
        : "",
    );
    setText(
      spent,
      row.wh == null
        ? ""
        : `${L("Hoy", "Today")} ${row.cost != null && row.currency === here.currency ? fmtCost(row.cost, true) : fmtWh(row.wh)}`,
    );
    if (remote)
      open.hidden = true; // a phone would need the key of that one
    else open.style.visibility = link ? "" : "hidden";
    if (link && open.href !== link) open.href = link;
  });
  setText(
    $("peers-all"),
    L(
      `Entre todas, ${wholeW(sum("watts"))} ahora y ${same && rates.price ? fmtCost(sum("cost"), true) : fmtWh(sum("wh"))} hoy.`,
      `Among all of them, ${wholeW(sum("watts"))} now and ${same && rates.price ? fmtCost(sum("cost"), true) : fmtWh(sum("wh"))} today.`,
    ),
  );
}

/* Which ones there are: only on the PC. */
const readPeers = () =>
  (meta.config.peers || "")
    .split(";")
    .filter(Boolean)
    .map((one) => one.split("|"));
const savePeers = (list) => saveSet($("peers-set"), { peers: list.map((one) => one.join("|")).join(";") });
function renderPeerList() {
  const now = meta.config.peers ?? "";
  if (now === peersDrawn) return;
  peersDrawn = now;
  $("peers-list").replaceChildren(
    ...readPeers().map(([name, address], i) => {
      const drop = el(
        "button",
        { type: "button", ariaLabel: `${L("Quitar", "Remove")}, ${name}` },
        L("Quitar", "Remove"),
      );
      drop.addEventListener("click", () => savePeers(readPeers().filter((_, k) => k !== i)));
      return el("li", {}, el("b", {}, name), el("span", {}, address), drop);
    }),
  );
}
$("peer-add").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("peer-name")
      .value.trim()
      .replace(/[|;=\n]/g, " "),
    link = $("peer-link")
      .value.trim()
      .match(/^(?:https?:\/\/)?([\d.]+:\d+)\/?(?:pair)?#([a-z0-9]{8,64})$/i);
  if (!name) {
    sayOption($("peers-set"), "error", L("Poné un nombre para reconocerla.", "Give it a name to tell it apart."));
    return $("peer-name").focus();
  }
  if (!link) {
    sayOption(
      $("peers-set"),
      "error",
      L(
        "Ese no es el enlace de otro wattscope. Copialo en la otra PC con el botón «Copiar enlace».",
        "That is not the link of another wattscope. Copy it on the other PC with the button “Copy link”.",
      ),
    );
    return $("peer-link").focus();
  }
  sayOption($("peers-set"), "wait", L("Entrando en esa PC", "Coming in to that PC"));
  const res = await fetch("/peer", { method: "POST", body: [name, link[1], link[2]].join("|") }).catch(() => null),
    wrong = res?.ok ? "" : res ? await res.text() : NO_ANSWER;
  sayOption($("peers-set"), wrong ? "error" : "ok", wrong || L("Agregada", "Added"));
  if (!wrong) $("peer-add").reset();
});
