import fs from 'node:fs'
import path from 'node:path'
import pug from 'pug'
import { Window } from 'happy-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY, buildAppConsent } from '../src/app-consent.js'
import { normalizeConfig } from '../src/config.js'
import { inertStartTag, renderControls, renderPlaceholder, wrapperStart } from '../src/placeholder.js'

// The runtime runs in a happy-dom window per page load. Inline gated scripts
// really execute (they push to `window.log`); external ones never touch the
// network: file loading is off and reported as a successful load, and a
// capturing listener logs `load:<src>` when that happens. Every load event
// fires on the script element, so the log is the execution order.

const ROOT = path.resolve(import.meta.dirname, '..')
const RUNTIME = fs.readFileSync(path.join(ROOT, 'assets/consent.js'), 'utf8')

const TEXTS = {
    placeholder_text: 'This content is provided by {service}. Loading it connects to {provider}.',
    placeholder_load: 'Load {service}',
    placeholder_settings: 'Privacy settings',
    service_privacy: 'Privacy policy of the provider',
}

const embed = (src, category = 'media') =>
    renderPlaceholder({
        category,
        src,
        service: { name: 'YouTube', provider: 'Google', privacyUrl: 'https://policies.google.com/privacy' },
        texts: TEXTS,
        attributes: { title: 'Video' },
    })

const YOUTUBE = { name: 'YouTube', provider: 'Google', privacyUrl: null }

/** A gated non-iframe element as the rewrite emits it: wrapper, inert element, controls. */
const gated = (tag, attributes, inner = '', category = 'media') =>
    wrapperStart(category) +
    inertStartTag(tag, attributes, category) +
    (tag === 'embed' ? '' : `${inner}</${tag}>`) +
    renderControls({ service: YOUTUBE, texts: TEXTS }) +
    '</div>'

const MEDIA =
    gated('embed', { id: 'e', src: 'https://yt.test/e.mp4', type: 'video/mp4' }) +
    gated('object', { id: 'o', data: 'https://yt.test/o' }, '<p>Fallback</p>') +
    gated('video', { id: 'v', controls: '', poster: 'https://yt.test/p.jpg' },
        inertStartTag('source', { id: 's', src: 'https://yt.test/v.webm', type: 'video/webm' }) +
        inertStartTag('source', { id: 's2', srcset: 'https://yt.test/v.mp4' }) +
        inertStartTag('track', { id: 't', src: 'https://yt.test/c.vtt', kind: 'captions' })) +
    gated('audio', { id: 'a', src: 'https://yt.test/a.mp3' })

const LOADING = ['src', 'data', 'poster', 'srcset']

const banner = ({ revision = 1, categories = 'analytics media' } = {}) =>
    `<div data-consent-banner data-consent-revision="${revision}" data-consent-categories="${categories}" hidden>` +
    '<button id="accept" data-consent-accept-all>Accept all</button>' +
    '<button id="reject" data-consent-reject-all>Reject all</button>' +
    '<button id="settings" data-consent-open>Settings</button>' +
    '</div>'

const dialog =
    '<dialog data-consent-dialog><form method="dialog">' +
    '<input type="checkbox" id="cb-analytics" data-consent-category="analytics">' +
    '<input type="checkbox" id="cb-media" data-consent-category="media">' +
    '<button id="save" data-consent-save>Save</button>' +
    '<button id="dialog-accept" data-consent-accept-all>Accept all</button>' +
    '<button id="dialog-reject" data-consent-reject-all>Reject all</button>' +
    '<button id="close">Close</button>' +
    '</form></dialog>'

const notice = (revision = 1) =>
    `<div data-consent-notice data-consent-revision="${revision}" hidden>` +
    '<button id="dismiss" data-consent-dismiss>Got it</button></div>'

const SCRIPTS =
    '<script type="text/plain" data-consent="analytics">window.log.push("a1")</script>' +
    '<script type="text/plain" data-consent="analytics" data-src="https://stats.test/a.js"></script>' +
    '<script type="text/plain" data-consent="media">window.log.push("m1")</script>' +
    '<script type="text/plain" data-consent="analytics">window.log.push("a2")</script>'

const windows = []
const restores = []

afterEach(async () => {
    restores.splice(0).reverse().forEach((restore) => restore())
    await Promise.all(windows.splice(0).map((window) => window.happyDOM.close()))
})

/**
 * Load a page: body HTML, an optional stored value, then the runtime.
 *
 * @param {string} body
 * @param {object} [options]
 * @param {string|null} [options.stored] raw `localStorage` value
 * @param {boolean} [options.blockStorage] make `localStorage` throw
 * @param {(window: Window) => void} [options.before] runs before the runtime
 */
function load(body, { stored = null, blockStorage = false, before } = {}) {
    const window = new Window({
        url: 'https://site.test/',
        settings: {
            enableJavaScriptEvaluation: true,
            suppressInsecureJavaScriptEnvironmentWarning: true,
            disableJavaScriptFileLoading: true,
            handleDisabledFileLoadingAsSuccess: true,
            disableIframePageLoading: true,
        },
    })
    windows.push(window)
    const { document } = window
    window.log = []
    window.events = []
    document.addEventListener('load', (event) => {
        if (event.target.tagName === 'SCRIPT') window.log.push(`load:${event.target.getAttribute('src')}`)
    }, true)
    document.addEventListener('nera-consent:change', (event) => window.events.push(event.detail))
    if (stored !== null) window.localStorage.setItem(STORAGE_KEY, stored)
    if (blockStorage) {
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            get() {
                throw new window.DOMException('The operation is insecure.', 'SecurityError')
            },
        })
    }
    document.body.innerHTML = body
    before?.(window)
    const runtime = document.createElement('script')
    runtime.textContent = RUNTIME
    document.body.appendChild(runtime)
    return window
}

