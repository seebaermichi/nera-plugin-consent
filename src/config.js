import { createConfigReader, loadPluginConfig } from '@nera-static/plugin-utils/config'
import { isPlainObject, isText } from '@nera-static/plugin-utils/values'
import { log } from './log.js'
import { TEXT_KEYS } from './texts.js'

// `config/consent.yaml` is optional and every key has a fallback. The shared
// reader of @nera-static/plugin-utils/config merges it over `defaults()` key
// by key; a missing file yields `{}`, which is a valid site: no categories →
// notice mode. A bad value warns and falls back (or the entry is dropped); it
// never fails the build.
//
// The legal floor shapes what is NOT read here: there is no key that
// pre-selects a category, lists or switches off `necessary`, or touches the
// first layer's buttons. Such keys are unknown keys — warned about, ignored.

/** The config file's name in the site's config folder, without `.yaml`. */
export const CONFIG_NAME = 'consent'

/** The config file as the site owner knows it, the prefix of every config warning. */
export const CONFIG_FILE = `config/${CONFIG_NAME}.yaml`

export const RESERVED_CATEGORY = 'necessary'
const CATEGORY_ID = /^[a-z][a-z0-9-]*$/
// A bare host name: labels of letters, digits and hyphens, dot-separated.
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/
const SCRIPT_FLAGS = ['async', 'defer', 'module']

// Google Consent Mode v2. The signal names gtag.js knows, in Google's
// documented order; the first four are the ones Consent Mode v2 requires, so
// the `default` call always lists them.
export const GOOGLE_SIGNALS = [
    'ad_storage',
    'ad_user_data',
    'ad_personalization',
    'analytics_storage',
    'functionality_storage',
    'personalization_storage',
    'security_storage',
]
export const GOOGLE_REQUIRED_SIGNALS = GOOGLE_SIGNALS.slice(0, 4)
// `google_consent_mode: true` maps these categories, as far as the site
// configures them.
export const GOOGLE_DEFAULT_MAPPING = {
    analytics: ['analytics_storage'],
    marketing: ['ad_storage', 'ad_user_data', 'ad_personalization'],
}

const DEFAULTS = {
    revision: 1,
    privacy_url: null,
    notice: true,
    categories: [],
    texts: {},
    google_consent_mode: false,
}

/** A fresh copy of the full default config. */
export function defaults() {
    return reader.defaults()
}

/**
 * A localisable value is non-blank text or a non-empty map of language →
 * non-blank text. Returns the value, or `undefined` when it is not one.
 */
function readLocalisable(value) {
    if (isText(value)) return value
    if (!isPlainObject(value)) return undefined
    const entries = Object.entries(value)
    if (entries.length === 0 || !entries.every(([, text]) => isText(text))) return undefined
    return { ...value }
}

/** Optional localisable `key` of `entry`: `undefined` when absent, warned when bad. */
function optionalLocalisable(entry, key, where) {
    if (entry[key] === undefined || entry[key] === null) return undefined
    const value = readLocalisable(entry[key])
    if (value === undefined) reader.warn(`ignoring invalid ${where}.${key} ${reader.show(entry[key])}`)
    return value
}

function readKeys(entry, allowed, where) {
    for (const key of Object.keys(entry)) {
        if (!allowed.includes(key)) reader.unknown(`${where}.`, key)
    }
}

function readCookie(raw, where) {
    if (!isPlainObject(raw) || !isText(raw.name)) {
        reader.warn(`dropping ${where}, a cookie needs a name`)
        return null
    }
    readKeys(raw, ['name', 'duration', 'purpose'], where)
    return {
        name: raw.name,
        duration: optionalLocalisable(raw, 'duration', where),
        purpose: optionalLocalisable(raw, 'purpose', where),
    }
}

function readHost(raw, where) {
    const host = typeof raw === 'string' ? raw.trim().toLowerCase() : raw
    if (typeof host !== 'string' || !HOST.test(host)) {
        reader.warn(`dropping ${where} ${reader.show(raw)}, expected a bare host name like youtube.com`)
        return null
    }
    return host
}

