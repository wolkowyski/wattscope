/**
 * What the hours of the history add up to and what they cost. It knows the calendar and nothing
 * about the page, so a test can check it.
 *
 * An hour is `[its start, measured, known, least, most, cpu, gpu, ram, rest]`, in watt-hours:
 * `least` and `most` are the outlet, estimated during the share of `measured` that `known` tells.
 */
const Ledger = (() => {
  /** Unix time of the first moment of a day, like "2026-12-31", in this time zone. */
  const startOf = (day) => { const [y, m, d] = day.split("-"); return new Date(y, m - 1, d).getTime() / 1000; };
  const dayOf = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

  /* Prices: `{ price, old: [[day, price]] }`. Each old one was valid until that day, not included. */
  const byDay = (old) => old.toSorted(([a], [b]) => a < b ? -1 : 1);
  function priceAt({ price, old }, t) {
    return byDay(old).find(([day]) => t < startOf(day))?.[1] ?? price;
  }
  /** Another price from `today` on. What was used before keeps the one it had. */
  function reprice({ price, old }, now, today) {
    const before = old.filter(([day]) => day !== today), first = old.find(([day]) => day === today)?.[1] ?? price;
    return { price: now, old: !first || !now || first === now ? (now ? before : old) : [...before, [today, first]] };
  }

  /** Adds up the hours from `from` until `to`. `most` is null if a part of the time has no estimate. */
  function sum(hours, rates, from = 0, to = Infinity) {
    const all = { measured: 0, least: 0, most: 0, parts: [0, 0, 0, 0], cost: { measured: 0, least: 0, most: 0 } };
    let known = 0;
    for (const [t, measured, share, least, most, ...parts] of hours) {
      if (t < from || t >= to) continue;
      // The outlet gives at least what the sensors see.
      const figures = { measured, least: least + Math.max(measured - share, 0), most }, price = priceAt(rates, t) / 1000;
      for (const [name, wh] of Object.entries(figures)) { all[name] += wh; all.cost[name] += wh * price; }
      parts.forEach((wh, i) => { all.parts[i] += wh; });
      known += share;
    }
    if (all.measured - known > all.measured * 0.01) all.most = all.cost.most = null;
    return { ...all, estimated: known > 0 };
  }

  return { startOf, dayOf, priceAt, reprice, sum };
})();
