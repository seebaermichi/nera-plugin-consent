import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSiteCwd } from '@nera-static/test-utils'
import { defaults, loadConfig, normalizeConfig } from '../src/config.js'
import { buildAppConsent, withBasePath } from '../src/app-consent.js'
import { getAppData } from '../index.js'

const youtube = {
    name: 'YouTube',
    provider: 'Google Ireland Limited, Dublin',
    purpose: 'Shows embedded videos.',
    privacy_url: 'https://policies.google.com/privacy',
    hosts: ['youtube.com', 'YouTube-NoCookie.com'],
}

const matomo = {
    name: 'Matomo',
    provider: 'Example GmbH, Berlin',
    purpose: { en: 'Counts visits.', de: 'Zählt Besuche.' },
    cookies: [{ name: '_pk_id', duration: '13 months' }],
    scripts: [
        { src: '/js/matomo.js', async: true },
        { inline: 'var _paq = [];' },
    ],
}

let warnSpy
const warnings = () => warnSpy.mock.calls.map(([message]) => message)

beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('normalizeConfig', () => {
    it('returns the defaults for an empty or missing config, without warnings', () => {
        expect(normalizeConfig({})).toEqual(defaults())
        expect(normalizeConfig(undefined)).toEqual(defaults())
        expect(defaults()).toEqual({
            revision: 1,
            privacy_url: null,
            notice: true,
            categories: [],
            texts: {},
            google_consent_mode: false,
        })
        expect(warnSpy).not.toHaveBeenCalled()
    })

    it('falls back per key on bad values and warns', () => {
        const config = normalizeConfig({
            revision: 0,
            privacy_url: '  ',
            notice: 'no',
            texts: 'x',
        })
        expect(config).toEqual(defaults())
        expect(warnings()).toHaveLength(4)
        expect(warnings()[0]).toMatch(/^⚠️ plugin-consent: config\/consent.yaml: invalid revision 0/)
    })

    it('accepts a valid revision, privacy_url map and notice flag', () => {
        const config = normalizeConfig({
            revision: 3,
            privacy_url: { de: '/datenschutz.html', en: '/en/privacy.html' },
            notice: false,
        })
        expect(config.revision).toBe(3)
        expect(config.privacy_url).toEqual({ de: '/datenschutz.html', en: '/en/privacy.html' })
        expect(config.notice).toBe(false)
    })

    it('reads categories with services, cookies, hosts and scripts', () => {
        const config = normalizeConfig({
            categories: [{ id: 'media', services: [youtube] }, { id: 'analytics', services: [matomo] }],
        })
        expect(warnSpy).not.toHaveBeenCalled()
        expect(config.categories.map((c) => c.id)).toEqual(['media', 'analytics'])
        expect(config.categories[0].services[0].hosts).toEqual(['youtube.com', 'youtube-nocookie.com'])
        expect(config.categories[1].services[0].scripts).toEqual([
            { src: '/js/matomo.js', async: true, defer: false, module: false },
            { inline: 'var _paq = [];', async: false, defer: false, module: false },
        ])
        expect(config.categories[1].services[0].cookies).toEqual([
            { name: '_pk_id', duration: '13 months', purpose: undefined },
        ])
    })

    it('never accepts "necessary" as a category: it is implicit and always on', () => {
        const config = normalizeConfig({
            categories: [{ id: 'necessary', services: [youtube] }],
        })
        expect(config.categories).toEqual([])
        expect(warnings().join('\n')).toMatch(/dropping category "necessary"/)
    })

    it.each(['default', 'enabled', 'checked', 'preselected'])(
        'ignores the pre-selection key %s on a category and warns',
        (key) => {
            const config = normalizeConfig({
                categories: [{ id: 'media', [key]: true, services: [youtube] }],
            })
            expect(config.categories[0]).not.toHaveProperty(key)
            expect(Object.keys(config.categories[0])).toEqual(['id', 'label', 'description', 'services'])
            expect(warnings().join('\n')).toMatch(new RegExp(`unknown key categories\\[0\\]\\."${key}"`))
        },
    )

    it.each([
        ['hide_reject_all', true],
        ['reject_all', false],
        ['buttons', ['accept_all', 'settings']],
        ['storage_key', 'x'],
        ['preselect', ['media']],
    ])('ignores the first-layer/floor key %s and changes nothing', (key, value) => {
        const config = normalizeConfig({ [key]: value })
        expect(config).toEqual(defaults())
        expect(warnings()).toEqual([
            `⚠️ plugin-consent: config/consent.yaml: ignoring unknown key "${key}"`,
        ])
    })

    it('drops invalid categories: bad id, duplicate id, no services', () => {
        const config = normalizeConfig({
            categories: [
                { id: 'Media', services: [youtube] },
                { id: 'media', services: [youtube] },
                { id: 'media', services: [youtube] },
                { id: 'empty', services: [] },
                'analytics',
            ],
        })
        expect(config.categories.map((c) => c.id)).toEqual(['media'])
        expect(warnings()).toHaveLength(4)
    })

    it('drops services missing name, provider or purpose', () => {
        const config = normalizeConfig({
            categories: [
                {
                    id: 'media',
                    services: [{ name: 'X', provider: 'Y' }, { ...youtube, purpose: { de: '' } }, youtube],
                },
            ],
        })
        expect(config.categories[0].services.map((s) => s.name)).toEqual(['YouTube'])
        expect(warnings().join('\n')).toMatch(/dropping categories\[0\]\.services\[0\], missing or invalid purpose/)
    })

    it('drops bad hosts and scripts, defaults bad script flags to false', () => {
        const config = normalizeConfig({
            categories: [
                {
                    id: 'media',
                    services: [
                        {
                            ...youtube,
                            hosts: ['https://youtube.com', 'youtube.com/embed', 'vimeo.com'],
                            scripts: [{ src: '/a.js', inline: 'x' }, {}, { src: '/b.js', defer: 'yes' }],
                        },
                    ],
                },
            ],
        })
        const [service] = config.categories[0].services
        expect(service.hosts).toEqual(['vimeo.com'])
        expect(service.scripts).toEqual([{ src: '/b.js', async: false, defer: false, module: false }])
        expect(warnings()).toHaveLength(5)
    })

    it('ignores unknown and empty text overrides, so no label can be blanked out', () => {
        const config = normalizeConfig({
            texts: { de: { reject_all: '   ', accept_all: 'Ja', hide: 'x' }, fr: 'x' },
        })
        expect(config.texts).toEqual({ de: { accept_all: 'Ja' } })
        expect(warnings()).toHaveLength(3)
    })

    it('ignores notice: false once a category exists', () => {
        const config = normalizeConfig({
            notice: false,
            categories: [{ id: 'media', services: [youtube] }],
        })
        expect(config.notice).toBe(true)
        expect(warnings().join('\n')).toMatch(/ignoring notice: false/)
    })

    it.each(['constructor', 'toString', '__proto__'])(
        'warns about the inherited key %s as unknown and keeps it out of the config',
        (key) => {
            // YAML builds a mapping with an own `__proto__` key, as JSON.parse does.
            const config = normalizeConfig(JSON.parse(`{ ${JSON.stringify(key)}: "x", "revision": 2 }`))
            expect(config).toEqual({ ...defaults(), revision: 2 })
            expect(Object.hasOwn(config, key)).toBe(false)
            expect(warnings()).toEqual([
                `⚠️ plugin-consent: config/consent.yaml: ignoring unknown key "${key}"`,
            ])
        },
    )

    it('names a bad value without a default as ignored', () => {
        expect(normalizeConfig({ privacy_url: '  ' }).privacy_url).toBeNull()
        expect(warnings()).toEqual([
            '⚠️ plugin-consent: config/consent.yaml: invalid privacy_url "  ", ignoring it',
        ])
    })

    it('uses the defaults for a non-mapping top level', () => {
        expect(normalizeConfig(['x'])).toEqual(defaults())
        expect(warnSpy).toHaveBeenCalledTimes(1)
    })
})

