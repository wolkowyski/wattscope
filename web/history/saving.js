/**
 * What could be saved, worked out with the hours of the history. It knows nothing about the page, so a test can
 * check it. Each answer is a list of `[time, watt-hours]`, which `worth` turns into money.
 */
const Saving = (() => {
  const HOUR = 3600;
  /**
   * What the video card would not have used with a limit of `most` watts. The history only knows the average of each
   * hour, so what went over it for a moment is left out: it is the least that it would save.
   */
  const limited = (hours, most) =>
    hours
      .map((hour) => [hour[0], hour[6] - (most * (hour[9] ?? 0)) / HOUR])
      .filter(([, over], i) => hours[i][9] && over > 0);
  /** What some programs used while they were not the window in use, `[place, list]`, from the one that used the most. The rows are the ones of `Ledger.byProgram`. */
  function behind(rows) {
    const found = new Map();
    for (const [t, place, front, , , , , , cpu, gpu, , worked = 0] of rows) {
      const away = worked ? Math.max(1 - front / worked, 0) : 0;
      if (!away) continue;
      if (!found.has(place)) found.set(place, []);
      found.get(place).push([t, (cpu + gpu) * away]);
    }
    const all = (list) => list.reduce((sum, [, wh]) => sum + wh, 0);
    return [...found].sort(([, a], [, b]) => all(b) - all(a));
  }
  /** Its watt-hours and what they cost, each one at the price of its moment. */
  function worth(list, rates) {
    const priceAt = Ledger.pricing(rates);
    return list.reduce((all, [t, wh]) => ({ wh: all.wh + wh, cost: all.cost + (wh * priceAt(t)) / 1000 }), {
      wh: 0,
      cost: 0,
    });
  }
  /** What the hours would have cost less at the cheapest price that there is in a day. Zero with a single price. */
  function moved(hours, rates, now) {
    const priceAt = Ledger.pricing({ ...rates, old: [] }),
      cheapest = Math.min(...Array.from({ length: 24 }, (_, h) => priceAt(now + h * HOUR)));
    const dear = hours.filter(([t]) => priceAt(t) > cheapest);
    return dear.reduce((sum, hour) => {
      const { total } = Ledger.sum([hour], rates);
      return sum + (total * (priceAt(hour[0]) - cheapest)) / 1000;
    }, 0);
  }
  return { limited, behind, worth, moved };
})();
