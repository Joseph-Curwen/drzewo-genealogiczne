/** Nawigacja do grobu: na iPhonie/iPadzie/Macu Apple Maps, gdzie indziej Google Maps (druga opcja jako link). */
export function navigationLinks(lat: number, lng: number, userAgent: string) {
  const google = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  const apple = `https://maps.apple.com/?daddr=${lat},${lng}`;
  const appleFirst = /iPhone|iPad|iPod|Macintosh/.test(userAgent);
  return appleFirst
    ? { primary: { href: apple, label: "Apple Maps" }, secondary: { href: google, label: "Google Maps" } }
    : { primary: { href: google, label: "Google Maps" }, secondary: { href: apple, label: "Apple Maps" } };
}
