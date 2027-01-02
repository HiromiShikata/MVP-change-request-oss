const JAPAN_OFFSET_MILLISECONDS = 9 * 60 * 60 * 1000;

export function todayInJapanDate(now: Date): string {
  return new Date(now.getTime() + JAPAN_OFFSET_MILLISECONDS)
    .toISOString()
    .slice(0, 10);
}
