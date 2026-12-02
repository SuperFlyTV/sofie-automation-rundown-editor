import { describe, expect, it, vi } from 'vitest'
import type { ApplicationSettings } from '~backend/background/interfaces'
import { ipcAPI } from '~/lib/IPC'
import { updateSettings } from './settings'

vi.mock('~/lib/IPC', () => ({ ipcAPI: { updateSettings: vi.fn() } }))

describe('updateSettings', () => {
	it('rejects when the backend returns an error instead of settings', async () => {
		// The backend acks errors as a serialised Error, which arrives as {}
		vi.mocked(ipcAPI.updateSettings).mockResolvedValue({} as ApplicationSettings)
		const action = await updateSettings({ settings: {} })(vi.fn(), vi.fn(), undefined)
		expect(action.type).toBe('settings/updateSettings/rejected')
	})
})
