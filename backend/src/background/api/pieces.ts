import {
	DBPiece,
	IpcOperationType,
	MutatedPiece,
	MutationPieceCloneFromParToPart,
	MutationPieceCopy,
	MutationPieceCreate,
	MutationPieceDelete,
	MutationPieceRead,
	MutationPieceUpdate,
	Piece,
	TypeManifestEntity
} from '../interfaces'
import { db } from '../db'
import { v4 as uuid } from 'uuid'
import { sendPartUpdateToCore } from './parts'
import { mutations as partsMutations } from './parts'
import { Server, Socket } from 'socket.io'
import { mutations as typeManifestMutations } from './typeManifests'

const SQLITE_CONSTRAINT_PRIMARYKEY = 1555

export const mutations = {
	async create(payload: MutationPieceCreate): Promise<{ result?: Piece; error?: Error }> {
		const { result: pieceTypeManifests } = await typeManifestMutations.read({
			entityType: TypeManifestEntity.Piece
		})

		const defaultPieceType =
			Array.isArray(pieceTypeManifests) && pieceTypeManifests.length > 0
				? pieceTypeManifests[0].id
				: undefined
		if (!defaultPieceType) {
			return { error: new Error('No piece type manifests exist') }
		}
		const payloadHasType = payload.pieceType && payload.pieceType !== ''

		if (payloadHasType) {
			const { result } = await typeManifestMutations.readOne(String(payload.pieceType))
			if (!result || result.entityType !== TypeManifestEntity.Piece) {
				return { error: new Error(`Invalid piece type: ${payload.pieceType}`) }
			}
		}

		const id = payload.id || uuid()
		const document: Partial<MutationPieceCreate> = {
			...payload,
			pieceType: payloadHasType ? payload.pieceType : defaultPieceType
		}
		delete document.playlistId
		delete document.rundownId
		delete document.segmentId
		delete document.partId

		if (!payload.rundownId || !payload.partId)
			return { error: new Error('Missing rundown id or part id') }

		try {
			const stmt = db.prepare(`
				INSERT INTO pieces (id,playlistId,rundownId,segmentId,partId,document)
				VALUES (?,?,?,?,?,json(?));
			`)

			const result = stmt.run(
				id,
				payload.playlistId || null,
				payload.rundownId,
				payload.segmentId,
				payload.partId,
				JSON.stringify(document)
			)
			if (result.changes === 0) throw new Error('No rows were inserted')

			return this.readOne(id)
		} catch (e) {
			// A retry whose first reply was lost reuses its id: return the piece the first attempt made
			if ((e as { errcode?: number }).errcode === SQLITE_CONSTRAINT_PRIMARYKEY && payload.id) {
				const existing = await this.readOne(id)
				if (existing.result?.partId === payload.partId) return existing
			}
			console.error(e)
			return { error: e as Error }
		}
	},
	/**
	 * Copy an existing Piece.
	 *
	 * This function creates a new `Piece` record by duplicating the data of an existing one.
	 * If a `partId` is provided, the cloned piece will be created inside that target part.
	 * If no `partId` is given, the cloned piece will be created within the same part
	 * as the source piece.
	 *
	 * @async
	 * @param {Object} payload - The clone parameters.
	 * @param {string} payload.id - The ID of the source piece to clone.
	 * @param {string} [payload.partId] - Optional target part ID where the cloned piece should be placed.
	 * @returns {Promise<{ result?: Piece; error?: Error }>}
	 * Returns an object containing either the newly cloned `Piece` (`result`)
	 * or an `Error` (`error`) if the operation fails.
	 */
	async createPieceCopy(payload: MutationPieceCopy) {
		{
			let returnedError: unknown | Error | undefined
			let result: Piece | undefined

			const { result: sourcePiece, error: pieceReadError } = await mutations.readOne(payload.id)

			try {
				if (pieceReadError || !sourcePiece) returnedError = pieceReadError
				else {
					let targetPartId = payload.partId || sourcePiece.partId
					let targetPlaylistId = sourcePiece.playlistId
					let targetRundownId = sourcePiece.rundownId
					let targetSegmentId = sourcePiece.segmentId

					// If a partId was passed, read its metadata for the new piece
					if (payload.partId && payload.partId !== sourcePiece.partId) {
						const { result: targetPart, error: partError } = await partsMutations.readOne(
							payload.partId
						)
						if (partError || !targetPart) throw partError || new Error('Target part not found')

						targetPlaylistId = targetPart.playlistId
						targetRundownId = targetPart.rundownId
						targetSegmentId = targetPart.segmentId
					}

					const { result: newPiece, error: createError } = await mutations.create({
						...sourcePiece,
						playlistId: targetPlaylistId,
						rundownId: targetRundownId,
						segmentId: targetSegmentId,
						partId: targetPartId,
						name: `${sourcePiece.name}${!payload.preserveName ? ' Copy' : ''}`,
						id: undefined
					})

					if (createError) returnedError = createError
					else result = newPiece
				}
			} catch (e) {
				returnedError = e
			}

			return { result: !returnedError ? result : undefined, error: returnedError }
		}
	},
	async readOne(id: string): Promise<{ result?: Piece; error?: Error }> {
		try {
			const stmt = db.prepare(`
						SELECT *
						FROM pieces
						WHERE id = ?
						LIMIT 1;
					`)

			const document = stmt.get(id) as DBPiece | undefined
			if (!document) {
				return { error: new Error(`Piece with id ${id} not found`) }
			}

			return {
				result: {
					...JSON.parse(document.document),
					id: document.id,
					playlistId: document.playlistId,
					rundownId: document.rundownId,
					segmentId: document.segmentId,
					partId: document.partId
				}
			}
		} catch (e) {
			console.error(e)
			return { error: e as Error }
		}
	},
	async read(
		payload: Partial<MutationPieceRead>
	): Promise<{ result?: Piece | Piece[]; error?: Error }> {
		if (payload && payload.id) {
			return this.readOne(payload.id)
		}

		let query = `
			SELECT *
			FROM pieces
		`
		const args: string[] = []
		if (payload.id) {
			query += `\nWHERE id = ?`
			args.push(payload.id)
		}
		if (payload.rundownId) {
			query += `\nWHERE rundownId = ?`
			args.push(payload.rundownId)
		}
		if (payload.segmentId) {
			query += `\nWHERE segmentId = ?`
			args.push(payload.segmentId)
		}
		if (payload.partId) {
			query += `\nWHERE partId = ?`
			args.push(payload.partId)
		}

		try {
			const stmt = db.prepare(query)

			const documents = stmt.all(...args) as unknown as DBPiece[]

			return {
				result: documents.map((d) => ({
					...JSON.parse(d.document),
					id: d.id,
					playlistId: d.playlistId,
					rundownId: d.rundownId,
					segmentId: d.segmentId,
					partId: d.partId
				}))
			}
		} catch (e) {
			console.error(e)
			return { error: e as Error }
		}
	},
	async update(payload: MutationPieceUpdate): Promise<{ result?: Piece; error?: Error }> {
		const update = {
			...payload,
			id: null,
			playlistId: null,
			rundownId: null,
			segmentId: null,
			partId: null
		}

		try {
			const stmt = db.prepare(`
				UPDATE pieces
				SET playlistId = ?, document = (SELECT json_patch(pieces.document, json(?)) FROM pieces WHERE id = ?)
				WHERE id = ?;
			`)

			const result = stmt.run(
				payload.playlistId || null,
				JSON.stringify(update),
				payload.id,
				payload.id
			)
			if (result.changes === 0) {
				throw new Error('No rows were updated')
			}

			return this.readOne(payload.id)
		} catch (e) {
			console.error(e)
			return { error: e as Error }
		}
	},
	async delete(payload: MutationPieceDelete): Promise<{ error?: Error }> {
		try {
			const stmt = db.prepare(`
				DELETE FROM pieces
				WHERE id = ?;
			`)

			stmt.run(payload.id)
			return {}
		} catch (e) {
			console.error(e)
			return { error: e as Error }
		}
	},
	async cloneFromPartToPart({
		fromPartId,
		toPartId
	}: MutationPieceCloneFromParToPart): Promise<{ result?: Piece[]; error?: Error }> {
		try {
			const { result: fromPart } = await partsMutations.readOne(fromPartId)
			const { result: toPart } = await partsMutations.readOne(toPartId)

			if (!fromPart || !toPart) {
				throw new Error('Either the source or target Part was not found')
			}

			const { result: sourcePiecesResult } = await mutations.read({ partId: fromPartId })
			const sourcePieces = Array.isArray(sourcePiecesResult)
				? sourcePiecesResult
				: sourcePiecesResult
					? [sourcePiecesResult]
					: []
			if (sourcePieces) {
				return {
					result: (
						await Promise.all(
							sourcePieces.map(async (piece) => {
								return await mutations.createPieceCopy({
									id: piece.id,
									partId: toPart.id,
									preserveName: true
								})
							})
						)
					).map((p) => {
						if (p.error) throw p.error
						return p.result as Piece
					})
				}
			} else {
				throw new Error(`Couldn't find source pieces`)
			}
		} catch (e) {
			console.error(e)
			return { error: e as Error }
		}
	}
}

