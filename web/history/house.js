/* ---------- the PC in the bill of the house ---------- */
// With the days and the kWh of the last bill, which share of it was the PC. And with its total, what
// a kWh cost with the taxes and the fixed charge inside, which is the price that wattscope asks for.
const houseFields = ["from", "to", "kwh", "total"].map((name) => $(`house-${name}`));
let houseDrawn = "";
const billOf = () => {
  const [from, to, kwh, total] = (meta.config.bill || "").split("|");
  return from && Number(kwh) > 0 ? { from, to, kwh: Number(kwh), total: Number(total) || 0 } : null;
};
function takeHouse() {
  if (!$("house-form").contains(document.activeElement)) {
    const bill = billOf();
    ["from", "to", "kwh", "total"].forEach((name, i) => {
      houseFields[i].value = bill?.[name] || "";
    });
  }
  houseDrawn = "";
}
for (const field of houseFields.slice(0, 2)) field.max = today();
$("house-form").addEventListener("submit", (e) => e.preventDefault());
$("house-form").addEventListener("change", async () => {
  const [from, to, kwh, total] = houseFields.map((field) => field.value),
    say = $("house-status"),
    blank = ![from, to, kwh, total].some(Boolean);
  if (!blank && !(from && to && kwh)) return; // it is still being filled in
  const error = await saveConfig({ bill: blank ? "" : [from, to, kwh, total].join("|") }).then(() => "", reasonOf);
  say.dataset.state = error ? "error" : "ok";
  setText(say, error || L("Guardado", "Saved"));
  houseDrawn = "";
  renderHouse();
});

function renderHouse() {
  const bill = billOf(),
    now = JSON.stringify([bill, rates, thisHour(), hours.length, hoursState]);
  if (now === houseDrawn || hoursState === "loading") return;
  houseDrawn = now;
  const none = $("house-none"),
    box = $("house-box");
  box.hidden = true;
  if (!bill)
    return setText(
      none,
      remote
        ? L(
            "Cargá en la PC los días y los kWh de tu última boleta para ver qué parte es de ella.",
            "Fill in on the PC the days and the kWh of your last bill to see which share is its own.",
          )
        : L(
            "Con la boleta a mano, copiá esos datos y acá aparece qué parte es de la PC.",
            "With the bill at hand, copy those figures and the share of the PC shows up here.",
          ),
    );
  const found = Ledger.billed(hours, rates, bill.from, bill.to, Date.now() / 1000),
    day = (text) =>
      dateText(Ledger.startOf(text), { day: "numeric", month: "long", ...otherYear(Ledger.startOf(text)) });
  if (!found)
    return setText(
      none,
      hours.length
        ? L(
            `El historial empieza el ${firstDay()}, así que no sabe nada de los días de esa boleta. Con la próxima ya se puede.`,
            `The history begins on ${firstDay()}, so it knows nothing about the days of that bill. With the next one it will.`,
          )
        : L("Todavía no hay historial para comparar.", "There is no history yet to compare with."),
    );
  const kwh = (wh) => `${(wh < 100_000 ? nf1 : nf0).format(wh / 1000)} kWh`,
    { known, share, days, whole } = found,
    house = bill.kwh * 1000,
    part = whole.total / house,
    about = whole.exact && share === 1 ? "" : "≈ ",
    seen = Math.max(Math.round(share * days), 1),
    partly = seen < days;
  if (part > 1)
    return setText(
      none,
      L(
        `No cierra: solo la PC usó ${about}${kwh(whole.total)} en esos días, más que los ${nf0.format(bill.kwh)} kWh de la boleta. Revisá las fechas y los kWh.`,
        `It does not add up: the PC alone used ${about}${kwh(whole.total)} during those days, more than the ${nf0.format(bill.kwh)} kWh of the bill. Check the dates and the kWh.`,
      ),
    );
  setText(none, "");
  box.hidden = false;
  const percent = (value) => `${(value < 0.1 ? nf1 : nf0).format(value * 100)} %`,
    cost = bill.total ? fmtCost(part * bill.total, true) : amountOf(whole)[1].replace("≈ ", "");
  setText($("house-main"), `${about}${percent(part)}`);
  setText(
    $("house-second"),
    L(
      `de la boleta fue de la PC: ${about}${kwh(whole.total)} de ${nf0.format(bill.kwh)}${cost ? `, ${about}${cost}${bill.total ? ` de ${fmtCost(bill.total, true)}` : ""}` : ""}.`,
      `of the bill was the PC: ${about}${kwh(whole.total)} of ${nf0.format(bill.kwh)}${cost ? `, ${about}${cost}${bill.total ? ` of ${fmtCost(bill.total, true)}` : ""}` : ""}.`,
    ),
  );
  $("house-known").style.width = `${(known.total / house) * 100}%`;
  $("house-guess").style.width = `${((whole.total - known.total) / house) * 100}%`;
  $("house-guess-key").hidden = !partly;
  setText(
    $("house-note"),
    [
      L(
        `Del ${day(bill.from)} al ${day(bill.to)}, ${days} días.`,
        `From ${day(bill.from)} to ${day(bill.to)}, ${days} days.`,
      ),
      partly &&
        L(
          `wattscope conoce ${seen} de esos días; el resto se calcula como si hubieran sido iguales.`,
          `wattscope knows ${seen} of those days; the rest is worked out as if they had been the same.`,
        ),
      L("Solo cuenta el tiempo en que wattscope estuvo abierto.", "It only counts the time when wattscope was open."),
    ]
      .filter(Boolean)
      .join(" "),
  );
  // What the kWh cost, all included.
  const each = bill.total / bill.kwh,
    other = bill.total && Math.abs(each - rates.price) >= each * 0.01;
  setText(
    $("house-price"),
    !bill.total
      ? ""
      : other
        ? L(
            `Con todo incluido, el kWh te salió ${money.format(each)}${rates.price ? `, y wattscope usa ${money.format(rates.price)}` : ""}.`,
            `All included, each kWh cost you ${money.format(each)}${rates.price ? `, and wattscope uses ${money.format(rates.price)}` : ""}.`,
          )
        : L(
            `Con todo incluido, el kWh te salió ${money.format(each)}: el precio que ya usa wattscope.`,
            `All included, each kWh cost you ${money.format(each)}: the price that wattscope already uses.`,
          ),
  );
  $("house-use").hidden = !other || remote;
  $("house-use").value = each.toFixed(2);
}
$("house-use").addEventListener("click", (e) => {
  tariffInput.value = e.target.value;
  for (const type of ["input", "change"]) tariffInput.dispatchEvent(new Event(type));
  houseDrawn = "";
  renderHouse();
});
