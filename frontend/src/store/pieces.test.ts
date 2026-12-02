import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Piece } from '~backend/background/interfaces'
import { ipcAPI } from '~/lib/IPC'
import { addNewPiece, copyPiece, updatePiece } from './pieces'

vi.mock('~/lib/IPC', () => ({
	ipcAPI: { addNewPiece: vi.fn(), copyPiece: vi.fn(), updatePiece: vi.fn() }
}))

const piece: Piece = {
	id: 'p1',
	playlistId: null,
	rundownId: 'r1',
	segmentId: 's1',
	partId: 'pt1',
	name: 'Piece',
	pieceType: 'camera',
	payload: {}
}

const run = (thunk: ReturnType<typeof updatePiece> | ReturnType<typeof addNewPiece>) =>
	thunk(vi.fn(), vi.fn(), undefined)

beforeEach(() => vi.clearAllMocks())

describe('updatePiece', () => {
	it('sends a cleared start/duration as null so the backend removes them', async () => {
		vi.mocked(ipcAPI.updatePiece).mockResolvedValue(piece)
		await run(updatePiece({ piece: { ...piece, start: undefined, duration: undefined } }))
		expect(vi.mocked(ipcAPI.updatePiece).mock.calls[0][0]).toMatchObject({
			start: null,
			duration: null
		})
	})

	it('rejects when the backend returns an error instead of a piece', async () => {
		// The backend acks errors as a serialised Error, which arrives as {}
		vi.mocked(ipcAPI.updatePiece).mockResolvedValue({} as Piece)
		const action = await run(updatePiece({ piece }))
		expect(action.type).toBe('pieces/updatePiece/rejected')
	})
})

describe('addNewPiece', () => {
	it('rejects when the backend returns an error instead of a piece', async () => {
		vi.mocked(ipcAPI.addNewPiece).mockResolvedValue({} as Piece)
		const action = await run(addNewPiece({ ...piece, payload: undefined }))
		expect(action.type).toBe('pieces/addNewPiece/rejected')
	})
})

describe('copyPiece', () => {
	it('rejects when the backend returns an error instead of a piece', async () => {
		vi.mocked(ipcAPI.copyPiece).mockResolvedValue({} as Piece)
		const action = await copyPiece({ id: 'p1' })(vi.fn(), vi.fn(), undefined)
		expect(action.type).toBe('pieces/copyPiece/rejected')
	})
})

describe('addNewPiece id', () => {
	it('sends the caller id so a retry reuses it', async () => {
		vi.mocked(ipcAPI.addNewPiece).mockResolvedValue(piece)
		await run(addNewPiece({ ...piece, id: 'fixed' }))
		expect(vi.mocked(ipcAPI.addNewPiece).mock.calls[0][0]).toMatchObject({ id: 'fixed' })
	})
})
