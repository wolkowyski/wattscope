/* ---------- meter register ---------- */
const INT_DRUMS = 4,
  FRAC_DRUMS = 3;
const strips = [];
(function buildRegister() {
  const reg = $("register");
  for (let i = 0; i < INT_DRUMS + FRAC_DRUMS; i++) {
    if (i === INT_DRUMS) reg.append(el("span", { className: "comma" }, L(",", ".")));
    const strip = el("div", { className: "strip" }, ...Array.from({ length: 10 }, (_, n) => el("b", {}, String(n))));
    reg.append(el("div", { className: "drum" + (i >= INT_DRUMS ? " frac" : "") }, strip));
    strips.push(strip);
  }
})();
function setRegister(kwh) {
  if (!seen("meter")) kwh = 0; // the drums roll up when they come into sight
  const scaled = Math.floor(kwh * 10 ** FRAC_DRUMS) % 10 ** (INT_DRUMS + FRAC_DRUMS);
  const digits = String(scaled).padStart(INT_DRUMS + FRAC_DRUMS, "0");
  strips.forEach((s, i) => {
    s.style.transform = `translateY(${-10 * Number(digits[i])}%)`;
  });
  $("register").setAttribute("aria-label", `${nf3.format(kwh)} kWh ${L("en total", "in total")}`);
}

/* ---------- the hours ---------- */
// They come once, and each sample brings the one that is still being added up. `Ledger` knows what each figure is.
let hours = [],
  hoursState = "loading",
  hoursTimer = 0;
async function loadHistory() {
  clearTimeout(hoursTimer);
  try {
    const res = await fetch(`/history?${hours.at(-1)?.[0] ?? 0}`); // after losing the connection, only what is missing
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const hour of await res.json()) Ledger.put(hours, hour);
    hoursState = "ready";
  } catch {
    hoursState = "failed";
    hoursTimer = setTimeout(loadHistory, 60_000);
  }
  drawHistoryAgain();
  render();
}
/** Another history took the place of the one that was here. */
function forgetHours() {
  hours = [];
  hoursState = "loading";
  loadHistory();
}

const unix = (date) => date.getTime() / 1000;
const dayStart = (daysAgo) => {
  const d = new Date();
  return unix(new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysAgo));
};
const used = (from, to = Infinity) => Ledger.sum(Ledger.within(hours, from, to), rates);
const thisHour = () => unix(new Date(new Date().setMinutes(0, 0, 0)));
/** How much more or less was measured than in the period before at the same point, like "18 % más que ayer", where `than` is how to call it. Blank without a whole one to compare with. */
function against(kind, date, than) {
  const marks = Ledger.marks(kind, date),
    before = Ledger.marks(kind, Ledger.move(kind, date, -1));
  if (!hours.length || hours[0][0] > before[0]) return "";
  // Whole hours only: the current one of today is not over, and the one of yesterday was.
  const until = Math.min(thisHour(), marks.at(-1)),
    ended = until === marks.at(-1);
  const then = used(before[0], ended ? before.at(-1) : Math.min(before[0] + until - marks[0], before.at(-1))).measured;
  if (!then || until <= marks[0]) return "";
  const now = used(marks[0], until).measured,
    change = Math.max(Math.round((now / then - 1) * 100), now ? -99 : -100); // a little is not nothing
  if (!change) return L(`Lo mismo que ${than}`, `The same as ${than}`);
  return `${nf0.format(Math.abs(change))} % ${change > 0 ? L("más que", "more than") : L("menos que", "less than")} ${than}`;
}

/* ---------- prices ---------- */
/* They are saved with the other settings, so that a phone knows them too. */
const tariffInput = $("tariff"),
  currencyInput = $("currency"),
  sinceInput = $("tariff-since");
const currencyNames = new Intl.DisplayNames(LOCALE, { type: "currency" });
currencyInput.append(
  ...Intl.supportedValuesOf("currency")
    .map((code) => [code, currencyNames.of(code)])
    .filter(([code, name]) => name !== code)
    .map(([code, name]) => el("option", { value: code }, `${name[0].toUpperCase()}${name.slice(1)} (${code})`))
    .sort((a, b) => a.text.localeCompare(b.text, LOCALE)),
);
let money = null,
  wholeMoney = null,
  rateTimer = 0;
