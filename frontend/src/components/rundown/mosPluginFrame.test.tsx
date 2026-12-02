import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MosPluginFrame } from './mosPluginFrame'

vi.mock('~/store/app', () => ({ useAppSelector: () => 25 }))
vi.mock('~/store/connectionStatus', () => ({ selectFrameRate: () => 25 }))

// React only batches act() updates when this flag is set
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const origin = 'https://plugin.example.com'
const plugin = { id: 'p', name: 'Plugin', url: `${origin}/`, pieceType: 'gfx' }
const ITEM = '<mos><ncsItem><item><itemSlug>a</itemSlug></item></ncsItem></mos>'
const CLOSE = '<mos><ncsReqAppClose/></mos>'
const REQ_INFO = '<mos><ncsReqAppInfo/></mos>'

let container: HTMLDivElement
let root: Root
let sent: string[]

async function render(onItem: () => Promise<void>, onCancel = vi.fn(), initialItemXml?: string) {
	container = document.createElement('div')
	document.body.appendChild(container)
	root = createRoot(container)
	await act(async () =>
		root.render(
			<MosPluginFrame
				plugin={plugin}
				initialItemXml={initialItemXml}
				onItem={onItem}
				onCancel={onCancel}
			/>
		)
	)
	const frameWindow = container.querySelector('iframe')!.contentWindow!
	sent = []
	frameWindow.postMessage = ((xml: string) => sent.push(xml)) as typeof frameWindow.postMessage
	const post = (data: string, source: MessageEventSource | null = frameWindow, from = origin) =>
		act(async () => {
			window.dispatchEvent(new MessageEvent('message', { data, origin: from, source }))
		})
	return { post, onCancel }
}

const pending = () => {
	let resolve!: () => void
	const promise = new Promise<void>((r) => (resolve = r))
	return { promise, resolve }
}

beforeEach(() => vi.useRealTimers())
afterEach(() => {
	act(() => root.unmount())
	container.remove()
})

describe('MosPluginFrame', () => {
	it('ignores messages from other windows', async () => {
		const onItem = vi.fn(async () => {})
		const { post } = await render(onItem)
		await post(ITEM, window)
		expect(onItem).not.toHaveBeenCalled()
		expect(sent).toEqual([])
	})

	it('refuses a second item while the first is saving', async () => {
		const save = pending()
		const onItem = vi.fn(() => save.promise)
		const { post } = await render(onItem)
		await post(ITEM)
		await post(ITEM)
		expect(onItem).toHaveBeenCalledTimes(1)
		expect(sent[1]).toContain('<status>ERROR</status>')
		await act(async () => save.resolve())
	})

	it('refuses close while saving, and closes when idle', async () => {
		const save = pending()
		const { post, onCancel } = await render(() => save.promise)
		await post(ITEM)
		await post(CLOSE)
		expect(onCancel).not.toHaveBeenCalled()
		expect(sent[1]).toContain('<status>ERROR</status>')
		await act(async () => save.resolve())
		await post(CLOSE)
		expect(onCancel).toHaveBeenCalledTimes(1)
	})

	it('shows the error when the save fails', async () => {
		const { post } = await render(() => Promise.reject(new Error('db down')))
		await post(ITEM)
		expect(container.querySelector('.alert-danger')?.textContent).toContain('db down')
	})

	it('ignores a message from our frame at another origin (a redirect)', async () => {
		const onItem = vi.fn(async () => {})
		const { post } = await render(onItem)
		vi.spyOn(console, 'warn').mockImplementation(() => {})
		await post(ITEM, undefined, 'https://elsewhere.example.com')
		expect(onItem).not.toHaveBeenCalled()
		expect(sent).toEqual([])
	})

	it('answers the info request with the stored item in EDIT mode', async () => {
		const { post } = await render(vi.fn(), vi.fn(), '<item><itemSlug>stored</itemSlug></item>')
		await post(REQ_INFO)
		expect(sent[0]).toContain('<runContext>EDIT</runContext>')
		expect(sent[0]).toContain('<itemSlug>stored</itemSlug>')
	})

	it('shows an error and sends nothing when the stored item is unusable', async () => {
		const { post } = await render(vi.fn(), vi.fn(), '<notItem/>')
		await post(REQ_INFO)
		expect(sent).toEqual([])
		expect(container.querySelector('.alert-danger')?.textContent).toContain('stored item')
	})

	it('counts any plugin message as a response, not only the info request', async () => {
		const { post } = await render(async () => {})
		await post(ITEM)
		expect(container.textContent).not.toContain('Waiting for')
	})

	it('warns when the plugin never responds, and Retry waits again', async () => {
		vi.useFakeTimers()
		await render(async () => {})
		await act(async () => vi.advanceTimersByTime(10_000))
		expect(container.textContent).toContain('did not respond')
		const retry = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!
		await act(async () => retry.click())
		expect(container.textContent).toContain('Waiting for')
	})
})
