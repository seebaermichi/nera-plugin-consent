import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOADING_ATTRIBUTES } from '../src/placeholder.js'

// The README is the public spec. These tests keep it from drifting from the
// code: the theming table must list every `--nera-consent-*` property of
// assets/consent.css with its real default, and the markup contract every
// `data-consent*` attribute the views and the runtime use.

const ROOT = path.resolve(import.meta.dirname, '..')
const README = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8')
const CSS = fs.readFileSync(path.join(ROOT, 'assets/consent.css'), 'utf8')

/** The text under `heading` up to the next heading of the same or a higher level. */
function section(markdown, heading) {
    const level = heading.match(/^#+/)[0].length
    const lines = markdown.split('\n')
    const start = lines.indexOf(heading)
    if (start === -1) throw new Error(`heading not found: ${heading}`)
    const end = lines.findIndex(
        (line, index) => index > start && /^#+ /.test(line) && line.match(/^#+/)[0].length <= level,
    )
    return lines.slice(start + 1, end === -1 ? undefined : end).join('\n')
}

/** `{ name: fallback }` for every `var(--nera-consent-<name>, <fallback>)`. */
function cssDefaults(css) {
    const found = {}
    for (const [, name, fallback] of css.matchAll(/var\(--nera-consent-([a-z-]+),\s*([^()]+(?:\([^()]*\))?)\)/g)) {
        found[name] = fallback.trim()
    }
    return found
}

describe('README theming table', () => {
    const theming = section(README, '### Theming')
    const matches = theming.matchAll(/^\| `--nera-consent-([a-z-]+)` \| `([^`]+)` \|/gm)
    const rows = Object.fromEntries([...matches].map(([, name, value]) => [name, value]))
    const defaults = cssDefaults(CSS)

    it('finds the properties at all', () => {
        expect(Object.keys(defaults).length).toBeGreaterThan(10)
    })

    it.each(Object.keys(defaults))('lists --nera-consent-%s with its CSS default', (name) => {
        expect(rows[name]).toBe(defaults[name])
    })

    it('lists no property the stylesheet does not use', () => {
        expect(Object.keys(rows).sort()).toEqual(Object.keys(defaults).sort())
    })
})

describe('README markup contract', () => {
    const contract = section(README, '### Markup contract')
    const sources = ['views/banner.pug', 'views/settings.pug', 'views/notice.pug', 'views/head.pug',
        'views/embed.pug', 'assets/consent.js', 'src/placeholder.js', 'src/rewrite.js']
    const written = sources.flatMap((file) => {
        const text = fs.readFileSync(path.join(ROOT, file), 'utf8')
        return [...text.matchAll(/data-consent(?:-[a-z]+)*/g)].map(([name]) => name)
    })
    // The inert names the rewrite builds from the loading attributes.
    const inert = Object.values(LOADING_ATTRIBUTES).flat().map((name) => `data-consent-${name}`)
    const used = new Set([...written, ...inert])
    // Set by the runtime for consent.css only, documented under Usage.
    const internal = ['data-consent-reserve']

    it('finds the attributes at all', () => {
        expect(used.size).toBeGreaterThan(10)
    })

    it.each([...used].filter((name) => !internal.includes(name)))('documents %s', (name) => {
        expect(contract).toMatch(new RegExp(`\\b${name}(?![a-z-])`))
    })

    it('documents the internal attributes elsewhere in the README', () => {
        for (const name of internal) expect(README).toContain(name)
    })
})

describe('no compliance claim', () => {
    const CLAIM = new RegExp(
        '(dsgvo|gdpr|ttdsg|tdddg|eprivacy)[- ]?(konform|compliant)' +
        '|rechtssicher|abmahnsicher|fully compliant|guarantees? compliance',
        'i',
    )
    const shipped = ['README.md', 'CHANGELOG.md', 'config/consent.yaml', 'src/texts.js']

    it.each(shipped)('%s claims no compliance', (file) => {
        expect(fs.readFileSync(path.join(ROOT, file), 'utf8')).not.toMatch(CLAIM)
    })

    it('README says the texts are defaults, not legal advice', () => {
        expect(README).toContain('defaults, not legal advice')
    })
})