describe('google_consent_mode', () => {
    const ga = { name: 'Google Analytics', provider: 'Google Ireland Limited', purpose: 'Counts visits.' }
    const ads = { name: 'Google Ads', provider: 'Google Ireland Limited', purpose: 'Measures ads.' }
    const sites = {
        analytics: { id: 'analytics', services: [ga] },
        marketing: { id: 'marketing', services: [ads] },
        media: { id: 'media', services: [youtube] },
    }
    const google = (value, ids = ['analytics', 'marketing', 'media']) =>
        normalizeConfig({
            ...(value === undefined ? {} : { google_consent_mode: value }),
            categories: ids.map((id) => sites[id]),
        }).google_consent_mode
    const appGoogle = (value, ids) =>
        buildAppConsent(
            normalizeConfig({
                privacy_url: '/p.html',
                ...(value === undefined ? {} : { google_consent_mode: value }),
                categories: (ids || ['analytics', 'marketing']).map((id) => sites[id]),
            }),
            { app: { lang: 'en' }, pagesData: [] },
        ).google

    it('is off by default: no app.consent.google', () => {
        expect(google(undefined)).toBe(false)
        expect(google(null)).toBe(false)
        expect(google(false)).toBe(false)
        expect(appGoogle(undefined)).toBeNull()
        expect(warnSpy).not.toHaveBeenCalled()
    })

    it('true maps analytics and marketing, as far as they are configured', () => {
        expect(google(true)).toEqual({
            signals: {
                analytics: ['analytics_storage'],
                marketing: ['ad_storage', 'ad_user_data', 'ad_personalization'],
            },
        })
        expect(google(true, ['media', 'analytics'])).toEqual({ signals: { analytics: ['analytics_storage'] } })
        expect(google({}, ['marketing'])).toEqual({
            signals: { marketing: ['ad_storage', 'ad_user_data', 'ad_personalization'] },
        })
        expect(warnSpy).not.toHaveBeenCalled()
    })

    it('a signals map replaces the default mapping, in category order, de-duplicated', () => {
        const value = {
            signals: {
                media: 'functionality_storage',
                analytics: ['analytics_storage', 'personalization_storage', 'analytics_storage'],
            },
        }
        expect(google(value)).toEqual({
            signals: {
                analytics: ['analytics_storage', 'personalization_storage'],
                media: ['functionality_storage'],
            },
        })
        expect(warnSpy).not.toHaveBeenCalled()
    })

    it('warns about and drops unknown signals, reserved and unconfigured categories', () => {
        const value = {
            signals: {
                necessary: ['security_storage'],
                ghost: ['ad_storage'],
                analytics: ['analytics_storage', 'analytics', 42],
                marketing: ['analytics_storage', 'ad_storage'],
            },
            mode: 'advanced',
        }
        expect(google(value)).toEqual({
            signals: { analytics: ['analytics_storage'], marketing: ['ad_storage'] },
        })
        const all = warnings().join('\n')
        expect(all).toMatch(/unknown key google_consent_mode\."mode"/)
        expect(all).toMatch(/ignoring google_consent_mode\.signals\.necessary, "necessary" grants nothing/)
        expect(all).toMatch(/ignoring google_consent_mode\.signals\.ghost, there is no category "ghost"/)
        expect(all).toMatch(/unknown Consent Mode signal "analytics" in google_consent_mode\.signals\.analytics/)
        expect(all).toMatch(/unknown Consent Mode signal 42/)
        expect(all).toMatch(
            /ignoring analytics_storage in google_consent_mode\.signals\.marketing, an earlier category maps it/,
        )
        expect(warnings()).toHaveLength(6)
    })

    it.each([['yes'], [1], [['analytics']]])('a non-boolean, non-map value %j warns and is off', (value) => {
        expect(google(value)).toBe(false)
        expect(warnings().join('\n')).toMatch(/invalid google_consent_mode/)
    })

    it('a non-map signals value warns and is off', () => {
        expect(google({ signals: ['analytics_storage'] })).toBe(false)
        expect(warnings().join('\n')).toMatch(/invalid google_consent_mode\.signals/)
    })

    it.each([
        ['notice mode (no categories)', true, []],
        ['no mapped category', true, ['media']],
        ['a map with nothing valid', { signals: { analytics: ['x'] } }, ['analytics']],
    ])('is off with a warning in %s', (_, value, ids) => {
        expect(google(value, ids)).toBe(false)
        expect(warnings().join('\n')).toMatch(/google_consent_mode is off, no configured category maps/)
    })

    it('app.consent.google: the map and a default that denies every mapped and v2 signal', () => {
        expect(appGoogle(true, ['analytics'])).toEqual({
            signals: { analytics: ['analytics_storage'] },
            defaults: {
                ad_storage: 'denied',
                ad_user_data: 'denied',
                ad_personalization: 'denied',
                analytics_storage: 'denied',
            },
        })
        const custom = appGoogle({
            signals: { analytics: ['analytics_storage', 'security_storage'], marketing: ['functionality_storage'] },
        })
        expect(Object.keys(custom.defaults)).toEqual([
            'ad_storage',
            'ad_user_data',
            'ad_personalization',
            'analytics_storage',
            'functionality_storage',
            'security_storage',
        ])
        expect(new Set(Object.values(custom.defaults))).toEqual(new Set(['denied']))
    })
})

