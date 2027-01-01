import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { $ } from '@nera-static/test-utils'
import { buildAppConsent } from '../src/app-consent.js'
import { normalizeConfig } from '../src/config.js'
import { inertStartTag, renderControls, renderPlaceholder, wrapperStart } from '../src/placeholder.js'
import { findLiveGatedEmbeds, hasEmbed, matchHost, rewriteEmbeds, srcHost } from '../src/rewrite.js'
import { getMetaData } from '../index.js'

const CONFIG = {
    privacy_url: '/privacy.html',
    categories: [
        {
            id: 'media',
            services: [
                {
                    name: 'YouTube',
                    provider: 'Google Ireland Limited, Dublin',
                    purpose: 'Shows embedded videos.',
                    privacy_url: 'https://policies.google.com/privacy',
                    hosts: ['youtube.com', 'youtube-nocookie.com'],
                },
                {
                    name: 'Google Maps',
                    provider: 'Google Ireland Limited, Dublin',
                    purpose: 'Shows maps.',
                    hosts: ['maps.google.com'],
                },
            ],
        },
        {
            id: 'analytics',
            services: [
                {
                    name: 'Google',
                    provider: 'Google <Ireland> & "Co"',
                    purpose: 'Counts.',
                    hosts: ['google.com'],
                },
            ],
        },
    ],
}

let consent
const context = (lang = 'en') => ({
    hosts: consent.hosts,
    locale: consent.locales[lang],
})

beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    consent = buildAppConsent(normalizeConfig(CONFIG), { app: { lang: 'en' }, pagesData: [{ meta: { lang: 'de' } }] })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('srcHost', () => {
    it('returns the host a browser would request', () => {
        expect(srcHost('https://www.YouTube.com/embed/x')).toBe('www.youtube.com')
        expect(srcHost('//www.youtube.com/embed/x')).toBe('www.youtube.com')
        expect(srcHost('http://youtube.com.:80/x')).toBe('youtube.com')
        expect(srcHost('  https://youtube.com/x  ')).toBe('youtube.com')
        expect(srcHost('https://user@youtube.com/x')).toBe('youtube.com')
        expect(srcHost('\\\\youtube.com/x')).toBe('youtube.com')
        expect(srcHost('\thttps://you\ntube.com/x')).toBe('youtube.com')
    })

    it('finds the host of a scheme-only URL, whichever scheme the site uses', () => {
        // Relative on a page of the same scheme, absolute on the other one.
        expect(srcHost('https:youtube.com/x')).toBe('youtube.com')
        expect(srcHost('http:youtube.com/x')).toBe('youtube.com')
    })

    it('returns null for URLs that stay on the site or have no host', () => {
        expect(srcHost('/embed/x')).toBeNull()
        expect(srcHost('embed/x')).toBeNull()
        expect(srcHost('data:text/html,hi')).toBeNull()
        expect(srcHost('about:blank')).toBeNull()
        expect(srcHost(undefined)).toBeNull()
        expect(srcHost('https://')).toBeNull()
    })
})

describe('matchHost', () => {
    it('matches the host and its subdomains, never a lookalike', () => {
        expect(matchHost('youtube.com', consent.hosts)?.service).toBe('YouTube')
        expect(matchHost('www.youtube.com', consent.hosts)?.service).toBe('YouTube')
        expect(matchHost('notyoutube.com', consent.hosts)).toBeNull()
        expect(matchHost('youtube.com.evil.example', consent.hosts)).toBeNull()
        expect(matchHost(null, consent.hosts)).toBeNull()
    })

    it('prefers the most specific configured host', () => {
        expect(matchHost('maps.google.com', consent.hosts)).toMatchObject({ category: 'media', service: 'Google Maps' })
        expect(matchHost('www.google.com', consent.hosts)).toMatchObject({ category: 'analytics' })
    })
})