function readScript(raw, where) {
    if (!isPlainObject(raw)) {
        reader.warn(`dropping ${where}, expected a mapping with src or inline`)
        return null
    }
    const hasSrc = isText(raw.src)
    const hasInline = isText(raw.inline)
    if (hasSrc === hasInline) {
        reader.warn(`dropping ${where}, it needs exactly one of src or inline`)
        return null
    }
    readKeys(raw, ['src', 'inline', ...SCRIPT_FLAGS], where)

    const script = hasSrc ? { src: raw.src.trim() } : { inline: raw.inline }
    for (const flag of SCRIPT_FLAGS) {
        const value = raw[flag]
        if (value === undefined || value === null) {
            script[flag] = false
        } else if (typeof value === 'boolean') {
            script[flag] = value
        } else {
            script[flag] = reader.bad(`${where}.${flag}`, value, false)
        }
    }
    return script
}

function readList(raw, where, readItem) {
    if (raw === undefined || raw === null) return []
    if (!Array.isArray(raw)) {
        reader.warn(`ignoring ${where}, expected a list`)
        return []
    }
    return raw.map((item, i) => readItem(item, `${where}[${i}]`)).filter((item) => item !== null)
}

function readService(raw, where) {
    if (!isPlainObject(raw)) {
        reader.warn(`dropping ${where}, expected a mapping`)
        return null
    }
    const purpose = readLocalisable(raw.purpose)
    const missing = []
    if (!isText(raw.name)) missing.push('name')
    if (!isText(raw.provider)) missing.push('provider')
    if (purpose === undefined) missing.push('purpose')
    if (missing.length > 0) {
        reader.warn(`dropping ${where}, missing or invalid ${missing.join(', ')}`)
        return null
    }
    readKeys(
        raw,
        ['name', 'provider', 'purpose', 'privacy_url', 'cookies', 'hosts', 'scripts'],
        where,
    )

    return {
        name: raw.name,
        provider: raw.provider,
        purpose,
        privacy_url: optionalLocalisable(raw, 'privacy_url', where),
        cookies: readList(raw.cookies, `${where}.cookies`, readCookie),
        hosts: [...new Set(readList(raw.hosts, `${where}.hosts`, readHost))],
        scripts: readList(raw.scripts, `${where}.scripts`, readScript),
    }
}

function readCategories(raw) {
    if (!Array.isArray(raw)) {
        reader.warn('ignoring categories, expected a list')
        return []
    }

    const seen = new Set()
    const categories = []
    raw.forEach((entry, i) => {
        const where = `categories[${i}]`
        if (!isPlainObject(entry) || typeof entry.id !== 'string' || !CATEGORY_ID.test(entry.id)) {
            reader.warn(`dropping ${where}, it needs an id like "media" ([a-z][a-z0-9-]*)`)
            return
        }
        const { id } = entry
        if (id === RESERVED_CATEGORY) {
            reader.warn(`dropping category "${RESERVED_CATEGORY}", it is implicit and always on`)
            return
        }
        if (seen.has(id)) {
            reader.warn(`dropping ${where}, duplicate category id "${id}"`)
            return
        }
        // Keys like `default`, `enabled` or `checked` land here: nothing is
        // ever pre-selected (legal floor).
        readKeys(entry, ['id', 'label', 'description', 'services'], where)

        const services = readList(entry.services, `${where}.services`, readService)
        if (services.length === 0) {
            reader.warn(`dropping category "${id}", it has no valid services`)
            return
        }
        seen.add(id)
        categories.push({
            id,
            label: optionalLocalisable(entry, 'label', where),
            description: optionalLocalisable(entry, 'description', where),
            services,
        })
    })
    return categories
}

function readTexts(raw, fallback) {
    if (!isPlainObject(raw)) return reader.bad('texts', raw, fallback)

    const texts = {}
    for (const [lang, set] of Object.entries(raw)) {
        if (!isPlainObject(set)) {
            reader.warn(`ignoring texts.${lang}, expected a mapping`)
            continue
        }
        texts[lang] = {}
        for (const [key, text] of Object.entries(set)) {
            if (!TEXT_KEYS.includes(key)) {
                reader.unknown(`texts.${lang}.`, key)
            } else if (!isText(text)) {
                reader.warn(`ignoring empty texts.${lang}.${key}`)
            } else {
                texts[lang][key] = text
            }
        }
    }
    return texts
}

/**
 * First pass over `google_consent_mode`: the shape only. Categories are
 * checked once every key is read (`resolveGoogle`), since YAML key order is
 * the author's. Returns `false` (off), `true` (default mapping) or the raw
 * `signals` map.
 */