export function registerPiecesHandlers(socket: Socket, _io: Server) {
	socket.on('pieces', async (action, payload, callback) => {
		switch (action) {
			case IpcOperationType.Create:
				{
					const { result, error } = await handleCreatePiece(payload)
					callback(result || error)
				}
				break
			case IpcOperationType.Copy:
				{
					const { result, error } = await handleCopyPiece(payload)
					callback(result || error)
				}
				break
			case IpcOperationType.Read:
				{
					const { result, error } = await mutations.read(payload)
					callback(result || error)
				}
				break
			case IpcOperationType.Update:
				{
					const { result, error } = await handleUpdatePiece(payload)
					callback(result || error)
				}
				break
			case IpcOperationType.Delete:
				{
					const { result, error } = await handleDeletePiece(payload)
					callback(result || error)
				}
				break
			default:
				callback(new Error(`Unknown operation type ${action}`))
		}
	})
}

async function handleCreatePiece(payload: MutationPieceCreate) {
	{
		let returnedError: unknown | Error | undefined

		const { result, error: createError } = await mutations.create(payload)

		if (createError) returnedError = createError

		if (result) {
			try {
				await sendPartUpdateToCore(result.partId)
			} catch (error) {
				console.error(error)
				returnedError = error
			}
		}

		return { result, error: returnedError }
	}
}

