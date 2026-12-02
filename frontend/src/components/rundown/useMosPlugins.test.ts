import { describe, expect, it, vi } from 'vitest'
import { useMosPlugins } from './useMosPlugins'

const plugin = (id: string, url: string, pieceType = 'gfx') => ({ id, name: id, url, pieceType })
const state = {
	settings: {
		settings: {
			mosPlugins: [
				plugin('ok', 'https://plugin.example.com/'),
				plugin('badUrl', 'javascript:alert(1)'),
				plugin('noType', 'https://plugin.example.com/', 'deleted'),
				plugin('notPiece', 'https://plugin.example.com/', 'seg')
			]
		}
	},
	typeManifests: {
		manifests: [
			{ id: 'gfx', entityType: 'piece' },
			{ id: 'seg', entityType: 'segment' }
		]
	}
}

vi.mock('~/store/app', () => ({
	useAppSelector: (select: (s: typeof state) => unknown) => select(state)
}))

describe('useMosPlugins', () => {
	it('keeps only plugins with a usable URL and an existing piece type', () => {
		expect(useMosPlugins().map((p) => p.id)).toEqual(['ok'])
	})
})