/** The next page load of the same visitor: same body, the storage carried over. */
const reload = (window, body) => load(body, { stored: window.localStorage.getItem(STORAGE_KEY) })

const click = (window, id) => window.document.getElementById(id).click()

const stored = (window) => JSON.parse(window.localStorage.getItem(STORAGE_KEY))

const choice = (categories, overrides = {}) =>
    JSON.stringify({ categories, revision: 1, timestamp: '2026-10-16T10:00:00.000Z', mode: 'banner', ...overrides })

const iframes = (window) => [...window.document.querySelectorAll('iframe')]

/** Nothing gated is live: no script ran or loaded, no iframe has a `src`. */
function expectNothingActive(window) {
    expect(window.log).toEqual([])
    const { document } = window
    for (const script of document.querySelectorAll('script[data-consent]')) {
        expect(script.getAttribute('type')).toBe('text/plain')
        expect(script.hasAttribute('src')).toBe(false)
        expect(script.hasAttribute('data-consent-state')).toBe(false)
    }
    for (const iframe of iframes(window)) {
        expect(iframe.hasAttribute('src')).toBe(false)
        expect(iframe.hidden).toBe(true)
    }
    for (const element of document.querySelectorAll('embed, object, video, audio, source, track')) {
        for (const name of LOADING) expect(element.hasAttribute(name), `${element.id} ${name}`).toBe(false)
    }
}

const PAGE = banner() + dialog + SCRIPTS + embed('https://www.youtube-nocookie.com/embed/abc')

describe('before a choice', () => {
    it('shows the banner and activates nothing', () => {
        const window = load(PAGE)
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(false)
        expectNothingActive(window)
        expect(window.neraConsent.get()).toBe(null)
        expect(window.neraConsent.has('analytics')).toBe(false)
        expect(window.neraConsent.has('necessary')).toBe(true)
    })

    it('treats a stored choice of another revision as none (revision bump asks again)', () => {
        const window = load(banner({ revision: 2 }) + SCRIPTS, { stored: choice(['analytics', 'media']) })
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(false)
        expectNothingActive(window)
        expect(window.neraConsent.get()).toBe(null)
    })

    it.each([
        ['not JSON', '{oops'],
        ['JSON null', 'null'],
        ['an array', '[]'],
        ['a string', '"analytics"'],
        ['categories not an array', choice('analytics')],
        ['a non-string category', choice([1])],
        ['the revision as a string', choice(['analytics'], { revision: '1' })],
        ['no timestamp', choice(['analytics'], { timestamp: undefined })],
        ['an unknown mode', choice(['analytics'], { mode: 'all' })],
        ['a notice choice on a banner page', choice([], { mode: 'notice' })],
    ])('treats corrupt storage (%s) as no choice', (_, value) => {
        const window = load(PAGE, { stored: value })
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(false)
        expectNothingActive(window)
    })

    it('shows the banner and activates nothing when storage is blocked', () => {
        const window = load(PAGE, { blockStorage: true })
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(false)
        expectNothingActive(window)
    })

    it('activates nothing on a page without banner or notice (mode none)', () => {
        const window = load(SCRIPTS, { stored: choice(['analytics', 'media']) })
        expectNothingActive(window)
        expect(window.neraConsent.get()).toBe(null)
    })
})

