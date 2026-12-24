/**
 * What the hours of the history add up to and what they cost. It knows the calendar and nothing
 * about the page, so a test can check it.
 *
 * An hour is `[its start, measured, known, least, most, cpu, gpu, ram, rest, on, alone, wasted]`:
 * - `least` and `most` are the outlet, estimated during the share of `measured` that `known` tells.
 * - `on` are the seconds that the PC was on, `alone` the ones with nobody using it, and `wasted`
 *   what was measured meanwhile. The others are watt-hours.
 * - After them come the average degrees of the processor, the seconds that they were known and the
 *   highest ones, and the same for the video card.
 */
const Ledger = (() => {
  const HOUR = 3600,
    DAY = 24 * HOUR;
  const unix = (date) => date.getTime() / 1000;
  /** Unix time of the first moment of a day, like "2026-12-31", in this time zone. */
  const startOf = (day) => {
    const [y, m, d] = day.split("-");
    return unix(new Date(y, m - 1, d));
  };
  const dayOf = (date) =>
    [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

  /* Prices: `{ price, bands, old: [[day, price, bands]] }`. Each old one was valid until that day, not
     included. The bands are the hours that cost something else, like "18-23w:150,23-6:80": from, until
     and price, with a `w` if they are only from Monday to Friday. */
  const byDay = (old) => old.toSorted(([a], [b]) => (a < b ? -1 : 1));
  const bandsOf = (text) =>
    (text || "")
      .split(",")
      .filter(Boolean)
      .map((one) => {
        const [, from, to, week, price] = one.match(/^(\d+)-(\d+)(w?):(.+)$/);
        return { from: Number(from), to: Number(to), weekdays: !!week, price: Number(price) };
      });
  /** The price of each moment for one of them. The first band where it is counts. */
  function rateOf(usual, text) {
    const bands = bandsOf(text);
    if (!bands.length) return () => usual;
    return (t) => {
      const at = new Date(t * 1000),
        h = at.getHours(),
        weekend = at.getDay() % 6 === 0;
      return (
        bands.find(
          ({ from, to, weekdays }) => (from < to ? h >= from && h < to : h >= from || h < to) && !(weekdays && weekend),
        )?.price ?? usual
      );
    };
  }
  /** Tells the price of each moment. */
  function pricing({ price, bands, old }) {
    const steps = byDay(old).map(([day, ...former]) => [startOf(day), rateOf(...former)]),
      current = rateOf(price, bands);
    return (t) => (steps.find(([until]) => t < until)?.[1] ?? current)(t);
  }
  /** The average of the 24 hours that come after a moment. */
  function dayPrice(rates, now) {
    const priceAt = pricing(rates);
    return Array.from({ length: 24 }, (_, h) => priceAt(now + h * HOUR)).reduce((a, b) => a + b, 0) / 24;
  }
  /** Other prices, `{ price, bands }`, from `today` on. What was used before keeps the ones it had. */
  function reprice({ price, bands = "", old }, next, today) {
    const before = old.filter(([day]) => day !== today),
      [, first, former = ""] = old.find(([day]) => day === today) ?? [today, price, bands],
      now = next.price;
    const same = first === now && former === (next.bands ?? "");
    return {
      ...next,
      old:
        !first || !now || same ? (now ? before : old) : [...before, former ? [today, first, former] : [today, first]],
    };
  }

  /* The hours, in order. */
  /** Where the first hour that starts at `t` or later is. */
  function indexOf(hours, t) {
    let [from, to] = [0, hours.length];
    while (from < to) {
      const middle = (from + to) >> 1;
      if (hours[middle][0] < t) from = middle + 1;
      else to = middle;
    }
    return from;
  }
  const within = (hours, from, to) => hours.slice(indexOf(hours, from), indexOf(hours, to));
  /** Adds an hour, or takes the place of the one that was there. */
  function put(hours, hour) {
    const at = indexOf(hours, hour[0]);
    hours.splice(at, hours[at]?.[0] === hour[0] ? 1 : 0, hour);
  }

  /**
   * How an hour is shared out, in watt-hours: CPU, video cards, RAM, everything else with the
   * supply, and what an old version measured without telling the parts apart. The fourth one goes in
   * the middle of its estimate, unless a smart plug saw it.
   */
  function shares([, measured, known, least, most, cpu, gpu, ram, rest]) {
    const parts = cpu + gpu + ram;
    if (!parts && !rest) return [0, 0, 0, 0, measured];
    const unseen = measured ? rest * (1 - known / measured) : 0;
    // A part without a meter is already in the estimate of the outlet: it does not count twice.
    const guessed = Math.max(parts - measured, 0);
    return [
      cpu,
      gpu,
      ram,
      Math.max(measured - parts, unseen, 0) + Math.max((least + most) / 2 - known - guessed, 0),
      0,
    ];
  }

  /** Adds up some hours. `most` is null if a part of the time has no estimate of the outlet. */
  function sum(hours, rates) {
    const all = { measured: 0, least: 0, most: 0, parts: [0, 0, 0, 0, 0], on: 0, alone: 0, wasted: 0 };
    const cost = { measured: 0, least: 0, most: 0, parts: [0, 0, 0, 0, 0], wasted: 0 },
      priceAt = pricing(rates);
    const warmth = [0, 1].map(() => ({ sum: 0, seconds: 0, highest: 0 }));
    let known = 0;
    for (const hour of hours) {
      const [t, measured, share, least, most, , , , , on = 0, alone = 0, wasted = 0, ...degrees] = hour,
        price = priceAt(t) / 1000;
      // The outlet gives at least what the sensors see.
      const figures = { measured, least: least + Math.max(measured - share, 0), most, wasted };
      for (const [name, wh] of Object.entries(figures)) {
        all[name] += wh;
        cost[name] += wh * price;
      }
      shares(hour).forEach((wh, i) => {
        all.parts[i] += wh;
        cost.parts[i] += wh * price;
      });
      all.on += on;
      all.alone += alone;
      known += share;
      warmth.forEach((all, i) => {
        const [average, seconds, highest] = degrees.slice(3 * i, 3 * i + 3);
        if (!seconds) return;
        all.sum += average * seconds;
        all.seconds += seconds;
        all.highest = Math.max(all.highest, highest);
      });
    }
    if (all.measured - known > all.measured * 0.01) all.most = cost.most = null;
    const heat = warmth.map(({ sum, seconds, highest }) => (seconds ? { average: sum / seconds, highest } : null));
    cost.total = cost.parts.reduce((a, b) => a + b, 0);
    return {
      ...all,
      cost,
      heat,
      total: all.parts.reduce((a, b) => a + b, 0),
      estimated: known > 0 || all.most > 0,
      exact: known > 0 && all.most != null && all.most - all.measured < 0.01,
    };
  }

  /** What a while is compared by, however long it was. The watts are the average with the PC on, and `calm` the ones of its quietest hours: one of every ten uses less. */
  function profile(hours, from, to, rates) {
    const own = within(hours, from, to),
      all = sum(own, rates),
      pace = (wh) => (all.on ? (wh / all.on) * HOUR : null);
    const quiet = own
      .filter((hour) => hour[9] >= 900)
      .map((hour) => (shares(hour).reduce((a, b) => a + b, 0) / hour[9]) * HOUR)
      .sort((a, b) => a - b);
    return {
      hours: own,
      all,
      days: (to - from) / DAY,
      watts: pace(all.total),
      parts: all.parts.map(pace),
      calm: quiet.length >= 3 ? quiet[Math.floor(quiet.length / 10)] : null,
    };
  }
  /**
   * How many degrees hotter the processor (0) or the video card (1) was later, only from the hours
   * when it used about the same watts: whoever plays more also heats it more, and that says nothing
   * about the cooler. Null without an hour to go by.
   */
  function sameWork(before, after, part) {
    const step = [10, 25][part],
      [early, late] = [before, after].map((hours) => {
        const found = new Map();
        for (const hour of hours) {
          const on = hour[9],
            [average, seconds] = hour.slice(12 + 3 * part);
          if (!on || !seconds) continue;
          const level = Math.floor(((hour[5 + part] / on) * HOUR) / step),
            one = found.get(level) ?? { sum: 0, seconds: 0 };
          one.sum += average * seconds;
          one.seconds += seconds;
          found.set(level, one);
        }
        return found;
      });
    let degrees = 0,
      seconds = 0;
    for (const [level, a] of early) {
      const b = late.get(level),
        both = Math.min(a.seconds, b?.seconds ?? 0);
      if (!both) continue;
      degrees += (b.sum / b.seconds - a.sum / a.seconds) * both;
      seconds += both;
    }
    return seconds >= HOUR ? { degrees: degrees / seconds, seconds } : null;
  }

  /**
   * What each program adds up to, by its place among the names. A row is `[hour, place, seconds in
   * front, measured, known, least, most, highest watts, cpu, gpu, highest of its own, seconds that
   * it worked]`: from `measured` to the highest watts, it is the whole PC while it was in front, and
   * what follows is estimated as its own.
   */
  function byProgram(rows, rates) {
    const found = new Map(),
      priceAt = pricing(rates);
    for (const [t, place, front, measured, known, least, most, top, cpu, gpu, ownTop = 0, worked = 0] of rows) {
      if (!found.has(place))
        found.set(place, { hours: [], front: 0, top: 0, own: [0, 0], ownCost: 0, ownTop: 0, worked: 0, workedWh: 0 });
      const one = found.get(place);
      if (front) one.hours.push([t, measured, known, least, most, 0, 0, 0, 0, front]);
      one.front += front;
      one.top = Math.max(one.top, top);
      one.own[0] += cpu;
      one.own[1] += gpu;
      one.ownCost += ((cpu + gpu) * priceAt(t)) / 1000;
      one.ownTop = Math.max(one.ownTop, ownTop);
      one.worked += worked;
      if (worked) one.workedWh += cpu + gpu; // the first versions did not write down for how long
    }
    for (const one of found.values()) one.all = sum(one.hours, rates);
    return found;
  }

  /* Periods. */
  /** The marks of the bars of a day, week, month or year: each one starts where the last one ends. */
  function marks(kind, date) {
    const y = date.getFullYear(),
      m = date.getMonth(),
      d = date.getDate(),
      monday = d - ((date.getDay() + 6) % 7);
    const days = (from, count) => Array.from({ length: count + 1 }, (_, i) => unix(new Date(y, m, from + i)));
    if (kind === "week") return days(monday, 7);
    if (kind === "month") return days(1, new Date(y, m + 1, 0).getDate());
    if (kind === "year") return Array.from({ length: 13 }, (_, i) => unix(new Date(y, i, 1)));
    const [from, to] = days(d, 1); // when the clocks change it has 23 or 25 hours
    return Array.from({ length: Math.round((to - from) / HOUR) + 1 }, (_, i) => from + i * HOUR);
  }
  /** The same moment some periods away, or the last day of a shorter month. */
  function move(kind, date, steps) {
    const y = date.getFullYear(),
      m = date.getMonth(),
      d = date.getDate();
    if (kind === "day" || kind === "week") return new Date(y, m, d + steps * (kind === "week" ? 7 : 1));
    const months = steps * (kind === "year" ? 12 : 1);
    return new Date(y, m + months, Math.min(d, new Date(y, m + months + 1, 0).getDate()));
  }

  /** How a period will end if the days that are left are like the ones so far. Null until there are two days to go by. */
  function project(hours, rates, from, to, now) {
    const since = Math.max(from, hours[0]?.[0] ?? now),
      passed = now - since;
    if (passed < 2 * DAY || now >= to) return null;
    const past = within(hours, since, now),
      so = sum(past, rates),
      left = (to - now) / passed;
    // At the prices of today: with some for each hour, what this PC pays on average.
    const today = sum(past, { ...rates, old: [] }),
      price = today.least ? today.cost.least / today.least : rates.price / 1000;
    const most = so.most == null ? null : so.most * (1 + left);
    return {
      measured: so.measured * (1 + left),
      least: so.least * (1 + left),
      most,
      estimated: so.estimated,
      total: so.total * (1 + left),
      cost: {
        measured: so.cost.measured + so.measured * left * price,
        total: so.cost.total + so.total * left * price,
        least: so.cost.least + so.least * left * price,
        most: most == null ? null : so.cost.most + so.most * left * price,
      },
    };
  }

  /** The average watts of each hour of the week, from Monday: null where there is nothing to go by. The time with the PC off counts as zero. */
  function habits(hours, from, now) {
    const since = Math.max(from, hours[0]?.[0] ?? now),
      week = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ wh: 0, times: 0 })));
    const cell = (t) => {
      const at = new Date(t * 1000);
      return week[(at.getDay() + 6) % 7][at.getHours()];
    };
    for (let t = since; t + HOUR <= now; t += HOUR) cell(t).times++;
    for (const hour of within(hours, since, now))
      if (hour[0] + HOUR <= now) cell(hour[0]).wh += shares(hour).reduce((a, b) => a + b, 0);
    return week.map((day) => day.map(({ wh, times }) => (times ? wh / times : null)));
  }

  /** A part of an hour, from `skip` of it on. What is not watt-hours nor seconds stays as it was. */
  const partOf = (hour, skip) =>
    hour.map((value, i) => (i === 0 ? value + hour[9] * skip : i <= 11 ? value * (1 - skip) : value));
  /**
   * What the PC used with nobody there and would not have used if it went to sleep after `wait`
   * seconds. `times` are the ones that it was left on, each one with its hours: they begin when it
   * had been alone for `counted` seconds.
   */
  function slept(times, wait, counted = 600) {
    return times.flatMap((time) => {
      let left = Math.max(wait - counted, 0);
      return time.flatMap((hour) => {
        const skip = Math.min(left / hour[9], 1);
        left -= hour[9] * skip;
        return skip < 1 ? [partOf(hour, skip)] : [];
      });
    });
  }

  /**
   * What the PC used from the first to the last day of a bill, both of them inside. `share` is how
   * much of that time the history knows: `whole` takes the rest for equal to it. Null without a day
   * to go by.
   */
  function billed(hours, rates, from, to, now) {
    const start = startOf(from),
      last = new Date(startOf(to) * 1000),
      end = unix(new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1));
    const since = Math.max(start, hours[0]?.[0] ?? now),
      until = Math.min(end, now),
      seen = until - since;
    if (seen < Math.min(DAY, end - start)) return null;
    const known = sum(within(hours, since, until), rates),
      share = seen / (end - start),
      scale = (all) => ({
        ...all,
        measured: all.measured / share,
        least: all.least / share,
        total: all.total / share,
        most: all.most == null ? null : all.most / share,
      });
    return { known, share, days: Math.round((end - start) / DAY), whole: { ...scale(known), cost: scale(known.cost) } };
  }

  return {
    DAY,
    startOf,
    dayOf,
    bandsOf,
    pricing,
    dayPrice,
    reprice,
    within,
    put,
    sum,
    profile,
    sameWork,
    byProgram,
    marks,
    move,
    project,
    habits,
    slept,
    billed,
  };
})();