function readGoogle(value, fallback) {
    if (typeof value === 'boolean') return value
    if (!isPlainObject(value)) return reader.bad('google_consent_mode', value, fallback)
    readKeys(value, ['signals'], 'google_consent_mode')
    if (value.signals === undefined || value.signals === null) return true
    if (!isPlainObject(value.signals)) {
        return reader.bad('google_consent_mode.signals', value.signals, fallback)
    }
    return { ...value.signals }
}

function readGoogleSignals(raw, where) {
    const list = Array.isArray(raw) ? raw : [raw]
    const signals = []
    for (const signal of list) {
        if (!GOOGLE_SIGNALS.includes(signal)) {
            reader.warn(
                `ignoring unknown Consent Mode signal ${reader.show(signal)} in ${where},` +
                    ` expected one of ${GOOGLE_SIGNALS.join(', ')}`,
            )
        } else if (!signals.includes(signal)) {
            signals.push(signal)
        }
    }
    return signals
}

/**
 * Second pass: map each configured category to its signals, in category
 * order. A reserved or unconfigured category and an unknown signal warn and
 * are dropped; a signal already mapped by an earlier category too, so each
 * signal has exactly one category. Nothing left → off, with a warning.
 *
 * @returns {false|{ signals: Object<string, string[]> }}
 */
function resolveGoogle(value, categories) {
    if (value === false) return false
    const where = 'google_consent_mode.signals'
    const requested = value === true ? GOOGLE_DEFAULT_MAPPING : value
    const configured = new Set(categories.map((category) => category.id))

    if (value !== true) {
        for (const id of Object.keys(requested)) {
            if (id === RESERVED_CATEGORY) {
                reader.warn(`ignoring ${where}.${id}, "${RESERVED_CATEGORY}" grants nothing to Google`)
            } else if (!configured.has(id)) {
                reader.warn(`ignoring ${where}.${id}, there is no category "${id}"`)
            }
        }
    }

    const taken = new Set()
    const signals = {}
    for (const { id } of categories) {
        if (!Object.hasOwn(requested, id)) continue
        const own = readGoogleSignals(requested[id], `${where}.${id}`).filter((signal) => {
            if (!taken.has(signal)) return true
            reader.warn(`ignoring ${signal} in ${where}.${id}, an earlier category maps it`)
            return false
        })
        own.forEach((signal) => taken.add(signal))
        if (own.length > 0) signals[id] = own
    }

    if (Object.keys(signals).length === 0) {
        reader.warn('google_consent_mode is off, no configured category maps to a Consent Mode signal')
        return false
    }
    return { signals }
}

const READERS = {
    revision: (value, fallback) =>
        Number.isInteger(value) && value >= 1 ? value : reader.bad('revision', value, fallback),
    privacy_url: (value, fallback) => readLocalisable(value) ?? reader.bad('privacy_url', value, fallback),
    notice: (value, fallback) => (typeof value === 'boolean' ? value : reader.bad('notice', value, fallback)),
    categories: readCategories,
    texts: readTexts,
    google_consent_mode: readGoogle,
}

// One reader for the module: every helper above warns through it, so each
// message carries the `config/consent.yaml: ` prefix and the plugin's logger.
const reader = createConfigReader({
    file: CONFIG_FILE,
    defaults: DEFAULTS,
    readers: READERS,
    warn: log.warn,
})

/**
 * Merge a raw config object over the defaults, key by key, with validation,
 * then check what depends on more than one key: `notice: false` next to
 * categories, and the Consent Mode signals against the categories read.
 * Pure apart from warnings; `normalizeConfig({})` is the full default config.
 *
 * @param {unknown} raw parsed `config/consent.yaml`
 * @returns {object} complete, validated config
 */
export function normalizeConfig(raw) {
    const config = reader.normalize(raw)
    if (config.notice === false && config.categories.length > 0) {
        reader.warn('ignoring notice: false, the site has categories and shows the banner')
        config.notice = true
    }
    config.google_consent_mode = resolveGoogle(config.google_consent_mode, config.categories)
    return config
}

/**
 * Read and normalize the site's `config/consent.yaml` (in `app.folders.config`
 * when the site moved its config folder). Called inside the hooks, not at
 * module scope, so each build (and each test) sees the current file.
 *
 * @param {{ cwd?: string, app?: object }} [options]
 * @returns {ReturnType<typeof normalizeConfig>}
 */
export function loadConfig({ cwd = process.cwd(), app } = {}) {
    return normalizeConfig(loadPluginConfig(CONFIG_NAME, { cwd, app }))
}