let rates = { price: 0, bands: "", old: [] },
  typing = null; // `typing`: the prices before the field was touched
const today = () => Ledger.dayOf(new Date());
/** An estimate goes without cents, unless they are all there is. */
const fmtCost = (cost, rough = false) => (rough && cost >= 10 ? wholeMoney : money).format(cost);
const fmtDay = (day) =>
  new Date(Ledger.startOf(day) * 1000).toLocaleDateString(LOCALE, {
    day: "numeric",
    month: "numeric",
    year: "numeric",
  });
function useCurrency() {
  [money, wholeMoney] = [2, 0].map(
    (digits) =>
      new Intl.NumberFormat(LOCALE, {
        style: "currency",
        currency: currencyInput.value,
        maximumFractionDigits: digits,
      }),
  );
}
function renderRates() {
  const old = rates.old.toSorted(([a], [b]) => (a < b ? -1 : 1)),
    list = $("old-prices");
  $("tariff-since-field").hidden = !old.length || remote;
  if (old.length && document.activeElement !== sinceInput) sinceInput.value = old.at(-1)[0];
  sinceInput.min = old.at(-2)?.[0] ?? "";
  sinceInput.max = today();
  list.hidden = !old.length;
  list.replaceChildren(
    ...old.toReversed().map(([day, price, bands]) => {
      const last = new Date(Ledger.startOf(day) * 1000);
      last.setDate(last.getDate() - 1);
      const say = L(`Hasta el ${fmtDay(Ledger.dayOf(last))}`, `Until ${fmtDay(Ledger.dayOf(last))}`),
        drop = el(
          "button",
          {
            type: "button",
            className: "only-pc",
            title: L(
              "Esos días pasan a costar lo que dice el precio siguiente",
              "Those days will cost what the next price says",
            ),
          },
          L("Quitar", "Remove"),
        );
      drop.addEventListener("click", () =>
        changeRates({ ...rates, old: rates.old.filter(([other]) => other !== day) }),
      );
      return el(
        "li",
        {},
        el("span", {}, say),
        el("span", {}, `${money.format(price)}${bands ? L(", con franjas", ", with bands") : ""}`),
        drop,
      );
    }),
  );
  renderBands();
}
function takeRates() {
  if (rateTimer || typing) return; // still being typed
  const { tariff, old_tariffs: old, currency } = meta.config,
    former = localStorage.getItem("wattscope.tariff"); // up to version 0.4 only this browser knew it
  if (!remote && former > 0 && !tariff) {
    saveConfig({ tariff: former })
      .then(() => localStorage.removeItem("wattscope.tariff"))
      .catch(() => {});
  }
  rates = {
    price: Number(tariff || former) || 0,
    bands: meta.config.bands ?? "",
    old: (old || "")
      .split(";")
      .filter(Boolean)
      .map((each) => each.split("|"))
      .map(([day, price, ...bands]) => [day, Number(price), ...bands]),
  };
  tariffInput.value = rates.price || "";
  currencyInput.value = currency || L("ARS", "USD");
  useCurrency();
  renderRates();
  drawHistoryAgain();
}
/** Shows them right away and saves them a moment later. */
function changeRates(next) {
  rates = next;
  useCurrency();
  renderRates();
  drawHistoryAgain();
  const status = $("price-status");
  status.dataset.state = "wait";
  setText(status, L("Guardando", "Saving"));
  clearTimeout(rateTimer);
  rateTimer = setTimeout(async () => {
    const values = {
      tariff: rates.price || "",
      bands: rates.bands,
      old_tariffs: rates.old.map((each) => each.join("|")).join(";"),
      currency: currencyInput.value,
    };
    const error = await saveConfig(values).then(() => "", reasonOf);
    rateTimer = 0;
    status.dataset.state = error ? "error" : "ok";
    setText(status, error || L("Guardado", "Saved"));
  }, 600);
}
/** What was used until yesterday keeps its price; without anything from before, there is nothing to keep. */
const repriced = (from, next) =>
  hours[0]?.[0] < dayStart(0) ? Ledger.reprice(from, next, today()) : { ...next, old: from.old };
