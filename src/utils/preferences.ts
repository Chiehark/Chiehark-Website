type Profile = { theme: string | null; lang: string | null } | null;
type Cookies = { get(name: string): { value: string } | undefined };

// Resolve once before rendering, including on a device that only visited the CMS.
export function preferences(profile: Profile, cookies: Cookies) {
  const theme = profile?.theme ?? cookies.get("theme")?.value;
  const lang = profile?.lang ?? cookies.get("lang")?.value;
  return {
    theme: theme === "dark" || theme === "light" ? theme : "system",
    lang: lang === "en" ? "en" : "zh",
  } as const;
}
