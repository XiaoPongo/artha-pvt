/** Path prefix for everything the site serves. Set `NEXT_PUBLIC_BASE_PATH` when hosting under a sub-path. */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

/** Joins the base path with an app-relative path. */
export function withBasePath(path: string): string {
  return `${BASE_PATH}${path.startsWith("/") ? path : `/${path}`}`;
}