describe('Accept all', () => {
    it('activates every gated script in document order and every gated iframe', () => {
        const window = load(PAGE)
        click(window, 'accept')

        expect(window.log).toEqual(['a1', 'load:https://stats.test/a.js', 'm1', 'a2'])
        const [iframe] = iframes(window)
        expect(iframe.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/abc')
        expect(iframe.hidden).toBe(false)
        const wrapper = window.document.querySelector('[data-consent-embed]')
        expect(wrapper.getAttribute('data-consent-state')).toBe('active')
        expect(wrapper.querySelector('.nera-consent-embed__placeholder').hidden).toBe(true)
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(true)
    })

    it('stores the documented shape and fires the change event with it', () => {
        const window = load(PAGE)
        click(window, 'accept')

        const value = stored(window)
        expect(Object.keys(value)).toEqual(['categories', 'revision', 'timestamp', 'mode'])
        expect(value).toMatchObject({ categories: ['analytics', 'media'], revision: 1, mode: 'banner' })
        expect(new Date(value.timestamp).toISOString()).toBe(value.timestamp)
        expect(window.events).toEqual([value])
        expect(window.neraConsent.get()).toEqual(value)
    })

    it('activates on the next page load without asking again', () => {
        const first = load(PAGE)
        click(first, 'accept')
        const window = reload(first, PAGE)
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(true)
        expect(window.log).toEqual(['a1', 'load:https://stats.test/a.js', 'm1', 'a2'])
        expect(window.events).toEqual([])
    })

    it('holds for the page view when storage is blocked', () => {
        const window = load(PAGE, { blockStorage: true })
        click(window, 'accept')
        expect(window.log).toEqual(['a1', 'load:https://stats.test/a.js', 'm1', 'a2'])
        expect(window.neraConsent.has('media')).toBe(true)
    })
})

describe('Reject all', () => {
    it('activates nothing, stores [] and hides the banner', () => {
        const window = load(PAGE)
        click(window, 'reject')
        expectNothingActive(window)
        expect(stored(window)).toMatchObject({ categories: [], revision: 1, mode: 'banner' })
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(true)
        expect(window.events).toHaveLength(1)
    })

    it('activates nothing after a reload either, and does not ask again', () => {
        const first = load(PAGE)
        click(first, 'reject')
        const window = reload(first, PAGE)
        expectNothingActive(window)
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(true)
    })
})

describe('settings dialog', () => {
    it('opens from [data-consent-open] with nothing pre-selected', () => {
        const window = load(PAGE)
        click(window, 'settings')
        const dialogElement = window.document.querySelector('[data-consent-dialog]')
        expect(dialogElement.open).toBe(true)
        expect(window.document.getElementById('cb-analytics').checked).toBe(false)
        expect(window.document.getElementById('cb-media').checked).toBe(false)
        expectNothingActive(window)
    })

    it('leaves a settings link alone when the page has no dialog', () => {
        const window = load('<a id="link" href="/privacy" data-consent-open>Settings</a>')
        const event = new window.MouseEvent('click', { bubbles: true, cancelable: true })
        window.document.getElementById('link').dispatchEvent(event)
        expect(event.defaultPrevented).toBe(false)
    })

    it('opens from neraConsent.open() with the stored choice ticked', () => {
        const window = load(PAGE, { stored: choice(['media']) })
        window.neraConsent.open()
        expect(window.document.querySelector('[data-consent-dialog]').open).toBe(true)
        expect(window.document.getElementById('cb-analytics').checked).toBe(false)
        expect(window.document.getElementById('cb-media').checked).toBe(true)
    })

    it('Save stores exactly the ticked categories and activates only those', () => {
        const first = load(PAGE)
        click(first, 'settings')
        first.document.getElementById('cb-media').checked = true
        click(first, 'save')

        expect(stored(first).categories).toEqual(['media'])
        expect(first.log).toEqual(['m1'])
        expect(iframes(first)[0].getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/abc')
        expect(first.document.querySelector('[data-consent-dialog]').open).toBe(false)

        const window = reload(first, PAGE)
        expect(window.log).toEqual(['m1'])
        expect(window.neraConsent.has('analytics')).toBe(false)
    })

    it('Accept all and Reject all in the dialog store and close it', () => {
        const window = load(PAGE)
        click(window, 'settings')
        click(window, 'dialog-reject')
        expect(stored(window).categories).toEqual([])
        expect(window.document.querySelector('[data-consent-dialog]').open).toBe(false)
        window.neraConsent.open()
        click(window, 'dialog-accept')
        expect(stored(window).categories).toEqual(['analytics', 'media'])
        expect(window.document.querySelector('[data-consent-dialog]').open).toBe(false)
    })

    it('closing without saving changes nothing and returns focus to the opener', () => {
        const window = load(banner() + dialog + '<a href="#" id="footer-link" data-consent-open>Cookies</a>', {
            stored: choice(['media']),
        })
        const link = window.document.getElementById('footer-link')
        link.focus()
        link.click()
        window.document.getElementById('cb-analytics').checked = true
        window.document.querySelector('[data-consent-dialog]').close()
        expect(stored(window).categories).toEqual(['media'])
        expect(window.events).toEqual([])
        expect(window.document.activeElement).toBe(link)
    })

    it('a withdrawal is stored at once and takes effect from the next page load', () => {
        const first = load(PAGE, { stored: choice(['analytics']) })
        expect(first.log).toEqual(['a1', 'load:https://stats.test/a.js', 'a2'])
        first.neraConsent.open()
        first.document.getElementById('cb-analytics').checked = false
        click(first, 'save')
        expect(stored(first).categories).toEqual([])
        expect(first.events.at(-1).categories).toEqual([])

        const window = reload(first, PAGE)
        expectNothingActive(window)
    })

    it('ignores stored ids the site no longer configures', () => {
        const window = load(PAGE, { stored: choice(['media', 'marketing']) })
        expect(window.neraConsent.get().categories).toEqual(['media'])
        expect(window.neraConsent.has('marketing')).toBe(false)
    })
})

describe('focus after a choice (WCAG 2.4.3)', () => {
    // The site's own settings links: one inside a `hidden` ancestor and one
    // under `display: none` (both skipped), then the visible header and footer
    // links. click() does not focus in happy-dom, so each test focuses the
    // control first, as a keyboard user would have.
    const LINKS =
        '<nav hidden><a href="#" id="hidden-link" data-consent-open>Cookies</a></nav>' +
        '<span style="display: none"><a href="#" id="none-link" data-consent-open>Cookies</a></span>' +
        '<a href="#" id="header-link" data-consent-open>Cookies</a>' +
        '<a href="#" id="footer-link" data-consent-open>Cookies</a>'
    const FOCUS_PAGE = banner() + dialog + LINKS

    const press = (window, id) => {
        const control = window.document.getElementById(id)
        control.focus()
        control.click()
    }
    const focused = (window) => window.document.activeElement.id

    it.each(['accept', 'reject'])('%s on the banner moves focus to the first visible settings link', (id) => {
        const window = load(FOCUS_PAGE)
        press(window, id)
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(true)
        expect(focused(window)).toBe('header-link')
    })

    it.each(['save', 'dialog-accept', 'dialog-reject'])('%s in a dialog opened from the banner moves focus to the settings link', (id) => {
        const window = load(FOCUS_PAGE)
        press(window, 'settings')
        press(window, id)
        expect(window.document.querySelector('[data-consent-dialog]').open).toBe(false)
        expect(focused(window)).toBe('header-link')
    })

    it.each(['save', 'dialog-accept', 'dialog-reject'])('%s in a dialog opened from the site\'s own link returns focus to that link', (id) => {
        const window = load(FOCUS_PAGE)
        press(window, 'footer-link')
        press(window, id)
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(true)
        expect(focused(window)).toBe('footer-link')
    })

    it('closing a dialog opened from the banner without a choice returns focus to Settings', () => {
        const window = load(FOCUS_PAGE)
        press(window, 'settings')
        window.document.querySelector('[data-consent-dialog]').close()
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(false)
        expect(focused(window)).toBe('settings')
    })

    it('skips an embed placeholder\'s settings button that comes before the site\'s link', () => {
        const window = load(banner() + dialog + embed('https://www.youtube-nocookie.com/embed/abc') + LINKS)
        press(window, 'reject')
        expect(window.document.querySelector('.nera-consent-embed__settings').hidden).toBe(false)
        expect(focused(window)).toBe('header-link')
    })

    it('Got it on the notice moves focus to the settings link', () => {
        const window = load(notice() + LINKS)
        press(window, 'dismiss')
        expect(focused(window)).toBe('header-link')
    })

    it.each([
        ['on the banner', ['accept']],
        ['in the dialog', ['settings', 'save']],
    ])('leaves focus alone without a visible settings link outside banner and dialog (%s)', (_, ids) => {
        const window = load(banner() + dialog + LINKS.replace(/<a href="#" id="(header|footer)-link".*?<\/a>/g, ''))
        for (const id of ids) press(window, id)
        // happy-dom keeps focus on the last pressed button (a browser drops
        // it to <body>); either way no settings link was focused.
        expect(focused(window)).toBe(ids.at(-1))
    })
})

describe('activation runs once', () => {
    it('never runs a script twice, however often consent is given', () => {
        const window = load(PAGE)
        click(window, 'accept')
        click(window, 'settings')
        click(window, 'dialog-accept')
        window.neraConsent.open()
        click(window, 'save')
        expect(window.log).toEqual(['a1', 'load:https://stats.test/a.js', 'm1', 'a2'])
        expect(window.document.querySelectorAll('script[data-consent][data-consent-state="active"]')).toHaveLength(4)
    })

    it('a second copy of the runtime does nothing', () => {
        const window = load(PAGE, { stored: choice(['analytics', 'media']) })
        const api = window.neraConsent
        const again = window.document.createElement('script')
        again.textContent = RUNTIME
        window.document.body.appendChild(again)
        expect(window.neraConsent).toBe(api)
        expect(window.log).toEqual(['a1', 'load:https://stats.test/a.js', 'm1', 'a2'])
        click(window, 'accept')
        expect(window.log).toHaveLength(4)
    })
})

describe('activated scripts', () => {
    const ATTRIBUTES =
        '<script type="text/plain" data-consent="analytics" data-src="https://stats.test/async.js" async integrity="sha384-x" crossorigin="anonymous" id="s1" data-site-id="7"></script>' +
        '<script type="text/plain" data-consent="analytics" data-src="https://stats.test/defer.js" defer nonce="n0nce"></script>' +
        '<script type="text/plain" data-consent="analytics" data-type="module" data-src="/js/stats.js"></script>' +
        '<script type="text/plain" data-consent="analytics" data-type="module">window.log.push("inline module")</script>'

    it('keeps async, defer, module and every other attribute', () => {
        const window = load(banner() + ATTRIBUTES, { stored: choice(['analytics']) })
        const [asyncScript, deferScript, moduleScript, inlineModule] = window.document.querySelectorAll('script[data-consent]')

        expect(asyncScript.getAttribute('src')).toBe('https://stats.test/async.js')
        expect(asyncScript.hasAttribute('async')).toBe(true)
        expect(asyncScript.getAttribute('integrity')).toBe('sha384-x')
        expect(asyncScript.getAttribute('crossorigin')).toBe('anonymous')
        expect(asyncScript.id).toBe('s1')
        expect(asyncScript.getAttribute('data-site-id')).toBe('7')
        expect(asyncScript.hasAttribute('type')).toBe(false)
        expect(asyncScript.hasAttribute('data-src')).toBe(false)

        expect(deferScript.hasAttribute('defer')).toBe(true)
        expect(deferScript.hasAttribute('async')).toBe(false)
        expect(deferScript.getAttribute('nonce')).toBe('n0nce')

        expect(moduleScript.getAttribute('type')).toBe('module')
        expect(moduleScript.getAttribute('src')).toBe('/js/stats.js')
        expect(moduleScript.hasAttribute('data-type')).toBe(false)
        expect(inlineModule.getAttribute('type')).toBe('module')
        expect(inlineModule.textContent).toBe('window.log.push("inline module")')

        for (const script of [asyncScript, deferScript, moduleScript, inlineModule]) {
            expect(script.getAttribute('data-consent')).toBe('analytics')
            expect(script.getAttribute('data-consent-state')).toBe('active')
        }
    })

    /**
     * Hold every script `load` event until released, as a real network would,
     * so the test sees what the runtime inserts while a script is in flight.
     * happy-dom shares element prototypes between windows: the patch is undone
     * after the test.
     */
    function holdLoads(window) {
        const held = []
        const released = new WeakSet()
        const prototype = window.HTMLScriptElement.prototype
        const dispatch = window.HTMLScriptElement.prototype.dispatchEvent
        restores.push(() => {
            prototype.dispatchEvent = dispatch
        })
        window.HTMLScriptElement.prototype.dispatchEvent = function (event) {
            if (event.type === 'load' && this.hasAttribute('src') && !released.has(event)) {
                held.push(() => {
                    released.add(event)
                    dispatch.call(this, event)
                })
                return true
            }
            return dispatch.call(this, event)
        }
        return () => held.shift()()
    }

    it('waits for an external script before the next one, but not for an async one', () => {
        let release
        const body =
            banner() +
            '<script type="text/plain" data-consent="analytics" data-src="https://stats.test/1.js"></script>' +
            '<script type="text/plain" data-consent="analytics">window.log.push("after 1")</script>' +
            '<script type="text/plain" data-consent="analytics" data-src="https://stats.test/2.js" async></script>' +
            '<script type="text/plain" data-consent="analytics">window.log.push("after 2")</script>'
        const window = load(body, {
            stored: choice(['analytics']),
            before: (w) => {
                release = holdLoads(w)
            },
        })

        const scripts = () => [...window.document.querySelectorAll('script[data-consent]')]
        // 1.js is in flight: everything after it is still inert.
        expect(scripts().map((script) => script.getAttribute('type'))).toEqual([null, 'text/plain', 'text/plain', 'text/plain'])
        expect(window.log).toEqual([])

        release()
        // 2.js is async: inserted without holding back the inline script after it.
        expect(window.log).toEqual(['load:https://stats.test/1.js', 'after 1', 'after 2'])
        expect(scripts().every((script) => script.getAttribute('type') !== 'text/plain')).toBe(true)

        release()
        expect(window.log.at(-1)).toBe('load:https://stats.test/2.js')
    })

    it('does not queue a script twice while an earlier one is in flight', () => {
        let release
        const window = load(banner() + SCRIPTS, {
            stored: choice(['analytics']),
            before: (w) => {
                release = holdLoads(w)
            },
        })
        // a.js is in flight; Accept all now grants media and runs a pass of its own.
        click(window, 'accept')
        click(window, 'accept')
        expect(window.log).toEqual(['a1'])
        release()
        expect(window.log).toEqual(['a1', 'load:https://stats.test/a.js', 'a2', 'm1'])
    })

    it('goes on after an external script fails to load', () => {
        const window = new Window({
            url: 'https://site.test/',
            settings: {
                enableJavaScriptEvaluation: true,
                suppressInsecureJavaScriptEnvironmentWarning: true,
                disableJavaScriptFileLoading: true,
                handleDisabledFileLoadingAsSuccess: false,
            },
        })
        windows.push(window)
        window.log = []
        window.console.error = () => {}
        window.localStorage.setItem(STORAGE_KEY, choice(['analytics']))
        window.document.body.innerHTML = banner() + SCRIPTS
        const runtime = window.document.createElement('script')
        runtime.textContent = RUNTIME
        window.document.body.appendChild(runtime)
        expect(window.log).toEqual(['a1', 'a2'])
    })
})

describe('reserved space (WCAG 2.4.11)', () => {
    /** Place the root's top edge at `top` px, as a fixed banner would sit. */
    const placeRoot = (selector, top) => (window) => {
        window.document.querySelector(selector).getBoundingClientRect = () => ({ top })
    }

    const reserved = (window) => {
        const html = window.document.documentElement
        return html.hasAttribute('data-consent-reserve')
            ? html.style.getPropertyValue('--nera-consent-banner-height')
            : null
    }

    it('reserves the space the shown banner covers, follows a resize and frees it on a choice', () => {
        const window = load(PAGE, { before: placeRoot('[data-consent-banner]', 300.4) })
        expect(reserved(window)).toBe(`${Math.ceil(window.innerHeight - 300.4)}px`)

        window.document.querySelector('[data-consent-banner]').getBoundingClientRect = () => ({ top: 100 })
        window.dispatchEvent(new window.Event('resize'))
        expect(reserved(window)).toBe(`${window.innerHeight - 100}px`)

        click(window, 'reject')
        expect(reserved(window)).toBe(null)
        expect(window.document.documentElement.style.getPropertyValue('--nera-consent-banner-height')).toBe('')
    })

    it('reserves nothing when a stored choice keeps the banner hidden', () => {
        const window = load(PAGE, { stored: choice([]), before: placeRoot('[data-consent-banner]', 300) })
        expect(reserved(window)).toBe(null)
    })

    it('reserves the space of the notice until it is dismissed', () => {
        const window = load(notice(), { before: placeRoot('[data-consent-notice]', 500) })
        expect(reserved(window)).toBe(`${window.innerHeight - 500}px`)
        click(window, 'dismiss')
        expect(reserved(window)).toBe(null)
    })
})

describe('two-click placeholder (D3)', () => {
    const TWO = banner() + embed('https://www.youtube-nocookie.com/embed/one') + embed('https://www.youtube-nocookie.com/embed/two')

    it('loads that one embed, stores nothing and keeps the banner', () => {
        const window = load(TWO)
        window.document.querySelector('[data-consent-load]').click()

        const [one, two] = iframes(window)
        expect(one.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/one')
        expect(one.hidden).toBe(false)
        expect(two.hasAttribute('src')).toBe(false)
        expect(window.localStorage.getItem(STORAGE_KEY)).toBe(null)
        expect(window.events).toEqual([])
        expect(window.neraConsent.has('media')).toBe(false)
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(false)
    })

    it('opens the settings from the placeholder link', () => {
        const window = load(TWO + dialog)
        window.document.querySelector('.nera-consent-embed__settings').click()
        expect(window.document.querySelector('[data-consent-dialog]').open).toBe(true)
        expect(iframes(window).some((iframe) => iframe.hasAttribute('src'))).toBe(false)
    })
})

describe('gated media (ROADMAP "Gated media")', () => {
    /** Count `load()` calls per media element id. */
    const countLoads = (window) => {
        window.loads = []
        const { prototype } = window.HTMLMediaElement
        const original = prototype.load
        prototype.load = function () {
            window.loads.push(this.id)
            return original.call(this)
        }
    }

    it('keeps embed, object, video, audio, source and track inert before a choice and after Reject all', () => {
        const window = load(banner() + MEDIA, { before: countLoads })
        expectNothingActive(window)
        click(window, 'reject')
        expectNothingActive(window)
        expect(window.loads).toEqual([])
        for (const id of ['e', 'o', 'v', 'a']) expect(window.document.getElementById(id).hidden).toBe(true)
    })

    it('restores every loading attribute on Accept all and reloads the media', () => {
        const window = load(banner() + MEDIA, { before: countLoads })
        click(window, 'accept')

        const { document } = window
        const attribute = (id, name) => document.getElementById(id).getAttribute(name)
        expect(attribute('e', 'src')).toBe('https://yt.test/e.mp4')
        expect(attribute('o', 'data')).toBe('https://yt.test/o')
        expect(attribute('v', 'poster')).toBe('https://yt.test/p.jpg')
        expect(attribute('s', 'src')).toBe('https://yt.test/v.webm')
        expect(attribute('s2', 'srcset')).toBe('https://yt.test/v.mp4')
        expect(attribute('t', 'src')).toBe('https://yt.test/c.vtt')
        expect(attribute('a', 'src')).toBe('https://yt.test/a.mp3')
        expect(window.loads).toEqual(['v', 'a'])
        for (const id of ['e', 'o', 'v', 'a']) {
            const element = document.getElementById(id)
            expect(element.hidden).toBe(false)
            expect(element.getAttribute('data-consent-state')).toBe('active')
            expect(element.parentElement.querySelector('.nera-consent-embed__placeholder').hidden).toBe(true)
        }
    })

    it('activates nothing of another category', () => {
        const window = load(banner() + gated('audio', { id: 'a', src: 'https://yt.test/a.mp3' }, '', 'analytics'), { stored: choice(['media']) })
        expect(window.document.getElementById('a').hasAttribute('src')).toBe(false)
    })

    it('loads only the clicked element, not a gated embed in its fallback content', () => {
        const nested = gated('object', { id: 'o', data: 'https://yt.test/o' }, embed('https://yt.test/inner'))
        const window = load(banner() + nested)
        const { document } = window
        const [inner, outer] = [...document.querySelectorAll('[data-consent-load]')]
        outer.click()

        expect(document.getElementById('o').getAttribute('data')).toBe('https://yt.test/o')
        expect(iframes(window)[0].hasAttribute('src')).toBe(false)
        // The object was replaced (step 11): its fallback's button is the clone's now.
        expect(inner.isConnected).toBe(false)
        document.querySelector('[data-consent-load]').click()
        expect(iframes(window)[0].getAttribute('src')).toBe('https://yt.test/inner')
        expect(window.localStorage.getItem(STORAGE_KEY)).toBe(null)
    })
})

describe('gated <object> is replaced, not restored in place (TC-10)', () => {
    // Chrome never re-evaluates an <object> that has fallen back, so `data`
    // must be on the element when it enters the document.
    const OBJECT =
        wrapperStart('media') +
        inertStartTag('object', { id: 'o', class: 'map', data: 'https://yt.test/o', type: 'text/html', width: '640' }, 'media') +
        '<param name="autoplay" value="0"><p id="fallback">Fallback</p></object>' +
        renderControls({ service: YOUTUBE, texts: TEXTS }) +
        '</div>'

    /** Remember the inert `<object>` the page was parsed with. */
    const keepInert = (window) => {
        window.inert = window.document.getElementById('o')
    }

    /** The `<object>` in the document is a new, active node with everything kept. */
    function expectReplaced(window) {
        const { document } = window
        const live = document.getElementById('o')
        expect(live).not.toBe(window.inert)
        expect(window.inert.isConnected).toBe(false)
        expect(document.querySelectorAll('object')).toHaveLength(1)
        expect(live.getAttribute('data')).toBe('https://yt.test/o')
        expect(live.hasAttribute('data-consent-data')).toBe(false)
        expect(live.getAttribute('data-consent-state')).toBe('active')
        expect(live.hidden).toBe(false)
        expect(live.getAttribute('class')).toBe('map')
        expect(live.getAttribute('type')).toBe('text/html')
        expect(live.getAttribute('width')).toBe('640')
        expect(live.getAttribute('data-consent')).toBe('media')
        expect(live.querySelector('param').getAttribute('name')).toBe('autoplay')
        expect(live.querySelector('#fallback').textContent).toBe('Fallback')
        const wrapper = live.parentElement
        expect(wrapper.hasAttribute('data-consent-embed')).toBe(true)
        expect(wrapper.getAttribute('data-consent-state')).toBe('active')
        expect(wrapper.querySelector('.nera-consent-embed__placeholder').hidden).toBe(true)
        return live
    }

    it('on the two-click button', () => {
        const window = load(banner() + OBJECT, { before: keepInert })
        window.document.querySelector('[data-consent-load]').click()
        expectReplaced(window)
        expect(window.localStorage.getItem(STORAGE_KEY)).toBe(null)
    })

    it('on Accept all', () => {
        const window = load(banner() + OBJECT, { before: keepInert })
        expect(window.inert.hasAttribute('data')).toBe(false)
        click(window, 'accept')
        expectReplaced(window)
    })

    it('on a fresh load with consent stored', () => {
        const window = load(banner() + OBJECT, { stored: choice(['media']), before: keepInert })
        expectReplaced(window)
    })

    it('replaces an active <object> only once, however often consent is given', () => {
        const window = load(banner() + dialog + OBJECT, { before: keepInert })
        click(window, 'accept')
        const live = expectReplaced(window)
        click(window, 'accept')
        window.neraConsent.open()
        click(window, 'save')
        window.document.querySelector('[data-consent-load]').click()
        expect(window.document.getElementById('o')).toBe(live)
    })

    it('activates a granted embed inside the replaced object\'s fallback', () => {
        const nested =
            wrapperStart('media') +
            inertStartTag('object', { id: 'o', data: 'https://yt.test/o' }, 'media') +
            embed('https://yt.test/inner') + '</object>' +
            renderControls({ service: YOUTUBE, texts: TEXTS }) +
            '</div>'
        const window = load(banner() + nested, { stored: choice(['media']) })
        const [iframe] = iframes(window)
        expect(window.document.getElementById('o').contains(iframe)).toBe(true)
        expect(iframe.getAttribute('src')).toBe('https://yt.test/inner')
        expect(iframe.getAttribute('data-consent-state')).toBe('active')
    })
})

describe('notice mode', () => {
    it('shows the notice; Got it stores a notice choice and hides it', () => {
        const window = load(notice() + SCRIPTS)
        const root = window.document.querySelector('[data-consent-notice]')
        expect(root.hidden).toBe(false)
        click(window, 'dismiss')
        expect(root.hidden).toBe(true)
        expect(stored(window)).toMatchObject({ categories: [], revision: 1, mode: 'notice' })
        expectNothingActive(window)

        const next = reload(window, notice() + SCRIPTS)
        expect(next.document.querySelector('[data-consent-notice]').hidden).toBe(true)
    })

    it('a dismissed notice does not count once the site has categories', () => {
        const first = load(notice())
        click(first, 'dismiss')
        const window = reload(first, PAGE)
        expect(window.document.querySelector('[data-consent-banner]').hidden).toBe(false)
        expectNothingActive(window)
    })

    it('a banner choice of the same revision counts as seen on a notice page', () => {
        const window = load(notice(), { stored: choice(['media']) })
        expect(window.document.querySelector('[data-consent-notice]').hidden).toBe(true)
        expect(window.neraConsent.get().categories).toEqual([])
    })
})

describe('Google Consent Mode (ROADMAP "Google Consent Mode", GC6)', () => {
    const SIGNALS = {
        analytics: ['analytics_storage'],
        media: ['ad_storage', 'ad_user_data', 'ad_personalization'],
    }
    const DEFAULT = ['consent', 'default', {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
    }]

    const update = ({ analytics = 'denied', media = 'denied' } = {}) => ['consent', 'update', {
        analytics_storage: analytics,
        ad_storage: media,
        ad_user_data: media,
        ad_personalization: media,
    }]

    /** Run the head include's live default script, as the parser would, before the runtime. */
    const withDefault = (attribute = JSON.stringify(SIGNALS)) => (window) => {
        const script = window.document.createElement('script')
        script.setAttribute('data-consent-google', attribute)
        script.text = 'window.dataLayer = window.dataLayer || []; function gtag() { dataLayer.push(arguments) } ' +
            `gtag('consent', 'default', ${JSON.stringify(DEFAULT[2])});`
        window.document.head.appendChild(script)
    }

    const google = (body, options = {}) => load(body, { before: withDefault(), ...options })

    /** `dataLayer` as plain arrays; every entry must be an `arguments` object, as gtag pushes. */
    function layer(window) {
        return (window.dataLayer ?? []).map((entry) => {
            expect(Object.prototype.toString.call(entry)).toBe('[object Arguments]')
            return Array.from(entry)
        })
    }

    it('is off without a default script: nothing is written to dataLayer', () => {
        const window = load(PAGE, { stored: choice(['analytics']) })
        click(window, 'reject')
        click(window, 'settings')
        click(window, 'dialog-accept')
        expect(window.dataLayer).toBeUndefined()
    })

    it('sends no update before a choice', () => {
        const window = google(PAGE)
        expect(layer(window)).toEqual([DEFAULT])
        expectNothingActive(window)
    })

    it('sends the stored choice on load', () => {
        const window = google(PAGE, { stored: choice(['analytics']) })
        expect(layer(window)).toEqual([DEFAULT, update({ analytics: 'granted' })])
    })

    it('sends nothing for a stored choice of another revision', () => {
        const window = google(PAGE, { stored: choice(['analytics', 'media'], { revision: 0 }) })
        expect(layer(window)).toEqual([DEFAULT])
    })

    it('Accept all grants every mapped signal', () => {
        const window = google(PAGE)
        click(window, 'accept')
        expect(layer(window)).toEqual([DEFAULT, update({ analytics: 'granted', media: 'granted' })])
    })

    it('Reject all denies every mapped signal', () => {
        const window = google(PAGE)
        click(window, 'reject')
        expect(layer(window)).toEqual([DEFAULT, update()])
    })

    it('Save grants exactly the ticked categories', () => {
        const window = google(PAGE)
        click(window, 'settings')
        click(window, 'cb-media')
        click(window, 'save')
        expect(layer(window)).toEqual([DEFAULT, update({ media: 'granted' })])
    })

    it('a withdrawal sends denied at once', () => {
        const window = google(PAGE, { stored: choice(['analytics', 'media']) })
        window.neraConsent.open()
        click(window, 'cb-analytics')
        click(window, 'save')
        expect(layer(window)).toEqual([
            DEFAULT,
            update({ analytics: 'granted', media: 'granted' }),
            update({ media: 'granted' }),
        ])
    })

    it.each([
        ['invalid JSON', '{"analytics":'],
        ['a list', '["analytics_storage"]'],
        ['a signal that is no list', '{"analytics":"analytics_storage"}'],
        ['a non-string signal', '{"analytics":[1]}'],
    ])('sends nothing for %s, and the runtime still works', (_, attribute) => {
        const window = load(PAGE, { before: withDefault(attribute) })
        click(window, 'accept')
        expect(layer(window)).toEqual([DEFAULT])
        expect(window.log).toContain('a1')
    })

    describe('order with the real views: default → update → the gated tag', () => {
        const config = {
            revision: 1,
            google_consent_mode: true,
            categories: [{
                id: 'analytics',
                services: [{
                    name: 'Google Analytics',
                    provider: 'Google Ireland Limited',
                    purpose: 'Counts visits.',
                    scripts: [
                        { src: 'https://www.googletagmanager.com/gtag/js?id=G-TEST', async: true },
                        // Google's own snippet, which defines its own gtag.
                        {
                            inline: 'window.dataLayer = window.dataLayer || []; ' +
                                'function gtag() { dataLayer.push(arguments) } ' +
                                'gtag(\'js\', \'start\'); gtag(\'config\', \'G-TEST\')',
                        },
                    ],
                }],
            }],
        }
        const app = { lang: 'en', basePath: '' }
        const views = path.join(ROOT, 'views')
        const render = (name) => pug.render(`include /${name}`, {
            doctype: 'html',
            filename: path.join(views, '__test.pug'),
            basedir: views,
            app: { ...app, consent: buildAppConsent(normalizeConfig(config), { app, pagesData: [] }) },
            meta: {},
        })

        const head = render('head')
        const body = render('banner') + render('settings')

        /** Put the head include in `<head>`; its live script runs, as the parser would run it. */
        const parseHead = (window) => {
            const { document } = window
            document.head.innerHTML = head
            for (const inert of document.head.querySelectorAll('script:not([type])')) {
                const live = document.createElement('script')
                for (const { name, value } of inert.attributes) live.setAttribute(name, value)
                live.text = inert.text
                inert.replaceWith(live)
            }
        }

        const GA_DEFAULT = ['consent', 'default', {
            ad_storage: 'denied',
            ad_user_data: 'denied',
            ad_personalization: 'denied',
            analytics_storage: 'denied',
        }]
        const GA_GRANTED = ['consent', 'update', { analytics_storage: 'granted' }]
        const TAG = [['js', 'start'], ['config', 'G-TEST']]

        /** `dataLayer` once the Google tag itself was activated. */
        const timeline = (window) => {
            const tag = window.document.querySelector('script[src*="googletagmanager"]')
            expect(tag?.getAttribute('data-consent-state')).toBe('active')
            return layer(window)
        }

        const acceptAll = (window) => window.document.querySelector('[data-consent-accept-all]').click()

        it('the head include puts the default before the gated scripts', () => {
            expect(head.indexOf('data-consent-google')).toBeGreaterThanOrEqual(0)
            expect(head.indexOf('data-consent-google')).toBeLessThan(head.indexOf('type="text/plain"'))
        })

        it('on a choice', () => {
            const window = load(body, { before: parseHead })
            expect(layer(window)).toEqual([GA_DEFAULT])
            acceptAll(window)
            expect(timeline(window)).toEqual([GA_DEFAULT, GA_GRANTED, ...TAG])
        })

        it('on a page load with the choice stored', () => {
            const window = load(body, { before: parseHead, stored: choice(['analytics']) })
            expect(timeline(window)).toEqual([GA_DEFAULT, GA_GRANTED, ...TAG])
        })

        it.each([
            ['a choice', null, acceptAll],
            ['a page load with the choice stored', choice(['analytics']), () => {}],
        ])('the update precedes the external Google tag on %s', (_, storedChoice, act) => {
            const seen = []
            const window = load(body, {
                stored: storedChoice,
                before: (window) => {
                    parseHead(window)
                    window.document.addEventListener('load', (event) => {
                        if (event.target.getAttribute?.('src')?.includes('googletagmanager')) seen.push(layer(window))
                    }, true)
                },
            })
            act(window)
            expect(seen).toEqual([[GA_DEFAULT, GA_GRANTED]])
        })
    })
})
