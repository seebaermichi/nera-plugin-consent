import { localize, siteLang } from '@nera-static/plugin-utils/lang'
import { textOr } from '@nera-static/plugin-utils/values'
import { withBasePath } from '@nera-static/plugin-utils/urls'
import { FALLBACK_LANG, LOCALIZE_OPTIONS, builtinCategory, resolveTexts } from './texts.js'
import { CONFIG_FILE, GOOGLE_REQUIRED_SIGNALS, GOOGLE_SIGNALS } from './config.js'
import { log } from './log.js'

// Builds `app.consent` from a normalized config.
// Everything a view or the runtime needs is resolved here, at build time, per
// language: texts, category labels, service fields, URLs with `base_path`.

export const STORAGE_KEY = 'nera-consent'

const mode = (config) => {
    if (config.categories.length > 0) return 'banner'
    return config.notice ? 'notice' : 'none'
}

/**
 * The languages the views can ask for: `app.lang`, every page's `meta.lang`
 * (each trimmed, a blank one left out), every `texts` language, and always
 * `en`, sorted for a deterministic output.
 */
function collectLanguages(config, app, pagesData) {
    const languages = new Set([FALLBACK_LANG, ...Object.keys(config.texts), siteLang(app, FALLBACK_LANG)])
    for (const page of pagesData || []) {
        const lang = textOr(page?.meta?.lang)
        if (lang !== undefined) languages.add(lang)
    }
    return [...languages].sort()
}

function buildLocale(config, lang, { app, basePath }) {
    const local = (value) => localize(value, lang, LOCALIZE_OPTIONS)
    const privacyUrl = local(config.privacy_url)
    return {
        privacyUrl: withBasePath(privacyUrl, basePath),
        texts: resolveTexts(lang, { texts: config.texts, translations: app.translations }),
        categories: config.categories.map((category) => {
            const builtin = builtinCategory(category.id, lang)
            return {
                id: category.id,
                label: local(category.label) ?? builtin?.label ?? category.id,
                description: local(category.description) ?? builtin?.description ?? null,
                services: category.services.map((service) => ({
                    name: service.name,
                    provider: service.provider,
                    purpose: local(service.purpose),
                    privacyUrl: withBasePath(local(service.privacy_url), basePath),
                    cookies: service.cookies.map((cookie) => ({
                        name: cookie.name,
                        duration: local(cookie.duration),
                        purpose: local(cookie.purpose),
                    })),
                })),
            }
        }),
    }
}

/**
 * `app.consent.google`: `null` when Consent Mode is off, else the category →
 * signals map and the `default` state — every mapped signal plus the four
 * v2 ones, in gtag's order, each `denied`. Nothing is granted before the
 * visitor chooses (legal floor), so no other value can appear here.
 */
function buildGoogle(google) {
    if (!google) return null
    const mapped = new Set([...GOOGLE_REQUIRED_SIGNALS, ...Object.values(google.signals).flat()])
    const defaults = {}
    for (const signal of GOOGLE_SIGNALS) {
        if (mapped.has(signal)) defaults[signal] = 'denied'
    }
    const signals = Object.fromEntries(
        Object.entries(google.signals).map(([category, list]) => [category, [...list]]),
    )
    return { signals, defaults }
}

/**
 * @param {object} config result of `normalizeConfig`
 * @param {{ app: object, pagesData?: object[] }} data
 * @returns {object} `app.consent`
 */
export function buildAppConsent(config, { app, pagesData }) {
    const basePath = typeof app.basePath === 'string' ? app.basePath : ''
    const consentMode = mode(config)

    if (consentMode !== 'none' && config.privacy_url === null) {
        log.warn(`${CONFIG_FILE}: privacy_url is not set, the banner will not link a privacy policy`)
    }

    const languages = collectLanguages(config, app, pagesData)
    const locales = {}
    for (const lang of languages) {
        locales[lang] = buildLocale(config, lang, { app, basePath })
    }

    const scripts = []
    const hosts = []
    for (const category of config.categories) {
        for (const service of category.services) {
            for (const script of service.scripts) {
                const entry = { category: category.id, service: service.name }
                if ('src' in script) entry.src = withBasePath(script.src, basePath)
                else entry.inline = script.inline
                scripts.push({ ...entry, async: script.async, defer: script.defer, module: script.module })
            }
            for (const host of service.hosts) {
                hosts.push({ category: category.id, service: service.name, host })
            }
        }
    }

    return {
        mode: consentMode,
        revision: config.revision,
        storageKey: STORAGE_KEY,
        languages,
        locales,
        scripts,
        hosts,
        google: buildGoogle(config.google_consent_mode),
    }
}
