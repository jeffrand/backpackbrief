export function formatDayHeading(isoString: string): {
  key: string;
  label: string;
  sublabel: string;
  isToday: boolean;
} {
  const date = new Date(isoString);
  const now = new Date();

  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;

  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const tomorrowKey = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(tomorrow.getDate()).padStart(2, '0')}`;

  const weekday = date.toLocaleDateString(undefined, { weekday: 'long' });
  const monthDay = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  if (key === todayKey) {
    return { key, label: 'Today', sublabel: `${weekday}, ${monthDay}`, isToday: true };
  }
  if (key === tomorrowKey) {
    return { key, label: 'Tomorrow', sublabel: `${weekday}, ${monthDay}`, isToday: false };
  }
  return { key, label: weekday, sublabel: monthDay, isToday: false };
}

export function formatEventTime(startIso: string, endIso: string | null, allDay: boolean): string {
  if (allDay) return 'All day';
  const start = new Date(startIso);
  const startStr = start.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (!endIso) return startStr;
  const end = new Date(endIso);
  const endStr = end.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${startStr} – ${endStr}`;
}

export function formatBriefTime(hhmm: string): string {
  const [hStr, mStr] = (hhmm || '07:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return '7:00 AM';
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}
