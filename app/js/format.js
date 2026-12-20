/** Local-time display helpers. Stored values stay in UTC ISO 8601. */

export function createFormatter({ locale = null, hour12 = null } = {}) {
  const loc = locale ?? undefined;
  const h12 = hour12 ?? undefined;

  const clockParts = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: h12 });
  const longDate = new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const shortDate = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric' });
  const time = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: h12 });
  const dateTime = new Intl.DateTimeFormat(loc, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: h12,
  });

  return {
    /** { hm: "08:42", seconds: "17", period: "AM" | "" } */
    clock(date) {
      const parts = clockParts.formatToParts(date);
      const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
      return { hm: `${get('hour')}:${get('minute')}`, seconds: get('second'), period: get('dayPeriod') };
    },
    longDate: (date) => longDate.format(date),
    time: (iso) => time.format(new Date(iso)),
    date: (iso) => shortDate.format(new Date(iso)),
    dateTime: (iso) => dateTime.format(new Date(iso)),
  };
}
