/** Fields absent from the item are undefined, so an edit keeps the piece's own values */
export interface MosItemFields {
	name?: string
	start?: number // seconds
	duration?: number // seconds
	mosItem: string // the original <item> XML
}

/** MOS item times are in time-base units (frames unless the item says otherwise). Converts to seconds; undefined if absent, throws if not a plain non-negative number. */
function toSeconds(units: string | undefined, unitsPerSecond: number): number | undefined {
	if (units === undefined || units.trim() === '') return undefined
	// Number() alone would accept negatives, hex and exponents from an untrusted plugin
	if (!/^\s*\d+(\.\d+)?\s*$/.test(units)) throw new Error(`Invalid MOS time value: ${units}`)
	return Number(units) / unitsPerSecond
}

/** Text of a direct child element of `parent` (not nested ones), or undefined if there is none */
function childText(parent: Element, name: string): string | undefined {
	return Array.from(parent.children).find((c) => c.tagName === name)?.textContent ?? undefined
}

/** Parses XML with the browser parser. Throws on invalid XML (DOMParser reports errors as a <parsererror> element instead). */
export function parseXml(xml: string): Document {
	const doc = new DOMParser().parseFromString(xml, 'application/xml')
	const error = doc.getElementsByTagName('parsererror')[0]
	if (error) throw new Error(`Invalid XML: ${error.textContent?.trim()}`)
	return doc
}

/** Reads the first <item> in a parsed document: a bare item or any message containing one. Throws if there is none. */
export function readMosItem(doc: Document, frameRate: number): MosItemFields {
	const item = doc.getElementsByTagName('item')[0]
	if (!item) throw new Error('No <item> element found in MOS message')

	const field = (name: string) => childText(item, name)
	// objTB (units per second) on the item or its mosObj, if any, overrides the frame rate
	const mosObj = Array.from(item.children).find((c) => c.tagName === 'mosObj')
	const timeBase = Number(field('objTB') ?? (mosObj && childText(mosObj, 'objTB')))
	const unitsPerSecond = timeBase > 0 ? timeBase : frameRate

	return {
		name: field('itemSlug')?.trim() || undefined,
		start: toSeconds(field('itemEdStart'), unitsPerSecond),
		duration: toSeconds(field('itemEdDur'), unitsPerSecond),
		mosItem: new XMLSerializer().serializeToString(item)
	}
}
