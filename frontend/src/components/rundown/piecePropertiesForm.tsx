import { useForm } from '@tanstack/react-form'
import { Button, ButtonGroup, Form, Modal } from 'react-bootstrap'
import type { Piece } from '~backend/background/interfaces'
import { FieldInfo } from '../form'
import { useRef, useState } from 'react'
import { MosPluginFrame } from './mosPluginFrame'
import { useMosPlugins } from './useMosPlugins'
import { useNavigate } from '@tanstack/react-router'
import { useAppDispatch, useAppSelector } from '~/store/app'
import { removePiece, updatePiece } from '~/store/pieces'
import { useToasts } from '../toasts/useToasts'

export function PiecePropertiesForm({ piece }: { piece: Piece }) {
	const dispatch = useAppDispatch()
	const toasts = useToasts()

	const manifest = useAppSelector((state) =>
		state.typeManifests.manifests?.find((p) => p.id === piece.pieceType)
	)

	const mosPlugins = useMosPlugins()
	// payload is untyped; plugin-created pieces store the MOS item XML and plugin id as strings
	const { mosItem: payloadMosItem, mosPluginId } = (piece.payload ?? {}) as {
		mosItem?: string
		mosPluginId?: string
	}
	const mosPlugin = mosPlugins.find((p) => p.id === mosPluginId)
	const [editingMos, setEditingMos] = useState(false)
	const editButtonRef = useRef<HTMLButtonElement>(null)
	const saveFailed = useRef(false) // onSubmit reports its own failure; the plugin frame needs to know
	const closeMosEditor = () => {
		setEditingMos(false)
		// The frame (and focus with it) is unmounted; give focus back once the button is rendered
		requestAnimationFrame(() => editButtonRef.current?.focus())
	}

	const form = useForm({
		defaultValues: piece,
		onSubmit: async (values) => {
			saveFailed.current = false
			try {
				await dispatch(updatePiece({ piece: values.value })).unwrap()

				// Mark as pristine
				form.reset()
			} catch (e) {
				saveFailed.current = true
				console.error(e)
				toasts.show({
					headerContent: 'Saving piece',
					bodyContent: 'Encountered an unexpected error'
				})
			}
		}
	})

	return (
		<div>
			<h2>Piece</h2>

			<Form
				onSubmit={(e) => {
					e.preventDefault()
					e.stopPropagation()
					form.handleSubmit()
				}}
			>
				<Form.Group className="mb-3">
					<Form.Text>
						Piece type: {piece.pieceType} {!piece.start && piece.start !== 0 ? '(AdLib)' : ''}
					</Form.Text>
				</Form.Group>

				<form.Field
					name="name"
					children={(field) => (
						<>
							<Form.Group className="mb-3">
								<Form.Label htmlFor={field.name}>Name:</Form.Label>
								<Form.Control
									id={field.name}
									name={field.name}
									type="text"
									value={field.state.value ?? ''}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
							</Form.Group>
							<FieldInfo field={field} />
						</>
					)}
				/>

				<form.Field
					name="start"
					children={(field) => (
						<>
							<Form.Group className="mb-3">
								<Form.Label htmlFor={field.name}>Start (seconds):</Form.Label>
								<Form.Control
									id={field.name}
									name={field.name}
									type="number"
									value={field.state.value ?? ''}
									onBlur={field.handleBlur}
									onChange={(e) => {
										const val = e.target.value
										field.handleChange(val === '' ? undefined : Number(val))
									}}
								/>
							</Form.Group>
							<FieldInfo field={field} />
						</>
					)}
				/>
				<form.Field
					name="duration"
					children={(field) => (
						<>
							<Form.Group className="mb-3">
								<Form.Label htmlFor={field.name}>Duration (seconds):</Form.Label>
								<Form.Control
									id={field.name}
									name={field.name}
									type="number"
									value={field.state.value ?? ''}
									onBlur={field.handleBlur}
									onChange={(e) => {
										const val = e.target.value
										field.handleChange(val === '' ? undefined : Number(val))
									}}
								/>
							</Form.Group>
							<FieldInfo field={field} />
						</>
					)}
				/>

				{mosPluginId && payloadMosItem && !mosPlugin && (
					<Form.Group className="mb-3">
						<Form.Text>The plugin used for this piece is no longer configured</Form.Text>
					</Form.Group>
				)}

				{mosPlugin && payloadMosItem && (
					<Form.Group className="mb-3">
						{editingMos ? (
							<form.Subscribe
								selector={(state) => state.values.payload?.mosItem}
								children={(mosItem) => (
									<MosPluginFrame
										plugin={mosPlugin}
										initialItemXml={typeof mosItem === 'string' ? mosItem : payloadMosItem}
										onItem={async (item) => {
											// Only overwrite what the item carries, so the user's own name and timing survive
											if (item.name !== undefined) form.setFieldValue('name', item.name)
											if (item.start !== undefined) form.setFieldValue('start', item.start)
											if (item.duration !== undefined) form.setFieldValue('duration', item.duration)
											form.setFieldValue('payload.mosItem', item.mosItem)
											saveFailed.current = false
											await form.handleSubmit()
											// A failed save is toasted by onSubmit; a validation failure never reaches it. Keep the frame open for both.
											if (saveFailed.current || !form.state.canSubmit)
												throw new Error('Could not save the piece. Try again.')
											closeMosEditor()
										}}
										onCancel={closeMosEditor}
									/>
								)}
							/>
						) : (
							<Button
								ref={editButtonRef}
								type="button"
								variant="outline-primary"
								onClick={() => setEditingMos(true)}
							>
								Edit in {mosPlugin.name}
							</Button>
						)}
					</Form.Group>
				)}

				{manifest?.payload?.map((fieldInfo) => {
					return (
						<form.Field
							key={`payload.${fieldInfo.id}`}
							name={`payload.${fieldInfo.id}`}
							children={(field) => (
								<>
									<Form.Group className="mb-3">
										<Form.Label htmlFor={field.name}>{fieldInfo.label}:</Form.Label>

										{fieldInfo.type === 'string' && (
											<Form.Control
												id={field.name}
												name={field.name}
												type="text"
												// eslint-disable-next-line @typescript-eslint/no-explicit-any
												value={field.state.value as any}
												onBlur={field.handleBlur}
												onChange={(e) => field.handleChange(e.target.value)}
											/>
										)}

										{fieldInfo.type === 'number' && (
											<Form.Control
												id={field.name}
												name={field.name}
												type="number"
												value={Number(field.state.value)}
												onBlur={field.handleBlur}
												onChange={(e) => field.handleChange(Number(e.target.value))}
											/>
										)}

										{fieldInfo.type === 'boolean' && (
											<Form.Switch
												id={field.name}
												name={field.name}
												type="text"
												checked={Boolean(field.state.value)}
												onBlur={field.handleBlur}
												onChange={(e) => field.handleChange(e.target.checked)}
											/>
										)}
									</Form.Group>
									<FieldInfo field={field} />
								</>
							)}
						/>
					)
				})}

				{!manifest && (
					<Form.Group className="mb-3">
						<Form.Text>Piece type not found</Form.Text>
					</Form.Group>
				)}

				<form.Subscribe
					selector={(state) => [state.canSubmit, state.isSubmitting, state.isPristine]}
					children={([canSubmit, isSubmitting, isPristine]) => (
						<div className="d-flex justify-content-between">
							<DeletePieceButton
								rundownId={piece.rundownId}
								segmentId={piece.segmentId}
								partId={piece.partId}
								pieceId={piece.id}
								pieceName={piece.name}
								disabled={!canSubmit}
							/>

							<ButtonGroup>
								<Button
									type="reset"
									onClick={() => form.reset()}
									variant="secondary"
									disabled={isSubmitting || isPristine || editingMos}
								>
									Discard
								</Button>
								<Button
									type="submit"
									disabled={!canSubmit || isPristine || editingMos}
									variant="primary"
								>
									{isSubmitting ? '...' : 'Save'}
								</Button>
							</ButtonGroup>
						</div>
					)}
				/>
			</Form>
		</div>
	)
}

