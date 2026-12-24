// Safe API response parser so static hosts (e.g. GitHub Pages) return
// a clear message instead of a raw HTML JSON-parse exception.
export async function parseApiResponse<T>(resp: Response): Promise<T> {
  const contentType = resp.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error(
      "This AI action requires the full-stack Node backend server. Core video editing, chroma key, GIFs, captions, local storage, and 4K export work fully in the browser."
    );
  }
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error((data && data.error) || `Request failed (${resp.status})`);
  }
  return data as T;
}