tariffInput.addEventListener("input", () => {
  typing ??= rates;
  changeRates(repriced(typing, { price: parseFloat(tariffInput.value) || 0, bands: typing.bands }));
});
tariffInput.addEventListener("change", () => {
  typing = null;
});
sinceInput.addEventListener("change", () => {
  const day = sinceInput.value,
    old = rates.old.toSorted(([a], [b]) => (a < b ? -1 : 1)),
    last = old.pop();
  if (!sinceInput.validity.valid || !day || day === old.at(-1)?.[0]) {
    sinceInput.value = last[0];
    return;
  }
  changeRates({ ...rates, old: [...old, [day, last[1]]] });
});
currencyInput.addEventListener("input", () => changeRates(rates));

/* The hours of the day that cost something else. */
let bandsDrawn = null;
function renderBands() {
  const list = $("bands");
  $("bands-box").hidden = !rates.price;
  if (rates.bands === bandsDrawn || list.contains(document.activeElement)) return;
  bandsDrawn = rates.bands;
  list.replaceChildren(...Ledger.bandsOf(rates.bands).map(bandRow));
}
function bandRow({ from, to, weekdays, price }) {
  const hourSelect = (first, last, chosen) =>
    el(
      "select",
      {},
      ...Array.from({ length: last - first + 1 }, (_, i) =>
        el("option", { value: first + i, selected: first + i === chosen }, `${first + i} h`),
      ),
    );
  const field = (text, input) => el("label", { className: "field" }, el("span", {}, text), input),
    drop = el("button", { type: "button" }, L("Quitar", "Remove"));
  const row = el(
    "li",
    { className: "fields" },
    field(L("Desde", "From"), hourSelect(0, 23, from)),
    field(L("Hasta", "Until"), hourSelect(1, 24, to)),
    field(
      L("Precio del kWh", "Price of the kWh"),
      el("input", { type: "number", min: 0, step: 0.01, inputMode: "decimal", value: price || "" }),
    ),
    el(
      "label",
      { className: "check" },
      el("input", { type: "checkbox", checked: weekdays }),
      L("Solo de lunes a viernes", "Only from Monday to Friday"),
    ),
    drop,
  );
  row.addEventListener("change", saveBands);
  drop.addEventListener("click", () => {
    row.remove();
    saveBands();
  });
  return row;
}
function saveBands() {
  const all = [...$("bands").children].map((row) => {
    const [from, to] = [...row.querySelectorAll("select")].map((one) => one.value),
      [price, week] = row.querySelectorAll("input");
    return { from, to, price: parseFloat(price.value), weekdays: week.checked };
  });
  // One that is still being filled in waits.
  const bands = all
    .filter(({ from, to, price }) => from !== to && price >= 0)
    .map(({ from, to, price, weekdays }) => `${from}-${to}${weekdays ? "w" : ""}:${price}`)
    .join(",");
  if (bands === rates.bands) return;
  bandsDrawn = bands;
  changeRates(repriced(rates, { price: rates.price, bands }));
}
$("band-add").addEventListener("click", () => {
  const row = bandRow({ from: 18, to: 23, weekdays: true, price: "" });
  $("bands").append(row);
  row.querySelector("input").focus();
});
/* The bills that charge more the more a house uses: what the PC adds goes at the price of the last step. */
$("steps-form").addEventListener("input", () => {
  const all = $("steps-house").valueAsNumber,
    steps = [...$("steps-form").querySelectorAll("li")]
      .map((row) => [...row.querySelectorAll("input")].map((one) => one.valueAsNumber))
      .filter(([from, price]) => price > 0 && (from >= 0 || Number.isNaN(from)))
      .map(([from, price]) => [from || 0, price])
      .sort(([a], [b]) => a - b);
  const mine = steps.findLast(([from]) => all > from),
    use = $("steps-use");
  use.hidden = !mine;
  use.value = mine?.[1] ?? "";
  setText(
    $("steps-say"),
    mine
      ? L(
          `Tu casa llega al escalón de ${money.format(mine[1])}: lo que gasta la PC se cobra a ese precio, porque es lo que se suma a lo demás.`,
          `Your house gets to the step of ${money.format(mine[1])}: what the PC uses is charged at that price, because it goes on top of the rest.`,
        )
      : "",
  );
});
$("steps-use").addEventListener("click", (e) => {
  tariffInput.value = e.target.value;
  tariffInput.dispatchEvent(new Event("input"));
  tariffInput.dispatchEvent(new Event("change"));
});

