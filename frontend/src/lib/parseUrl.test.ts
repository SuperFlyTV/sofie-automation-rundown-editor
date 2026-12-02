import { describe, expect, it } from 'vitest'
import { parseUrl } from './parseUrl'

describe('parseUrl', () => {
	it('accepts an http(s) URL on another origin', () => {
		expect(parseUrl('https://plugin.example.com/')?.origin).toBe('https://plugin.example.com')
	})

	it('rejects other protocols and invalid URLs', () => {
		expect(parseUrl('javascript:alert(1)')).toBeUndefined()
		expect(parseUrl('not a url')).toBeUndefined()
	})

	it("rejects the editor's own origin, where the iframe sandbox gives no protection", () => {
		expect(parseUrl(`${window.location.origin}/plugin/`)).toBeUndefined()
	})
})