describe('buildAppConsent', () => {
    const build = (raw, app = { lang: 'en' }, pagesData = []) =>
        buildAppConsent(normalizeConfig(raw), { app, pagesData })

    it('is banner mode with categories, notice without, none with notice: false', () => {
        expect(build({ categories: [{ id: 'media', services: [youtube] }] }).mode).toBe('banner')
        expect(build({}).mode).toBe('notice')
        expect(build({ notice: false }).mode).toBe('none')
    })

    it('warns about a missing privacy_url unless there is no UI at all', () => {
        build({})
        expect(warnings().join('\n')).toMatch(/privacy_url is not set/)
        warnSpy.mockClear()
        build({ notice: false })
        expect(warnSpy).not.toHaveBeenCalled()
    })

    it('carries revision, storage key, scripts and hosts in document order', () => {
        const consent = build({
            revision: 2,
            privacy_url: '/privacy.html',
            categories: [{ id: 'media', services: [youtube] }, { id: 'analytics', services: [matomo] }],
        })
        expect(consent.revision).toBe(2)
        expect(consent.storageKey).toBe('nera-consent')
        expect(consent.scripts).toEqual([
            { category: 'analytics', service: 'Matomo', src: '/js/matomo.js', async: true, defer: false, module: false },
            { category: 'analytics', service: 'Matomo', inline: 'var _paq = [];', async: false, defer: false, module: false },
        ])
        expect(consent.hosts).toEqual([
            { category: 'media', service: 'YouTube', host: 'youtube.com' },
            { category: 'media', service: 'YouTube', host: 'youtube-nocookie.com' },
        ])
    })

    it('collects languages from app.lang, meta.lang and texts, always with en, sorted', () => {
        const consent = build(
            { privacy_url: '/p.html', texts: { fr: { accept_all: 'Tout accepter' } } },
            { lang: 'de' },
            [{ meta: { lang: 'es' } }, { meta: {} }, { meta: { lang: 'de' } }],
        )
        expect(consent.languages).toEqual(['de', 'en', 'es', 'fr'])
        expect(Object.keys(consent.locales)).toEqual(['de', 'en', 'es', 'fr'])
    })

    it('localizes categories and services per language', () => {
        const consent = build(
            {
                privacy_url: { de: '/datenschutz.html', en: '/en/privacy.html' },
                categories: [
                    { id: 'analytics', services: [matomo] },
                    { id: 'video-x', label: { de: 'Videos' }, services: [youtube] },
                ],
            },
            { lang: 'de' },
        )
        const de = consent.locales.de
        expect(de.privacyUrl).toBe('/datenschutz.html')
        expect(de.categories[0]).toMatchObject({ id: 'analytics', label: 'Statistik' })
        expect(de.categories[0].services[0]).toEqual({
            name: 'Matomo',
            provider: 'Example GmbH, Berlin',
            purpose: 'Zählt Besuche.',
            privacyUrl: null,
            cookies: [{ name: '_pk_id', duration: '13 months', purpose: null }],
        })
        expect(de.categories[1]).toMatchObject({ label: 'Videos', description: null })
        expect(consent.locales.en.privacyUrl).toBe('/en/privacy.html')
        expect(consent.locales.en.categories[0].label).toBe('Statistics')
        // a map without the language or en → its first value
        expect(consent.locales.en.categories[1].label).toBe('Videos')
    })

    it('prefixes base_path on root-absolute URLs only, once', () => {
        const consent = build(
            {
                privacy_url: '/privacy.html',
                categories: [
                    {
                        id: 'analytics',
                        services: [{ ...matomo, privacy_url: '/sub/terms.html', scripts: [{ src: '/js/a.js' }, { src: 'https://cdn.example.com/b.js' }, { src: '//cdn.example.com/c.js' }] }],
                    },
                ],
            },
            { lang: 'en', basePath: '/sub' },
        )
        expect(consent.locales.en.privacyUrl).toBe('/sub/privacy.html')
        expect(consent.locales.en.categories[0].services[0].privacyUrl).toBe('/sub/terms.html')
        expect(consent.scripts.map((s) => s.src)).toEqual([
            '/sub/js/a.js',
            'https://cdn.example.com/b.js',
            '//cdn.example.com/c.js',
        ])
    })

    it('withBasePath leaves relative URLs and an empty base path alone', () => {
        expect(withBasePath('privacy.html', '/sub')).toBe('privacy.html')
        expect(withBasePath('/sub', '/sub')).toBe('/sub')
        expect(withBasePath('/privacy.html', '')).toBe('/privacy.html')
        expect(withBasePath(null, '/sub')).toBe(null)
    })
})