function DeletePieceButton({
	rundownId,
	segmentId,
	partId,
	pieceId,
	pieceName,
	disabled
}: {
	rundownId: string
	segmentId: string
	partId: string
	pieceId: string
	pieceName: string
	disabled: boolean
}) {
	const navigate = useNavigate({
		from: '/rundown/$rundownId/segment/$segmentId/part/$partId/piece/$pieceId'
	})
	const dispatch = useAppDispatch()
	const toasts = useToasts()

	const [showDelete, setShowDelete] = useState(false)
	const handleDeleteClose = () => setShowDelete(false)

	const deleteSegment = (e: React.MouseEvent) => {
		e.preventDefault()
		e.stopPropagation()

		setShowDelete(true)
	}
	const performDeleteSegment = () => {
		// Navigate user to the list of parts
		navigate({
			to: '/rundown/$rundownId/segment/$segmentId/part/$partId',
			params: { rundownId, segmentId, partId }
		})

		// perform operation
		dispatch(removePiece({ id: pieceId })).catch((e) => {
			console.error(e)
			toasts.show({
				headerContent: 'Deleting piece',
				bodyContent: 'Encountered an unexpected error'
			})
		})
	}

	return (
		<>
			<Button onClick={deleteSegment} disabled={disabled} variant="danger">
				Delete
			</Button>

			<Modal show={showDelete} onHide={handleDeleteClose}>
				<Modal.Header closeButton>
					<Modal.Title>Delete piece</Modal.Title>
				</Modal.Header>
				<Modal.Body>Are you sure you want to delete "{pieceName}"?</Modal.Body>
				<Modal.Footer>
					<Button variant="secondary" onClick={handleDeleteClose}>
						Cancel
					</Button>
					<Button variant="danger" onClick={performDeleteSegment}>
						Delete
					</Button>
				</Modal.Footer>
			</Modal>
		</>
	)
}
