// @nera-static/plugin-consent — the consent banner, settings dialog and gated
// scripts and embeds from config/consent.yaml. The three hooks keep the shapes
// core expects (getAppData → plain object, getMetaData → array, getAssets →
// [{ from, to }]) and stay synchronous; the work lives in src/.

import { assertCoreVersion } from '@nera-static/plugin-utils/guard'
import { pageLang } from '@nera-static/plugin-utils/lang'
import { buildAppConsent } from './src/app-consent.js'
import { assetEntries } from './src/assets.js'
import { loadConfig } from './src/config.js'
import { log } from './src/log.js'
import { findLiveGatedEmbeds, rewriteEmbeds } from './src/rewrite.js'

/**
 * Adds `app.consent` from the site's `config/consent.yaml`, keeping every
 * other `app` key. Fails the build on a core too old to call `getAssets`
 * (the runtime would never reach `public/`), unless the site has no consent
 * UI at all (mode 'none').
 *
 * @param {{ app?: object, pagesData?: object[] }} [data]
 * @returns {object}
 */
export function getAppData({ app = {}, pagesData = [] } = {}) {
    const consent = buildAppConsent(loadConfig({ app }), { app, pagesData })
    if (consent.mode !== 'none') {
        assertCoreVersion({
            plugin: 'plugin-consent',
            from: import.meta.url,
            why: 'the getAssets hook, which ships the consent runtime',
        })
    }
    return { ...app, consent }
}

// How a warning names a page: core's `meta.href`, its output path.
const pageName = (page) => page.meta?.href || 'a page'

/**
 * Replaces every iframe, `<embed>`, `<object>`, `<video>` and `<audio>` that
 * loads from a host a service gates with the two-click placeholder, in the
 * page's language, and warns about any gated element the rewrite could not
 * reach. Pages without such an element are returned as the same object.
 *
 * @param {{ app?: object, pagesData?: object[] }} [data]
 * @returns {object[]}
 */
export function getMetaData({ app = {}, pagesData = [] } = {}) {
    // Core threads getAppData's result in; the fallback serves a caller that
    // skips it.
    const consent = app.consent || buildAppConsent(loadConfig({ app }), { app, pagesData })

    return pagesData.map((page) => {
        const locale = consent.locales[pageLang(page.meta, app)] || consent.locales.en
        let content
        try {
            content = rewriteEmbeds(page.content, { hosts: consent.hosts, locale })
        } catch (error) {
            throw new Error(`plugin-consent: ${pageName(page)}: ${error.message}`, { cause: error })
        }
        for (const { tag, host } of findLiveGatedEmbeds(content, consent.hosts)) {
            const mixin = tag === 'iframe' ? ', or place it with the +consent-embed mixin' : ''
            log.page(
                pageName(page),
                `an <${tag}> from ${host} escaped the rewrite and may load before consent ` +
                    '(inside <select>, or other markup the HTML parser reads differently)',
                `move it out${mixin}`,
            )
        }
        return content === page.content ? page : { ...page, content }
    })
}

/**
 * Ships the runtime: `consent.js` and `consent.css` to `public/_nera/`.
 *
 * @returns {{ from: string, to: string }[]}
 */
export function getAssets() {
    return assetEntries()
}
