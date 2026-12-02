import { parseXml, readMosItem, type MosItemFields } from './mosItem'

export type PluginEvent =
	| { type: 'appInfoRequest' } // plugin sent ncsReqAppInfo: reply with buildAppInfo()
	| { type: 'item'; item: MosItemFields } // plugin sent ncsItem: reply with buildAck(), offer item to the user
	| { type: 'close' } // ncsReqAppClose: reply with buildAck('ACK')

/**
 * Turns a postMessage from the plugin iframe into an event for the app.
 * Returns undefined for messages we do not handle: other origins, non-string or non-MOS data, unknown names.
 * Throws on a malformed MOS message: the caller reports it (and may reply with buildAck('ERROR')).
 * Message names follow the MOS plugin section; NCS (the newsroom system) is this app.
 * @param frameRate frames per second; item times in MOS messages are in frames
 */
export function readPluginMessage(
	event: { origin: string; data: unknown },
	allowedOrigin: string,
	frameRate: number
): PluginEvent | undefined {
	if (event.origin !== allowedOrigin || typeof event.data !== 'string') return undefined

	let doc: Document
	try {
		doc = parseXml(event.data)
	} catch (e) {
		// Plugins and their libraries may post other strings (e.g. JSON); only a broken MOS message is an error
		if (event.data.includes('<mos')) throw e
		return undefined
	}
	// The message name is a child of <mos>, not always the first
	if (doc.documentElement.tagName !== 'mos') return undefined

	for (const child of doc.documentElement.children) {
		switch (child.tagName) {
			case 'ncsReqAppInfo':
				return { type: 'appInfoRequest' }
			case 'ncsItem':
				return { type: 'item', item: readMosItem(doc, frameRate) }
			case 'ncsReqAppClose':
				return { type: 'close' }
		}
	}
	return undefined
}

const escapeXml = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * ncsAppInfo: CREATE, or EDIT with the current item XML.
 * The stored item is re-parsed so a hand-edited payload can't inject elements; throws if it is not one <item>.
 * The plugin draws itself inside our iframe, so UImetric is all zeros with mode CONTAINED.
 * canClose TRUE lets the plugin ask us to close it (ncsReqAppClose).
 */
export function buildAppInfo(item?: string): string {
	let itemXml = ''
	if (item !== undefined) {
		const root = parseXml(item).documentElement
		if (root.tagName !== 'item') throw new Error('The stored MOS item is not an <item> element')
		itemXml = new XMLSerializer().serializeToString(root)
	}
	return (
		'<mos><ncsAppInfo>' +
		itemXml +
		'<ncsInformation>' +
		'<userID>sofie-rundown-editor</userID>' +
		`<runContext>${item ? 'EDIT' : 'CREATE'}</runContext>` +
		'<software><manufacturer>SuperFly.tv</manufacturer><product>Sofie Rundown Editor</product><version>1</version></software>' +
		'<UImetric num="0"><startx>0</startx><starty>0</starty><endx>0</endx><endy>0</endy><mode>CONTAINED</mode><canClose>TRUE</canClose></UImetric>' +
		'</ncsInformation></ncsAppInfo></mos>'
	)
}

/** ncsAck: reply to the plugin. ERROR (with a description) tells it we could not use its message. */
export function buildAck(status: 'ACK' | 'ERROR', description?: string): string {
	const desc =
		description === undefined
			? ''
			: `<statusDescription>${escapeXml(description)}</statusDescription>`
	return `<mos><ncsAck><status>${status}</status>${desc}</ncsAck></mos>`
}
