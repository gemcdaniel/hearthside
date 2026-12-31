/**
 * Formats an ISO YYYY-MM-DD date string into a friendly sanctuary heading (e.g. "Tue, Dec 29").
 */
export function formatSanctuaryDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) {
    return dateStr;
  }
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
}