describe('rewriteEmbeds', () => {
    const IFRAME = '<iframe width="560" height="315" src="https://www.youtube-nocookie.com/embed/abc?a=1&amp;b=2" title="A video" allowfullscreen></iframe>'

    it('replaces a matched iframe with the placeholder and keeps no live src', () => {
        const out = rewriteEmbeds(`<p>Intro</p>\n${IFRAME}\n`, context())
        const doc = $(out)
        const iframe = doc('iframe')
        expect(iframe.attr('src')).toBeUndefined()
        expect(iframe.attr('data-consent-src')).toBe('https://www.youtube-nocookie.com/embed/abc?a=1&b=2')
        expect(iframe.attr('data-consent')).toBe('media')
        expect(iframe.is('[hidden]')).toBe(true)
        expect(iframe.attr('title')).toBe('A video')
        expect(iframe.attr('width')).toBe('560')
        expect(iframe.is('[allowfullscreen]')).toBe(true)
        const embed = doc('.nera-consent-embed')
        expect(embed.attr('data-consent')).toBe('media')
        expect(embed.is('[data-consent-embed]')).toBe(true)
        expect(doc('[data-consent-load]').text()).toBe('Load YouTube')
        expect(doc('[data-consent-open]').text()).toBe('Privacy settings')
        expect(doc('.nera-consent-embed__privacy').attr('href')).toBe('https://policies.google.com/privacy')
        expect(doc('.nera-consent-embed__text').html()).toBe(
            'This content is provided by YouTube. Loading it connects to <strong>Google Ireland Limited, Dublin</strong>.',
        )
    })

    it('leaves everything else byte-identical', () => {
        // Markup a parser would normalise on re-serialisation: entities, an
        // unquoted attribute, a void element without slash, odd spacing,
        // upper-case tags, a comment, and an ungated iframe.
        const before = '<p class=x>a &amp; b &#169; &copy;<br>  <B>c</B></p>\n<!-- note -->\n'
        const between = '\n<IMG SRC="/a.png"  alt=\'q\'>\n<iframe src="https://example.org/x"></iframe>\n'
        const after = '\n<table><td>cell</table>\n'
        const out = rewriteEmbeds(before + IFRAME + between + IFRAME + after, context())

        const placeholder = rewriteEmbeds(IFRAME, context())
        expect(out).toBe(before + placeholder + between + placeholder + after)
        expect(out).toContain('<iframe src="https://example.org/x"></iframe>')
    })

    it('returns a page without a matched iframe as the same string', () => {
        const content = '<p>No embeds &amp; no iframes</p>'
        expect(rewriteEmbeds(content, context())).toBe(content)
        const ungated = '<iframe src="https://example.org/x"></iframe><iframe src="/local.html"></iframe><iframe></iframe>'
        expect(rewriteEmbeds(ungated, context())).toBe(ungated)
        expect(rewriteEmbeds(content, { ...context(), hosts: [] })).toBe(content)
    })

    it('gates subdomain, protocol-relative, upper-case and trailing-dot sources', () => {
        const sources = [
            '//www.youtube.com/embed/x',
            'https://m.youtube.com/embed/x',
            'HTTPS://WWW.YOUTUBE.COM/embed/x',
            'https://youtube.com./embed/x',
            ' https://youtube.com/embed/x',
        ]
        for (const src of sources) {
            const out = rewriteEmbeds(`<iframe src="${src}"></iframe>`, context())
            expect($(out)('iframe').attr('src'), src).toBeUndefined()
            expect($(out)('iframe').attr('data-consent-src'), src).toBe(src)
        }
    })

    it('gates iframes inside noscript, template and svg, and unclosed ones', () => {
        const html = [
            '<noscript><iframe src="https://youtube.com/a"></iframe></noscript>',
            '<template><iframe src="https://youtube.com/b"></iframe></template>',
            '<svg><foreignObject><iframe src="https://youtube.com/c"></iframe></foreignObject></svg>',
            '<p>x</p><IFRAME SRC="https://youtube.com/d">rest',
        ].join('\n')
        const out = rewriteEmbeds(html, context())
        expect(out).not.toMatch(/\ssrc=/i)
        expect(out.match(/data-consent-embed/g)).toHaveLength(4)
        expect(out).toContain('<p>x</p>')
        expect(out).toMatch(/hidden>rest<\/iframe>/)
    })

    it('decodes entities in src before matching', () => {
        const out = rewriteEmbeds('<iframe src="https&#58;//youtube.com/x"></iframe>', context())
        expect(out).not.toMatch(/\ssrc=/)
    })

    it('is idempotent: a placeholder has no live src left to rewrite', () => {
        const once = rewriteEmbeds(IFRAME, context())
        expect(rewriteEmbeds(once, context())).toBe(once)
    })

    it('uses the page language and the service of the matched host', () => {
        const out = rewriteEmbeds('<iframe src="https://maps.google.com/x"></iframe>', context('de'))
        const doc = $(out)
        expect(doc('.nera-consent-embed').attr('data-consent')).toBe('media')
        expect(doc('[data-consent-load]').text()).toBe('Google Maps laden')
        expect(doc('.nera-consent-embed__text').text()).toContain('Google Ireland Limited, Dublin')
        // Google Maps has no privacy_url: no link.
        expect(doc('.nera-consent-embed__privacy')).toHaveLength(0)
    })

    it('escapes service and provider texts', () => {
        const out = rewriteEmbeds('<iframe src="https://google.com/x"></iframe>', context())
        expect(out).toContain('<strong>Google &lt;Ireland&gt; &amp; &quot;Co&quot;</strong>')
    })

    it('prefixes base_path on a root-absolute src in the renderer (D8), never on a gated one', () => {
        const service = { name: 'S', provider: 'P', privacyUrl: null }
        const texts = consent.locales.en.texts
        const local = renderPlaceholder({ category: 'media', src: '/embed/x', service, texts, basePath: '/sub' })
        expect($(local)('iframe').attr('data-consent-src')).toBe('/sub/embed/x')
        // `/\host/x` is root-absolute to a string test but reaches the host in
        // a browser; the rewrite passes no base_path, so it stays as written.
        const app = { lang: 'en', basePath: '/sub', consent }
        const pagesData = [
            { content: '<iframe src="/\\youtube.com/x"></iframe>', meta: {} },
            { content: IFRAME, meta: {} },
        ]
        const [backslash, absolute] = getMetaData({ app, pagesData })
        expect($(backslash.content)('iframe').attr('data-consent-src')).toBe('/\\youtube.com/x')
        expect($(absolute.content)('iframe').attr('data-consent-src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\//)
    })

    it('drops srcdoc from a gated iframe', () => {
        const out = rewriteEmbeds('<iframe srcdoc="<p>hi</p>" src="https://youtube.com/x" title="t"></iframe>', context())
        const iframe = $(out)('iframe')
        expect(iframe.attr('srcdoc')).toBeUndefined()
        expect(out).not.toMatch(/srcdoc/i)
        expect(iframe.attr('title')).toBe('t')
    })
})

describe('rewriteEmbeds — media (ROADMAP "Gated media")', () => {
    // Any loading attribute still live, wherever it sits.
    const LIVE = /\s(?:src|data|poster|srcset)=/i
    const controls = (lang = 'en') => {
        const locale = consent.locales[lang]
        const service = locale.categories[0].services[0]
        return renderControls({ service, texts: locale.texts }) + '</div>'
    }

    it('gates an <embed>: inert src, wrapper and controls around it', () => {
        const out = rewriteEmbeds('<p>a</p><embed type="video/mp4" src="https://youtube.com/v.mp4" width="400" /><p>b</p>', context())
        expect(out).toBe(
            '<p>a</p>' +
            wrapperStart('media') +
            '<embed data-consent="media" type="video/mp4" data-consent-src="https://youtube.com/v.mp4" width="400" hidden>' +
            controls() +
            '<p>b</p>',
        )
    })

    it('gates an <object> and keeps its fallback content', () => {
        const out = rewriteEmbeds('<object data="https://youtube.com/o" type="text/html"><p>Fallback &amp; more</p></object>', context())
        expect(out).toBe(
            wrapperStart('media') +
            '<object data-consent="media" data-consent-data="https://youtube.com/o" type="text/html" hidden><p>Fallback &amp; more</p></object>' +
            controls(),
        )
    })

    it('gates a <video> with its poster, every <source> and every <track>', () => {
        const html =
            '<VIDEO controls poster="https://youtube.com/p.jpg">' +
            '<source src="https://youtube.com/v.webm" type="video/webm">' +
            '<source src="/v.mp4" type="video/mp4">' +
            '<track src="https://youtube.com/c.vtt" kind="captions" srclang="en">' +
            'Your browser cannot play it.</VIDEO>'
        expect(rewriteEmbeds(html, context())).toBe(
            wrapperStart('media') +
            '<video data-consent="media" controls data-consent-poster="https://youtube.com/p.jpg" hidden>' +
            '<source data-consent-src="https://youtube.com/v.webm" type="video/webm">' +
            '<source data-consent-src="/v.mp4" type="video/mp4">' +
            '<track data-consent-src="https://youtube.com/c.vtt" kind="captions" srclang="en">' +
            'Your browser cannot play it.</video>' +
            controls(),
        )
    })

    it('gates media whose only gated URL is a poster, a <source>, a <track> or a srcset candidate', () => {
        const cases = [
            '<video src="/own.mp4" poster="//www.youtube.com/p.jpg"></video>',
            '<video><source src="/own.mp4"><source src="https://youtube.com/v.mp4"></video>',
            '<video src="/own.mp4"><track src="https://youtube.com/c.vtt"></video>',
            '<audio><source srcset="https://example.org/a.mp3 1x, https://youtube.com/b.mp3 2x"></audio>',
            '<audio src="https://youtube.com/a.mp3"></audio>',
        ]
        for (const html of cases) {
            const out = rewriteEmbeds(html, context())
            expect(out, html).not.toMatch(LIVE)
            expect(out.match(/data-consent-embed/g), html).toHaveLength(1)
        }
        const audio = rewriteEmbeds(cases[3], context())
        expect($(audio)('source').attr('data-consent-srcset')).toBe('https://example.org/a.mp3 1x, https://youtube.com/b.mp3 2x')
    })

    it('reads srcset candidates as a browser does: a comma inside a URL does not split it', () => {
        const gated = '<audio><source srcset="https://youtube.com/a.mp3?t=1,2 1x, https://example.org/b.mp3 2x"></audio>'
        expect(rewriteEmbeds(gated, context())).not.toMatch(LIVE)
        // One URL on example.org (no whitespace before the second scheme): a
        // browser never requests youtube.com for it.
        const own = '<audio><source srcset="https://example.org/a.mp3?u=1,https://youtube.com/b.mp3 1x"></audio>'
        expect(rewriteEmbeds(own, context())).toBe(own)
    })

    it('leaves own-host and ungated media byte-identical', () => {
        const html =
            '<video src="/v.mp4" poster="/p.jpg"><source src="https://example.org/x.mp4"><track src="c.vtt"></video>' +
            '<audio src="a.mp3"></audio><embed src="/doc.pdf"><object data="https://example.org/x"><p>f</p></object>' +
            '<picture><source srcset="https://youtube.com/i.webp"><img src="/i.jpg" alt=""></picture>'
        expect(rewriteEmbeds(html, context())).toBe(html)
    })

    it('gates nested elements in fallback content, each with its own placeholder', () => {
        const html = '<object data="https://youtube.com/o"><iframe src="https://maps.google.com/m"></iframe></object>'
        const out = rewriteEmbeds(html, context())
        expect(out).not.toMatch(LIVE)
        const doc = $(out)
        expect(doc('[data-consent-embed]')).toHaveLength(2)
        expect(doc('object > [data-consent-embed] > iframe').attr('data-consent-src')).toBe('https://maps.google.com/m')
        expect(doc('[data-consent-embed] > object').attr('data-consent-data')).toBe('https://youtube.com/o')
    })

    it('closes unclosed nested media innermost first', () => {
        const out = rewriteEmbeds('<p>x</p><video src="https://youtube.com/v"><audio src="https://youtube.com/a">rest', context())
        expect(out).toBe(
            '<p>x</p>' +
            wrapperStart('media') + '<video data-consent="media" data-consent-src="https://youtube.com/v" hidden>' +
            wrapperStart('media') + '<audio data-consent="media" data-consent-src="https://youtube.com/a" hidden>' +
            'rest</audio>' + controls() + '</video>' + controls(),
        )
        expect($(out)('video > [data-consent-embed] > audio')).toHaveLength(1)
    })

    it('gates media inside noscript and template, and is idempotent', () => {
        const html = '<noscript><video src="https://youtube.com/v"></video></noscript><template><embed src="https://youtube.com/e"></template>'
        const once = rewriteEmbeds(html, context())
        expect(once).not.toMatch(LIVE)
        expect(once.match(/data-consent-embed/g)).toHaveLength(2)
        expect(rewriteEmbeds(once, context())).toBe(once)
    })

    it('drops attributes that would contradict the inert form', () => {
        const out = rewriteEmbeds('<embed hidden data-consent="x" data-consent-src="/old" src="https://youtube.com/e" title="t">', context())
        expect($(out)('embed').get(0).attribs).toEqual({
            'data-consent': 'media',
            'data-consent-src': 'https://youtube.com/e',
            title: 't',
            hidden: '',
        })
    })

    it('throws on media loading from more than one category', () => {
        const html = '<video poster="https://google.com/p.jpg"><source src="https://youtube.com/v.mp4"></video>'
        expect(() => rewriteEmbeds(html, context())).toThrow(new RegExp(
            '^a <video> loads from services of the categories analytics, media; ' +
            'one consent category cannot gate it — split it into one element per category$',
        ))
    })

    it('gates one element over two services of one category', () => {
        const html = '<video poster="https://maps.google.com/p.jpg"><source src="https://www.youtube.com/v.mp4"></video>'
        expect($(rewriteEmbeds(html, context()))('video').attr('data-consent')).toBe('media')
    })
})

describe('rewriteEmbeds on an unclosed element in a <template>', () => {
    it('never repeats the original start tag', () => {
        const html = '<template><object data="https://www.youtube.com/embed/abc">'
        const hosts = [{ category: 'media', service: 'YouTube', host: 'youtube.com' }]
        const locale = { ...context().locale, categories: [{ id: 'media', services: [{ name: 'YouTube' }] }] }
        const out = rewriteEmbeds(html, { hosts, locale })
        expect(out.match(/<object/g)).toHaveLength(1)
        expect(out).not.toMatch(/<object data=/)
        expect(findLiveGatedEmbeds(out, hosts)).toEqual([])
    })
})

describe('inertStartTag', () => {
    it('renames the loading attributes of each tag in place', () => {
        expect(inertStartTag('object', { data: 'd', type: 't' }, 'm')).toBe('<object data-consent="m" data-consent-data="d" type="t" hidden>')
        expect(inertStartTag('source', { srcset: 'a 1x', src: 'b', media: '(x)' })).toBe('<source data-consent-srcset="a 1x" data-consent-src="b" media="(x)">')
        expect(inertStartTag('track', { src: 's', hidden: '' })).toBe('<track data-consent-src="s" hidden>')
        expect(inertStartTag('video', { title: '"q"' }, 'm')).toBe('<video data-consent="m" title="&quot;q&quot;" hidden>')
    })
})

describe('findLiveGatedEmbeds', () => {
    it('finds a gated iframe the parser drops inside <select>', () => {
        const html = '<select><iframe src="https://www.youtube.com/x"></iframe></select>'
        expect(rewriteEmbeds(html, context())).toBe(html)
        expect(findLiveGatedEmbeds(html, consent.hosts)).toEqual([{ tag: 'iframe', host: 'www.youtube.com' }])
    })

    it('never reports the rewrite\'s own placeholders', () => {
        const html = [
            '<p>x</p>',
            '<iframe width="560" src="https://youtube.com/a" title="a > b" srcdoc="x"></iframe>',
            '<IFRAME SRC=//maps.google.com/b>',
        ].join('')
        const out = rewriteEmbeds(html, context())
        expect(out.match(/data-consent-embed/g)).toHaveLength(2)
        expect(findLiveGatedEmbeds(out, consent.hosts)).toEqual([])
    })

    it('reads attributes as a browser does and ignores ungated hosts', () => {
        expect(findLiveGatedEmbeds('<iframe title=\'>\' src="https&#58;//youtube.com/x">', consent.hosts)).toEqual([{ tag: 'iframe', host: 'youtube.com' }])
        expect(findLiveGatedEmbeds('<iframe src="https://example.com/x" data-src="https://youtube.com/">', consent.hosts)).toEqual([])
        expect(findLiveGatedEmbeds('<iframe src="/local" src="https://youtube.com/">', consent.hosts)).toEqual([])
        expect(findLiveGatedEmbeds('<iframes src="https://youtube.com/">', consent.hosts)).toEqual([])
        // A quote inside an unquoted value is a literal, not the start of a value.
        const swallow = '<select><iframe title=a"b src=/x></iframe><iframe src="https://youtube.com/"></iframe></select>'
        expect(findLiveGatedEmbeds(swallow, consent.hosts)).toEqual([{ tag: 'iframe', host: 'youtube.com' }])
    })
    it('finds gated media the parser drops inside <select>, one entry per tag', () => {
        const html =
            '<select><video src="https://youtube.com/v" poster="https://youtube.com/p"></video>' +
            '<embed src="https://youtube.com/e"><object data="https://youtube.com/o"></object>' +
            '<audio src="/own.mp3"></audio></select>'
        expect(rewriteEmbeds(html, context())).toBe(html)
        expect(findLiveGatedEmbeds(html, consent.hosts)).toEqual([
            { tag: 'video', host: 'youtube.com' },
            { tag: 'embed', host: 'youtube.com' },
            { tag: 'object', host: 'youtube.com' },
        ])
    })
})

describe('renderPlaceholder', () => {
    it('drops attributes it sets itself and keeps the rest in order', () => {
        const html = renderPlaceholder({
            category: 'media',
            src: 'https://youtube.com/x',
            service: { name: 'S', provider: 'P', privacyUrl: null },
            texts: consent.locales.en.texts,
            attributes: { SRC: 'x', title: 'T "q"', 'data-consent': 'other', SrcDoc: '<p>x</p>', loading: 'lazy', hidden: '' },
        })
        expect(html).toContain(
            '<iframe data-consent="media" data-consent-src="https://youtube.com/x" title="T &quot;q&quot;" loading="lazy" hidden></iframe>',
        )
    })

    it('fixes the placeholder element list (ROADMAP "Gated iframes")', () => {
        const html = renderPlaceholder({
            category: 'media',
            src: 'https://youtube.com/x',
            service: { name: 'S', provider: 'P', privacyUrl: 'https://p.example/privacy' },
            texts: consent.locales.en.texts,
        })
        const doc = $(html)
        expect(doc('.nera-consent-embed').children().map((_, el) => el.tagName).get()).toEqual(['iframe', 'div'])
        expect(
            doc('.nera-consent-embed__placeholder')
                .children()
                .map((_, el) => el.attribs.class)
                .get(),
        ).toEqual([
            'nera-consent-embed__text',
            'nera-consent-embed__load',
            'nera-consent-embed__privacy',
            'nera-consent-embed__settings',
        ])
        expect(doc('.nera-consent-embed__privacy').attr('rel')).toBe('noopener')
    })
})

describe('getMetaData', () => {
    it('rewrites only pages with a gated iframe, in each page language', () => {
        const app = { lang: 'en', consent }
        const plain = { content: '<p>Plain</p>', meta: {} }
        const en = { content: '<iframe src="https://youtube.com/x"></iframe>', meta: {} }
        const de = { content: '<iframe src="https://youtube.com/x"></iframe>', meta: { lang: 'de' } }
        const fr = { content: '<iframe src="https://youtube.com/x"></iframe>', meta: { lang: 'fr' } }
        const pagesData = [plain, en, de, fr]

        const result = getMetaData({ app, pagesData })
        expect(console.warn).not.toHaveBeenCalled()
        expect(result).toHaveLength(4)
        expect(result[0]).toBe(plain)
        expect(result[1]).not.toBe(en)
        expect(result[1].meta).toBe(en.meta)
        expect(en.content).toBe('<iframe src="https://youtube.com/x"></iframe>')
        expect($(result[1].content)('[data-consent-load]').text()).toBe('Load YouTube')
        expect($(result[2].content)('[data-consent-load]').text()).toBe('YouTube laden')
        // A language without a locale falls back to en.
        expect($(result[3].content)('[data-consent-load]').text()).toBe('Load YouTube')
    })

    it('warns with page and host when a gated iframe escapes the rewrite', () => {
        const app = { lang: 'en', consent }
        const content = '<select><iframe src="https://youtube.com/x"></iframe></select>'
        const page = { content, meta: { href: '/form.html' } }
        expect(getMetaData({ app, pagesData: [page] })[0]).toBe(page)
        expect(console.warn).toHaveBeenCalledTimes(1)
        expect(console.warn.mock.calls[0][0])
            .toMatch(/^⚠️ plugin-consent: \/form\.html: an <iframe> from youtube\.com escaped the rewrite/)
    })

    it('names the page in media warnings, and offers the mixin for iframes only', () => {
        const app = { lang: 'en', consent }
        const pagesData = [
            { content: '<select><embed src="https://youtube.com/e"></select>', meta: { href: '/a.html' } },
        ]
        getMetaData({ app, pagesData })
        const messages = console.warn.mock.calls.map(([message]) => message)
        expect(messages).toHaveLength(1)
        expect(messages[0]).toMatch(/^⚠️ plugin-consent: \/a\.html: an <embed> from youtube\.com escaped the rewrite /)
        expect(messages[0]).toMatch(/ — move it out$/)
    })

    it('fails the build with the page on mixed-category media', () => {
        const app = { lang: 'en', consent }
        const pagesData = [
            { content: '<p>ok</p>', meta: { href: '/a.html' } },
            {
                content: '<video poster="https://google.com/p"><source src="https://youtube.com/v"></video>',
                meta: { href: '/b.html' },
            },
        ]
        expect(() => getMetaData({ app, pagesData })).toThrow(new RegExp(
            '^plugin-consent: /b\\.html: a <video> loads from services of the categories analytics, media; ' +
            'one consent category cannot gate it',
        ))
        expect(console.warn).not.toHaveBeenCalled()
    })

    it('is deterministic', () => {
        const app = { lang: 'en', consent }
        const pagesData = [{ content: '<p>a</p><iframe src="https://youtube.com/x" title="t"></iframe>', meta: {} }]
        expect(getMetaData({ app, pagesData })[0].content).toBe(getMetaData({ app, pagesData })[0].content)
    })
})

describe('hasEmbed', () => {
    it('detects an iframe tag in any case', () => {
        expect(hasEmbed('<IFRAME src=x>')).toBe(true)
        expect(hasEmbed('<p>no</p>')).toBe(false)
        expect(hasEmbed(null)).toBe(false)
    })
})