async function handleCopyPiece(payload: MutationPieceCopy) {
	let returnedError: unknown | Error | undefined

	const { result, error: cloneError } = await mutations.createPieceCopy(payload)

	if (cloneError) returnedError = cloneError

	if (result) {
		try {
			await sendPartUpdateToCore(result.partId)
		} catch (error) {
			console.error(error)
			returnedError = error
		}
	}

	return { result, error: returnedError }
}

async function handleUpdatePiece(payload: MutationPieceUpdate) {
	{
		let returnedError: unknown | Error | undefined

		const { result, error: updateError } = await mutations.update(payload)

		if (updateError) returnedError = updateError

		if (result) {
			try {
				await sendPartUpdateToCore(result.partId)
			} catch (error) {
				console.error(error)
				returnedError = error
			}
		}

		return { result, error: returnedError }
	}
}

async function handleDeletePiece(payload: MutationPieceDelete) {
	{
		let returnedError: unknown | Error | undefined

		const { result: document } = await mutations.read({ id: payload.id })
		const { error: deleteError } = await mutations.delete(payload)

		if (deleteError) returnedError = deleteError

		if (!deleteError && document && !Array.isArray(document)) {
			try {
				await sendPartUpdateToCore(document.partId)
			} catch (error) {
				console.error(error)
				returnedError = error
			}
		}

		return { result: returnedError === undefined ? true : undefined, error: returnedError }
	}
}

export async function handleCloneSetPiece(payload: MutationPieceCloneFromParToPart) {
	{
		let returnedError: unknown | Error | undefined

		const { result, error: cloneError } = await mutations.cloneFromPartToPart(payload)

		if (cloneError) returnedError = cloneError

		if (result) {
			try {
				await sendPartUpdateToCore(payload.toPartId)
			} catch (error) {
				console.error(error)
				returnedError = error
			}
		}

		return { result, error: returnedError }
	}
}

export async function getMutatedPiecesFromPart(partId: string): Promise<MutatedPiece[]> {
	const { result: pieces } = await mutations.read({ partId: partId })

	if (pieces && Array.isArray(pieces)) {
		return pieces.map((piece) => ({
			id: piece.id,
			name: piece.name,
			objectType: piece.pieceType,
			objectTime: piece.start,
			duration: piece.duration,
			clipName: undefined,
			attributes: {
				...piece.payload,
				adlib: piece.start === undefined || piece.start === null
			},
			position: undefined
		}))
	}

	return []
}