/* ---------- amounts ---------- */
/** "2,8 a 3,4 kWh" */
const fmtWhRange = (ends) =>
  ends[1] < 1000
    ? fmtRange(ends, "Wh")
    : `${[...new Set(ends.map((wh) => nf2.format(wh / 1000)))].join(L(" a ", " to "))} kWh`;
const fmtCosts = (ends) => [...new Set(ends.map((cost) => fmtCost(cost, true)))].join(L(" a ", " to "));
/** What some hours used at the outlet, or what the sensors saw if nothing else is known: `[energy, cost]`, without the cost if there is no price. */
function amountOf({ measured, least, most, total, cost, estimated, exact }) {
  const both = (energy, price) => [energy, rates.price ? price : ""];
  if (!estimated || exact) return both(fmtWh(measured), fmtCost(cost.measured));
  if (most == null)
    return both(
      L(`≈ ${fmtWh(total)} o más`, `≈ ${fmtWh(total)} or more`),
      L(`≈ ${fmtCost(cost.total, true)} o más`, `≈ ${fmtCost(cost.total, true)} or more`),
    );
  return both(`≈ ${fmtWhRange([least, most])}`, `≈ ${fmtCosts([cost.least, cost.most])}`);
}
/** The share of what the user wants to spend in a month, with the outlet in the middle of its estimate. */
const budgetShare = ({ cost }) => (rates.price && meta.config.budget ? cost.total / meta.config.budget : null);
const upper = (text) => text[0].toUpperCase() + text.slice(1);
/** The same amount in big letters, with the cost first, and what it is below. */
function showAmount(id, all) {
  const [energy, cost] = amountOf(all),
    where = all.estimated
      ? L("en el enchufe", "at the outlet")
      : L("medidos por los sensores", "measured by the sensors");
  setText($(`${id}-main`), upper(cost || energy));
  setText($(`${id}-second`), cost ? `${energy} ${where}` : upper(where));
}
/** A text with a link inside, that is only written again when it changes. */
function setLinked(node, before, link, after = "") {
  const text = `${before}${link?.[0] ?? ""}${after}`;
  if (node.textContent !== text)
    node.replaceChildren(before, ...(link ? [el("a", { href: link[1] }, link[0])] : []), after);
}
/** Asks for the price where the cost would go. */
function askPrice(node) {
  if (remote)
    setLinked(
      node,
      L(
        "Cargá en la PC lo que te cuesta un kWh para ver también el costo.",
        "Fill in on the PC what one kWh costs you to see the cost too.",
      ),
    );
  else
    setLinked(
      node,
      "",
      [L("Cargá lo que te cuesta un kWh", "Fill in what one kWh costs you"), "#price"],
      L(" para ver también el costo.", " to see the cost too."),
    );
}