describe('loadConfig and getAppData', () => {
    let dir

    beforeEach(() => {
        dir = useSiteCwd()
    })

    const writeConfig = (folder, content) => {
        fs.mkdirSync(path.join(dir, folder), { recursive: true })
        fs.writeFileSync(path.join(dir, folder, 'consent.yaml'), content)
    }

    it('a missing file yields notice mode', () => {
        expect(loadConfig()).toEqual(defaults())
        const app = getAppData({ app: { lang: 'en' }, pagesData: [] })
        expect(app.consent.mode).toBe('notice')
        expect(app.consent.scripts).toEqual([])
    })

    it('reads the site config, honouring app.folders.config', () => {
        writeConfig('settings', 'revision: 4\ncategories:\n    - id: media\n      services:\n          - name: YouTube\n            provider: Google\n            purpose: Videos\n            hosts: [youtube.com]\n')
        const app = getAppData({
            app: { lang: 'en', folders: { config: './settings' } },
            pagesData: [],
        })
        expect(app.consent.mode).toBe('banner')
        expect(app.consent.revision).toBe(4)
        expect(app.consent.hosts).toEqual([{ category: 'media', service: 'YouTube', host: 'youtube.com' }])
    })

    it('getAppData keeps every existing app key and returns a new object', () => {
        writeConfig('config', 'privacy_url: /p.html\n')
        const app = { lang: 'en', title: 'Site', translations: { en: {} }, nested: { a: 1 } }
        const result = getAppData({ app, pagesData: [] })
        expect(result).not.toBe(app)
        expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
        const { consent, ...rest } = result
        expect(rest).toEqual(app)
        expect(consent.mode).toBe('notice')
        expect(app).not.toHaveProperty('consent')
    })
})
