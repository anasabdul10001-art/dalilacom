/**
 * The Android app file is also published as a release of our public GitHub repository, where downloads have no traffic limit. The
 * database and the hosting each include only 5 GB of traffic a month, so people are sent to GitHub instead.
 * A copy counts only when GitHub says its SHA-256 is exactly that of the file the owner uploaded in the admin panel; otherwise (not
 * published yet, GitHub not answering) the website hands out the file itself, as before. .github/workflows/apk-mirror.yml publishes
 * a new upload by itself.
 */
const FOUND_MS = 6 * 60 * 60 * 1000;
const MISSING_MS = 10 * 60 * 1000; // GitHub allows 60 unsigned questions an hour from one address
const TIMEOUT_MS = 4000;

let known: { sha256: string; url: string | null; at: number } | null = null;

export function resetApkMirrorCache() {
  known = null;
}

/** Where GitHub keeps this exact file, or null when it is not there. Never throws. */
export async function findApkMirror(version: string, sha256: string): Promise<string | null> {
  const repo = process.env.APK_MIRROR_REPO ?? "anasabdul10001-art/dalilacom"; // empty: switched off
  if (!repo) return null;
  if (known && known.sha256 === sha256 && Date.now() - known.at < (known.url ? FOUND_MS : MISSING_MS)) return known.url;
  let url: string | null = null;
  try {
    const answer = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(`app-v${version}`)}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "dalilacom-website" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (answer.ok) {
      const release = (await answer.json()) as { assets?: { state?: string; digest?: string | null; browser_download_url?: string }[] };
      const asset = release.assets?.find((a) => a.state === "uploaded" && a.digest === `sha256:${sha256}`);
      if (asset?.browser_download_url?.startsWith(`https://github.com/${repo}/releases/download/`)) url = asset.browser_download_url;
    }
  } catch {
    // the website's own copy is used
  }
  known = { sha256, url, at: Date.now() };
  return url;
}