/** Rows of `[name, look, ...cells]`: `look` is its colour and its icon or the class of its swatch, and the name and the cells are a text or `[text, small text]`. */
function fillTable(body, rows) {
  if (rows.length && body.firstChild && body.firstChild.children.length !== rows[0].length - 1) body.replaceChildren(); // the cost came or went
  while (body.children.length > rows.length) body.lastChild.remove();
  rows.forEach(([name, look, ...cells], i) => {
    const row =
      body.children[i] ??
      body.appendChild(
        el(
          "tr",
          {},
          el("th", { scope: "row" }, el("span"), el("small")),
          ...cells.map(() => el("td", {}, el("span"), el("small"))),
        ),
      );
    const sign = look && (look.sign ?? look.swatch);
    if (look && row.dataset.sign !== sign) {
      row.dataset.sign = sign;
      row.firstChild.querySelector(".icon, .sw")?.remove();
      row.firstChild.prepend(look.sign ? icon(look.sign) : el("i", { className: look.swatch }));
    }
    if (look) row.firstChild.style.setProperty("--c", `var(${look.color})`);
    [name, ...cells].forEach((cell, k) => {
      const [text, small = ""] = [cell].flat(),
        node = row.children[k];
      setText(node.querySelector("span"), text);
      setText(node.lastChild, small);
    });
  });
}

/* ---------- today ---------- */
function renderToday(s) {
  if (!s) return;
  setRegister((s.used[0] || half(s.used.slice(2, 4))) / 1000);
  renderBrief(s);
  if (hoursState === "loading") return; // a part of the day would look like all of it
  const now = new Date(),
    month = Ledger.marks("month", now);
  showAmount("today", used(dayStart(0)));
  showAmount("month", used(month[0]));
  if (!rates.price) askPrice($("today-note"));
  else
    setText(
      $("today-note"),
      [
        against("day", now, L("ayer a esta hora", "yesterday at this time")),
        rates.bands &&
          L(
            `Ahora el kWh está a ${money.format(Ledger.pricing(rates)(unix(now)))}`,
            `Right now the kWh is at ${money.format(Ledger.pricing(rates)(unix(now)))}`,
          ),
      ]
        .filter(Boolean)
        .join(". "),
    );
  const end = Ledger.project(hours, rates, month[0], month.at(-1), unix(now)),
    [energy, cost] = end ? amountOf(end) : [];
  const share = budgetShare(used(month[0]));
  $("budget").hidden = share == null;
  if (share != null) {
    $("budget").dataset.level = share >= 1 ? "over" : share >= 0.8 ? "near" : "";
    $("budget").firstChild.style.width = `${Math.min(share, 1) * 100}%`;
    setText(
      $("budget-say"),
      L(
        `${nf0.format(share * 100)} % de tu presupuesto de ${fmtCost(meta.config.budget, true)}`,
        `${nf0.format(share * 100)} % of your budget of ${fmtCost(meta.config.budget, true)}`,
      ),
    );
  }
  setText(
    $("month-note"),
    end ? L(`A este paso cierra en ${cost || energy}`, `At this pace it will end at ${cost || energy}`) : "",
  );

  // A whole day like this instant, at the price of today.
  const [least, most] = s.plug != null ? [s.plug, s.plug] : (s.outlet ?? [0, 0]),
    known = s.plug != null || s.outlet ? s.measured * 24 : 0;
  const pace = amountOf(
    Ledger.sum([[Date.now() / 1000, s.measured * 24, known, least * 24, most * 24, 0, 0, 0, 0]], {
      price: Ledger.dayPrice(rates, unix(now)),
      old: [],
    }),
  )
    .filter(Boolean)
    .join(", ");
  const perRev = watts > 0 ? 3600 / ((watts / 1000) * REV_PER_KWH) : Infinity;
  setText(
    $("disc"),
    !isFinite(perRev)
      ? L(
          "Ahora no hay ningún dato en watts para sumar, así que el disco se queda quieto.",
          "Right now there is no figure in watts to add up, so the disc stands still.",
        )
      : L(
          `A este ritmo, 24 horas son ${pace}. El disco da una vuelta cada `,
          `At this pace, 24 hours are ${pace}. The disc takes `,
        ) +
          (perRev < 120
            ? L(`${nf0.format(perRev)} segundos`, `${nf0.format(perRev)} seconds`)
            : L(`${nf1.format(perRev / 60)} minutos`, `${nf1.format(perRev / 60)} minutes`)) +
          L(
            `, como en un medidor de luz de ${REV_PER_KWH} vueltas por kWh.`,
            ` per turn, like in a household meter of ${REV_PER_KWH} turns per kWh.`,
          ),
  );
}
