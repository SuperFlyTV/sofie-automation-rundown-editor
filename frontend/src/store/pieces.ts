import type {
	MutationPieceCloneFromParToPart,
	MutationPieceCopy,
	Piece
} from '~backend/background/interfaces.js'
import { createSlice } from '@reduxjs/toolkit'
import { createAppAsyncThunk } from './app'
import { ipcAPI } from '~/lib/IPC'
import { removeRundown } from './rundowns'

export interface LoadPiecesPayload {
	rundownId: string
}
export interface NewPiecePayload {
	id?: string // set to make retries idempotent; the backend generates one otherwise
	playlistId: string | null // TODO - this should be handled by the server..
	rundownId: string
	segmentId: string
	partId: string

	name: string
	pieceType: string
	start?: number
	duration?: number
	payload?: Piece['payload']
}
export interface UpdatePiecePayload {
	piece: Piece
}
export interface RemovePiecePayload {
	id: string
}

// The backend acks a failure as a serialised Error (an object with no id) instead of rejecting
function assertPiece(piece: Piece): Piece {
	if (!piece?.id) throw new Error('The server could not save the piece')
	return piece
}

export const addNewPiece = createAppAsyncThunk(
	'pieces/addNewPiece',
	async (payload: NewPiecePayload) => {
		return assertPiece(
			await ipcAPI.addNewPiece({
				id: payload.id,
				name: payload.name,
				playlistId: payload.playlistId,
				rundownId: payload.rundownId,
				segmentId: payload.segmentId,
				partId: payload.partId,
				pieceType: payload.pieceType,
				start: payload.start,
				duration: payload.duration,
				payload: payload.payload ?? {}
			})
		)
	}
)
export const copyPiece = createAppAsyncThunk(
	'pieces/copyPiece',
	async (payload: MutationPieceCopy, { dispatch }) => {
		const pieceResult = assertPiece(await ipcAPI.copyPiece(payload))
		dispatch(pushPiece(pieceResult))

		return pieceResult
	}
)
export const updatePiece = createAppAsyncThunk(
	'pieces/updatePiece',
	async (payload: UpdatePiecePayload) => {
		const { start, duration } = payload.piece
		// undefined is dropped in transit, so the backend's merge would keep the old value; null removes it
		const piece = {
			...payload.piece,
			start: start ?? null,
			duration: duration ?? null
		} as unknown as Piece
		return assertPiece(await ipcAPI.updatePiece(piece))
	}
)
export const removePiece = createAppAsyncThunk(
	'pieces/removePiece',
	async (payload: RemovePiecePayload) => {
		await ipcAPI.deletePiece(payload.id)
		return payload
	}
)
export const clonePiecesFromPartToPart = createAppAsyncThunk(
	'pieces/clonePiecesFromPartToPart',
	async (payload: MutationPieceCloneFromParToPart) => {
		return ipcAPI.clonePiecesFromPartToPart(payload)
	}
)

interface PiecesState {
	rundownId: string | null
	pieces: Piece[]
	status: 'idle' | 'pending' | 'succeeded' | 'failed'
	error: string | null
}

export const loadPieces = createAppAsyncThunk(
	'pieces/loadPieces',
	async (payload: LoadPiecesPayload) => {
		const pieces = await ipcAPI.getPieces(payload.rundownId)
		return {
			rundownId: payload.rundownId,
			pieces
		}
	}
)

const piecesSlice = createSlice({
	name: 'pieces',
	initialState: {
		rundownId: null,
		pieces: [],
		status: 'idle',
		error: null
	} as PiecesState,
	reducers: {
		pushPiece: (state, action: { type: string; payload: Piece | Piece[] }) => {
			const pieces = Array.isArray(action.payload) ? action.payload : [action.payload]
			const merged = new Map(state.pieces.map((p) => [p.id, p]))

			for (const newPiece of pieces)
				merged.set(newPiece.id, { ...merged.get(newPiece.id), ...newPiece })

			state.pieces = Array.from(merged.values())
		}
	},
	extraReducers(builder) {
		builder
			.addCase(loadPieces.pending, (state) => {
				state.status = 'pending'
				state.rundownId = null
				state.pieces = []
				state.error = null
			})
			.addCase(loadPieces.fulfilled, (state, action) => {
				state.status = 'succeeded'
				state.rundownId = action.payload.rundownId
				state.pieces = action.payload.pieces
				state.error = null
			})
			.addCase(loadPieces.rejected, (state, action) => {
				state.status = 'failed'
				state.rundownId = null
				state.pieces = []
				state.error = action.error.message ?? 'Unknown Error'
			})
			.addCase(addNewPiece.fulfilled, (state, action) => {
				state.pieces.push(action.payload)
			})
			.addCase(updatePiece.fulfilled, (state, action) => {
				const index = state.pieces.findIndex((piece) => piece.id === action.payload.id)
				if (index !== -1) {
					state.pieces[index] = action.payload
				}
			})
			.addCase(removePiece.fulfilled, (state, action) => {
				const index = state.pieces.findIndex((piece) => piece.id === action.payload.id)
				if (index !== -1) {
					state.pieces.splice(index, 1)
				}
			})
			.addCase(clonePiecesFromPartToPart.fulfilled, (state, action) => {
				action.payload.map((piece) => {
					state.pieces.push(piece)
				})
			})
			.addCase(removeRundown.fulfilled, (state, action) => {
				// Check if the rundown being removed is the one currently loaded in the pieces slice
				if (state.rundownId === action.payload.id) {
					// Reset the state to initial values
					state.rundownId = null
					state.pieces = []
					state.status = 'idle'
					state.error = null
				}
			})
	}
})

// Export the auto-generated action creator with the same name
// export const {} = piecesSlice.actions

export const { pushPiece } = piecesSlice.actions
export default piecesSlice.reducer
