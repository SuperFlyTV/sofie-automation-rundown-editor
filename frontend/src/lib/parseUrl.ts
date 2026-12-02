/**
 * Parse a plugin URL. Returns undefined unless it is a valid http(s) URL on another origin than the editor:
 * callers never see `javascript:` etc., and a same-origin plugin could lift its own iframe sandbox.
 */
export function parseUrl(url: string): URL | undefined {
	try {
		const parsed = new URL(url)
		const http = parsed.protocol === 'http:' || parsed.protocol === 'https:'
		return http && parsed.origin !== window.location.origin ? parsed : undefined
	} catch {
		return undefined
	}
}
