import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Spinner } from 'react-bootstrap'
import type { MosPluginConfig } from '~backend/background/interfaces'
import { useAppSelector } from '~/store/app'
import { selectFrameRate } from '~/store/connectionStatus'
import type { MosItemFields } from '~/lib/mosItem'
import {
	buildAck,
	buildAppInfo,
	readPluginMessage,
	type PluginEvent
} from '~/lib/mosPluginMessages'

const READY_TIMEOUT_MS = 10_000

export function MosPluginFrame(props: {
	// Must have a valid http(s) URL: use plugins from useMosPlugins, which filters the rest out
	plugin: MosPluginConfig
	initialItemXml?: string // present means EDIT, absent means CREATE
	// Called when the plugin sends an item (its own save). Items, close requests and Cancel are refused until a returned promise settles, so it must settle (e.g. time out); a throw is shown to the user.
	onItem: (item: MosItemFields) => void | Promise<void>
	onCancel: () => void
	workingLabel?: string // status text while onItem runs
}) {
	const { plugin, initialItemXml, onItem, onCancel, workingLabel = 'Saving...' } = props
	const frameRate = useAppSelector(selectFrameRate)
	// Needed to check who sent a message and to postMessage into the frame
	const iframeRef = useRef<HTMLIFrameElement>(null)
	const [ready, setReady] = useState(false) // plugin has sent appInfoRequest
	const [timedOutAttempt, setTimedOutAttempt] = useState<number>() // attempt that never became ready
	const [busy, setBusy] = useState(false) // onItem is running (for display)
	const busyRef = useRef(false) // same, but readable between renders: two items can arrive before one
	const [attempt, setAttempt] = useState(0) // changing this remounts the iframe (Retry)
	const focusedAttempt = useRef<number>(undefined) // focus the plugin once per attempt, not on its own navigations
	const [error, setError] = useState<string>() // last item/message failure, cleared on next item
	const timedOut = timedOutAttempt === attempt

	const url = new URL(plugin.url)
	const pluginOrigin = url.origin
	// The plugin posts its messages to this origin, so it must be ours
	url.searchParams.set('origin', window.location.origin)
	const src = url.toString()

	const send = useCallback(
		(xml: string) => iframeRef.current?.contentWindow?.postMessage(xml, pluginOrigin),
		[pluginOrigin]
	)

	useEffect(() => {
		const listener = (event: MessageEvent) => {
			/**
			 * Other windows can post messages to us; source identifies our iframe,
			 * and the origin check (in readPluginMessage) rejects a frame that navigated elsewhere.
			 */
			if (event.source !== iframeRef.current?.contentWindow) return
			// Usually the plugin URL redirected; its messages are dropped, so say why
			if (event.origin !== pluginOrigin)
				console.warn(
					`Ignoring message from ${event.origin}: ${plugin.name} is configured for ${pluginOrigin}`
				)

			// Only a problem with the plugin's message is reported back to the plugin as ERROR
			let msg: PluginEvent | undefined = undefined
			try {
				msg = readPluginMessage(event, pluginOrigin, frameRate)
			} catch (e) {
				console.error(e)
				const reason = e instanceof Error ? e.message : String(e)
				send(buildAck('ERROR', reason))
				setError(`Received an invalid message from ${plugin.name}: ${reason}`)
				return
			}
			if (!msg) return
			// Some plugins send an item without asking for app info first
			setReady(true)

			if (msg.type === 'appInfoRequest') {
				try {
					send(buildAppInfo(initialItemXml))
				} catch (e) {
					// The stored item is unusable; the plugin gets no reply rather than a wrong one
					setError(
						`Could not send the stored item to ${plugin.name}: ${e instanceof Error ? e.message : String(e)}`
					)
				}
			} else if (msg.type === 'item') {
				// A busy refusal is a real refusal; a failure in onItem is shown here and the item stays acknowledged
				if (busyRef.current) {
					send(buildAck('ERROR', 'Busy saving the previous item'))
					return
				}
				send(buildAck('ACK'))
				busyRef.current = true
				setError(undefined)
				setBusy(true)
				Promise.resolve()
					.then(() => onItem(msg.item))
					.catch((e) => {
						console.error(e)
						setError(
							`Could not use the item from ${plugin.name}: ${e instanceof Error ? e.message : String(e)}`
						)
					})
					.finally(() => {
						busyRef.current = false
						setBusy(false)
					})
			} else if (msg.type === 'close') {
				// Closing mid-save would unmount the frame and hide a failed save
				if (busyRef.current) {
					send(buildAck('ERROR', 'Busy saving the item'))
					return
				}
				send(buildAck('ACK'))
				onCancel()
			}
		}
		window.addEventListener('message', listener)
		return () => window.removeEventListener('message', listener)
	}, [pluginOrigin, send, plugin.name, onItem, onCancel, initialItemXml, frameRate])

	// Show a warning if the plugin never says hello
	useEffect(() => {
		if (ready) return
		const timer = setTimeout(() => setTimedOutAttempt(attempt), READY_TIMEOUT_MS)
		return () => clearTimeout(timer)
	}, [attempt, ready])

	const retry = () => {
		setReady(false)
		setAttempt((a) => a + 1)
	}

	return (
		<>
			{!ready &&
				(timedOut ? (
					<Alert variant="warning">
						{plugin.name} did not respond. It may be unreachable, it may block embedding
						(frame-ancestors / X-Frame-Options), or its URL may redirect to another address. Check
						the URL in Settings; use the final address after any redirect.
						<div className="text-break">URL: {plugin.url}</div>
						<div className="d-flex gap-2 mt-2">
							<Button type="button" variant="outline-secondary" onClick={retry}>
								Retry
							</Button>
							<Button
								as="a"
								variant="outline-secondary"
								href={plugin.url}
								target="_blank"
								rel="noopener noreferrer"
							>
								Open in new tab
							</Button>
						</div>
					</Alert>
				) : (
					<div role="status" className="d-flex align-items-center gap-2 mb-2">
						<Spinner size="sm" aria-hidden="true" /> Waiting for {plugin.name}...
					</div>
				))}
			<iframe
				key={attempt}
				ref={iframeRef}
				src={src}
				title={plugin.name}
				// No top-level navigation: a plugin must not be able to take over the editor window
				sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
				onLoad={(e) => {
					if (focusedAttempt.current === attempt) return
					focusedAttempt.current = attempt
					e.currentTarget.focus()
				}}
				// Capped so the Save/Cancel buttons below stay on screen
				style={{ width: '100%', height: '60vh', maxHeight: 'calc(100vh - 220px)', border: 0 }}
			/>
			{error && (
				<Alert variant="danger" className="mt-2 mb-0" role="alert">
					{error}
				</Alert>
			)}
			<div className="d-flex justify-content-end gap-2 mt-2">
				{busy && (
					<div role="status" className="d-flex align-items-center gap-2 me-auto">
						<Spinner size="sm" aria-hidden="true" /> {workingLabel}
					</div>
				)}
				<Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
					Cancel
				</Button>
			</div>
		</>
	)
}
