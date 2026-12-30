export function sectionLocationText(location: string): string {
  return location
    .replace(/\[([^\]]*)\]\([^)\s]*\)/g, "$1")
    .replaceAll(" / / ", " / ")
    .split(" / ")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
    .join(" / ");
}
