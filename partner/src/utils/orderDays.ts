/**
 * Day labels and day grouping, shared by the pickup and delivery lists.
 *
 * Both screens used to hold their own copy of this, and they had already
 * drifted: the pickup list said "Today" and then fell back to "31-12-2026",
 * while the delivery list said nothing at all and listed every order in one
 * undivided run. One implementation, so they cannot drift again.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function parse(dateString?: string | null): Date | null {
  if (!dateString) return null;
  const date = new Date(dateString);
  return isNaN(date.getTime()) ? null : date;
}

/** "Today", "Tomorrow", "Yesterday", or "Wed, 31 Dec". */
export function formatDayLabel(dateString?: string | null): string {
  const date = parse(dateString);
  if (!date) return 'Date not set';

  const days = Math.round((startOfDay(date).getTime() - startOfDay(new Date()).getTime()) / MS_PER_DAY);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';

  return startOfDay(date).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/**
 * A sortable key for the day. Anything undated sorts last rather than being
 * scattered through the list, so a Captain never has to hunt for it.
 */
export function dayKey(dateString?: string | null): string {
  const date = parse(dateString);
  if (!date) return 'zzzz';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Minutes past midnight for the start of a slot label, for sorting.
 *
 * Slot labels are free text typed in the admin panel -- "9:00 AM",
 * "9 AM - 11 AM", "5-11 pm" have all been used -- so this reads the first hour
 * it can find and gives up gracefully: anything unreadable sorts last rather
 * than scrambling the order.
 */
export function slotStartMinutes(label?: string | null): number {
  if (!label) return 24 * 60 + 1;
  const match = label.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return 24 * 60 + 1;
  let hour = parseInt(match[1], 10);
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const period = (match[3] || '').toLowerCase();
  if (period === 'pm' && hour !== 12) hour += 12;
  if (period === 'am' && hour === 12) hour = 0;
  // No am/pm at all: assume a working day, so "5" means the afternoon.
  if (!period && hour < 8) hour += 12;
  return hour * 60 + minutes;
}

/** Minutes past midnight of a timestamp, for ordering within one day. */
export function timeOfDayMinutes(dateString?: string | null): number {
  const date = parse(dateString);
  if (!date) return 24 * 60 + 1;
  return date.getHours() * 60 + date.getMinutes();
}

export interface DayGroup<T> {
  key: string;
  label: string;
  items: T[];
}

/**
 * Buckets a list into days, each day's items in the order they should be
 * worked. `getDate` decides which day an item belongs to; `getSortMinutes`
 * orders the items inside that day.
 */
export function groupByDay<T>(
  list: T[],
  getDate: (item: T) => string | undefined | null,
  getSortMinutes: (item: T) => number
): DayGroup<T>[] {
  const groups = new Map<string, DayGroup<T>>();

  for (const item of list) {
    const raw = getDate(item);
    const key = dayKey(raw);
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      groups.set(key, { key, label: formatDayLabel(raw), items: [item] });
    }
  }

  for (const group of groups.values()) {
    group.items.sort((a, b) => getSortMinutes(a) - getSortMinutes(b));
  }

  return Array.from(groups.values()).sort((a, b) => a.key.localeCompare(b.key));
}
