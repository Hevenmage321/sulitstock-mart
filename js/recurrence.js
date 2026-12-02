// Calendar arithmetic uses UTC internally to represent date-only values.
const dayMs = 86400000;
const manila = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});
export const frequencies = { daily: 'Daily', weekly: 'Weekly', biweekly: 'Every two weeks', monthly: 'Monthly' };
export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function manilaDate(instant = new Date()) {
  const parts = Object.fromEntries(manila.formatToParts(instant).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function day(date) {
  return Date.parse(`${date}T00:00:00Z`) / dayMs;
}

function dateOf(number) {
  return new Date(number * dayMs).toISOString().slice(0, 10);
}

export function validDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(day(date)) && dateOf(day(date)) === date;
}

export function addDays(date, count) {
  return dateOf(day(date) + count);
}

export function weekday(date) {
  return new Date(day(date) * dayMs).getUTCDay();
}

function matches(schedule, date, operatingDays) {
  const elapsed = day(date) - day(schedule.start);
  if (schedule.frequency === 'daily') return operatingDays.includes(weekday(date));
  if (schedule.frequency === 'weekly') return schedule.weekdays.includes(weekday(date));
  if (schedule.frequency === 'biweekly') return elapsed % 14 === 0;
  const monthEnd = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();
  return Number(date.slice(8)) === Math.min(Number(schedule.start.slice(8)), monthEnd);
}

function* nominalDates(schedule, group, from, to, operatingDays) {
  let date = [schedule.start, from, group.after && addDays(group.after, 1)].filter(Boolean).sort().at(-1);
  while (date <= to && (!schedule.end || date <= schedule.end)) {
    if (matches(schedule, date, operatingDays)) yield date;
    date = addDays(date, 1);
  }
}

export function nextOccurrence(schedule, group, operatingDays) {
  if (schedule.status === 'cancelled') return null;
  const from = group.after ? addDays(group.after, 1) : schedule.start;
  const nominal = nominalDates(schedule, group, from, addDays(from > schedule.start ? from : schedule.start, 35), operatingDays).next().value;
  return nominal ? occurrence(schedule, group, nominal) : null;
}

function occurrence(schedule, group, nominal) {
  const id = `repeat:${schedule.id}:${group.supplierId}:${nominal}`;
  return { id, scheduleId: schedule.id, supplierId: group.supplierId, nominal,
    date: group.override?.nominal === nominal ? group.override.date : nominal,
    status: schedule.status };
}

// Inclusive date range, including one-off reschedules and paused plans.
export function occurrencesInRange(schedule, group, from, to, operatingDays) {
  if (schedule.status === 'cancelled' || !validDate(from) || !validDate(to) || from > to) return [];
  const dates = [...nominalDates(schedule, group, from, to, operatingDays)];
  const moved = nextOccurrence(schedule, group, operatingDays);
  if (moved && moved.date !== moved.nominal && !dates.includes(moved.nominal)) dates.push(moved.nominal);
  return dates.map(date => occurrence(schedule, group, date))
    .filter(item => item.date >= from && item.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date));
}
