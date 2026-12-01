import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrast } from '@nera-static/test-utils'

// The default colours are the fallbacks of the `--nera-consent-*` properties
// in assets/consent.css. Each property must use one fallback everywhere, and
// every text/background pair must reach WCAG 1.4.3's 4.5:1 (1.4.11's 3:1 for
// the focus ring and borders).

const ROOT = path.resolve(import.meta.dirname, '..')
const CSS = fs.readFileSync(path.join(ROOT, 'assets/consent.css'), 'utf8')

/** `{ name: [fallback, …] }` for every `var(--nera-consent-<name>, <fallback>)`. */
function fallbacks(css) {
    const found = {}
    for (const [, name, fallback] of css.matchAll(/var\(--nera-consent-([a-z-]+),\s*([^()]+(?:\([^()]*\))?)\)/g)) {
        if (!found[name]) found[name] = new Set()
        found[name].add(fallback.trim())
    }
    return found
}

/** `#rgb` written out as `#rrggbb`; anything else unchanged. */
function longHex(value) {
    return /^#[0-9a-f]{3}$/i.test(value) ? `#${[...value.slice(1)].map((digit) => digit + digit).join('')}` : value
}

// The stylesheet writes short hex where it can (`#fff`); test-utils'
// `contrast` takes `#rrggbb` only.
const DEFAULTS = Object.fromEntries(
    Object.entries(fallbacks(CSS)).map(([name, values]) => [name, longHex([...values][0])]),
)

const TEXT_PAIRS = [
    ['fg', 'bg'],
    ['link', 'bg'],
    ['button-fg', 'button-bg'],
    ['placeholder-fg', 'placeholder-bg'],
    ['placeholder-link', 'placeholder-bg'],
]

const NON_TEXT_PAIRS = [
    ['focus', 'bg'],
    ['focus', 'placeholder-bg'],
    ['border', 'bg'],
    ['button-bg', 'bg'],
    ['button-bg', 'placeholder-bg'],
]

describe('assets/consent.css', () => {
    it('gives every custom property one fallback', () => {
        for (const [name, values] of Object.entries(fallbacks(CSS))) {
            expect([name, values.size]).toEqual([name, 1])
        }
    })

    it.each(TEXT_PAIRS)('text %s on %s reaches 4.5:1', (fg, bg) => {
        expect(DEFAULTS[fg]).toMatch(/^#[0-9a-f]{6}$/)
        expect(DEFAULTS[bg]).toMatch(/^#[0-9a-f]{6}$/)
        expect(contrast(DEFAULTS[fg], DEFAULTS[bg])).toBeGreaterThanOrEqual(4.5)
    })

    it.each(NON_TEXT_PAIRS)('%s against %s reaches 3:1', (fg, bg) => {
        expect(contrast(DEFAULTS[fg], DEFAULTS[bg])).toBeGreaterThanOrEqual(3)
    })

    it('styles the three first-layer buttons alike: one class, no modifier (D6)', () => {
        expect(CSS).toMatch(/\.nera-consent__button\b/)
        expect(CSS).not.toMatch(/\.nera-consent__button--/)
        expect(Object.keys(DEFAULTS).filter((name) => /accept|reject/.test(name))).toEqual([])
    })

    it('turns the reserved height into body padding and scroll padding (WCAG 2.4.11)', () => {
        expect(CSS).toMatch(
            /html\[data-consent-reserve\] \{\s*scroll-padding-bottom: var\(--nera-consent-banner-height, 0\);/,
        )
        expect(CSS).toMatch(
            /html\[data-consent-reserve\] body \{\s*padding-bottom: var\(--nera-consent-banner-height, 0\);/,
        )
    })

    it('lets the hidden attribute win over author display rules', () => {
        expect(CSS).toMatch(/\.nera-consent\[hidden\][^{]*\{\s*display: none !important;/)
    })
})

describe('assets/consent.js', () => {
    it('uses the storage key app.consent documents', async () => {
        const { STORAGE_KEY } = await import('../src/app-consent.js')
        expect(fs.readFileSync(path.join(ROOT, 'assets/consent.js'), 'utf8')).toContain(`const STORAGE_KEY = '${STORAGE_KEY}'`)
    })
})
