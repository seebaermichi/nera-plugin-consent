import fs from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSiteCwd } from '@nera-static/test-utils'
import * as plugin from '../index.js'
import { buildAppConsent } from '../src/app-consent.js'
import { normalizeConfig } from '../src/config.js'

const TOO_OLD_CORE = {
    'package.json': '{}',
    'node_modules/@nera-static/core/package.json': '{"name":"@nera-static/core","version":"4.12.0"}',
}

let warn

beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('plugin exports', () => {
    it('exports exactly the three hooks', () => {
        expect(Object.keys(plugin).sort()).toEqual(['getAppData', 'getAssets', 'getMetaData'])
        for (const hook of Object.values(plugin)) expect(typeof hook).toBe('function')
    })

    it('returns the shapes core expects', () => {
        useSiteCwd()
        const app = { lang: 'en', title: 'Site' }
        const pagesData = [{ content: '<p>Hi</p>', meta: {} }]

        const appResult = plugin.getAppData({ app, pagesData })
        expect(appResult).toMatchObject(app)
        expect(appResult).not.toBe(app)
        expect(appResult.consent.mode).toBe('notice')
        const metaResult = plugin.getMetaData({ app: appResult, pagesData })
        expect(Array.isArray(metaResult)).toBe(true)
        expect(metaResult[0]).toBe(pagesData[0])
        const assets = plugin.getAssets({ app: appResult, pagesData })
        expect(assets.map(({ to }) => to)).toEqual(['_nera/consent.js', '_nera/consent.css'])
        for (const { from } of assets) expect(fs.existsSync(from)).toBe(true)
    })

    it('every hook runs without arguments', () => {
        useSiteCwd()
        expect(plugin.getAppData().consent.mode).toBe('notice')
        expect(plugin.getMetaData()).toEqual([])
        expect(plugin.getAssets()).toHaveLength(2)
    })
})

describe('core version guard', () => {
    it('getAppData throws when the site runs a core without getAssets', () => {
        useSiteCwd(TOO_OLD_CORE)
        expect(() => plugin.getAppData({ app: { lang: 'en' }, pagesData: [] })).toThrow(
            new RegExp(
                '^plugin-consent: @nera-static/core 4\\.12\\.0 is too old; it needs >= 4\\.13\\.0 ' +
                    '\\(the getAssets hook, which ships the consent runtime\\)\\. Update with `npm update @nera-static/nera`',
            ),
        )
    })

    it('passes the old core when the site has no consent UI (notice: false, no categories)', () => {
        useSiteCwd({ ...TOO_OLD_CORE, 'config/consent.yaml': 'notice: false\n' })
        expect(plugin.getAppData({ app: { lang: 'en' }, pagesData: [] }).consent.mode).toBe('none')
    })

    it('getMetaData leaves the guard to getAppData and warns nothing on its own', () => {
        useSiteCwd(TOO_OLD_CORE)
        const pagesData = [{ content: '<p>x</p>', meta: {} }]
        const app = { lang: 'en', consent: { mode: 'banner', hosts: [], locales: { en: {} } } }
        expect(plugin.getMetaData({ app, pagesData })[0]).toBe(pagesData[0])
        expect(warn).not.toHaveBeenCalled()
    })

    it('getMetaData writes the placeholder in the trimmed page language', () => {
        const config = { categories: [{ id: 'media', services: [{ name: 'YouTube', provider: 'Google', purpose: 'Videos.', hosts: ['youtube.com'] }] }] }
        const app = { lang: 'en' }
        const pagesData = [{ content: '<iframe src="https://www.youtube.com/embed/a"></iframe>', meta: { lang: 'de ' } }]
        const consent = buildAppConsent(normalizeConfig(config), { app, pagesData })
        const [page] = plugin.getMetaData({ app: { ...app, consent }, pagesData })
        expect(page.content).toContain('>YouTube laden</button>')
    })
})
