// Only profile links belong in the footer. Keep addresses on the selected network.
const networks = [
  ["twitter", "X", "x.com", ""],
  ["github", "GitHub", "github.com", ""],
  ["facebook", "Facebook", "facebook.com", ""],
  ["instagram", "Instagram", "instagram.com", ""],
  ["youtube", "YouTube", "youtube.com", "@"],
  ["linkedin", "LinkedIn", "linkedin.com", "in/"],
] as const;

export function socialProfiles(social?: Partial<Record<(typeof networks)[number][0], string>>) {
  return networks.flatMap(([key, name, host, base]) => {
    let prefix: string = base;
    const value = social?.[key];
    if (typeof value !== "string") return [];
    if (value.length > 1024 || value.includes("\\")) return [];
    let handle = value.trim();
    if (/^https:\/\//i.test(handle)) {
      const url = URL.parse(handle);
      if (!url || url.username || url.password || url.port) return [];
      const domain = url.hostname.replace(/^www\./, "");
      if (domain !== host && !(key === "twitter" && domain === "twitter.com")) return [];
      handle = url.pathname.slice(1).replace(/\/$/, "");
    }
    if (
      (key === "youtube" && /^(channel|user|c)\/[\w-]{1,100}$/.test(handle)) ||
      (key === "linkedin" && /^(company|in|school)\/[\w-]{1,100}$/.test(handle))
    )
      prefix = "";
    else {
      handle = handle.replace(/^@/, "");
      if (!/^[\w-][\w.-]{0,99}$/.test(handle)) return [];
    }
    return [{ name, href: "https://" + host + "/" + prefix + handle }];
  });
}
