import fs from 'node:fs'
import path from 'node:path'
import { load } from 'cheerio'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildSite, makeSite, readPublic } from '@nera-static/test-utils'

// End to end through core's real pipeline (ROADMAP slice 2): a throwaway site
// in a temp dir loads this repo's index.js as a local plugin, and `run()`
// builds it with core's own markdown-it (`html: true`, so pasted iframes
// survive), its base_path pass and the `getAssets` copy into public/.

const ENTRY = path.resolve(import.meta.dirname, '../index.js')

const CONSENT_YAML = `privacy_url: /privacy.html
categories:
    - id: media
      services:
          - name: YouTube
            provider: Google Ireland Limited, Dublin
            purpose: Shows embedded videos.
            privacy_url: https://policies.google.com/privacy
            hosts: [youtube.com, youtube-nocookie.com]
`

const VIDEO = [
    '---',
    'title: Video',
    'layout: layout.pug',
    'lang: de',
    '---',
    'Before the **video**.',
    '',
    '<iframe width="560" height="315" src="https://www.youtube-nocookie.com/embed/abc" title="Demo" allowfullscreen></iframe>',
    '',
    '<iframe src="//www.youtube.com/embed/def"></iframe>',
    '',
    '<iframe src="https://example.org/map"></iframe>',
    '',
    'After the video.',
    '',
].join('\n')

const site = (appYaml) =>
    makeSite({
        plugins: { consent: ENTRY },
        files: {
            'config/app.yaml': appYaml,
            'config/consent.yaml': CONSENT_YAML,
            'pages/video.md': VIDEO,
            'pages/plain.md': '---\ntitle: Plain\nlayout: layout.pug\n---\nNo embeds.\n',
        },
    })

describe.each([
    ['a root-served site', ''],
    ['a site with base_path', '/sub'],
])('%s with a gated embed', (_, basePath) => {
    let root
    let warnings

    beforeAll(async () => {
        root = site(`name: Demo\nlang: en\n${basePath ? `base_path: ${basePath}\n` : ''}`)
        ;({ warnings } = await buildSite(root))
    }, 60_000)

    it('builds without warnings', () => {
        expect(warnings).toEqual([])
    })

    it('leaves no live src on a gated iframe in the built HTML', () => {
        const html = readPublic(root, 'video.html')
        expect(html).not.toMatch(/\ssrc="[^"]*youtube/)
        const $ = load(html)
        expect($('[data-consent-embed]')).toHaveLength(2)
        expect($('iframe[data-consent]').map((_, el) => $(el).attr('data-consent-src')).get()).toEqual([
            'https://www.youtube-nocookie.com/embed/abc',
            '//www.youtube.com/embed/def',
        ])
        expect($('iframe[data-consent]').first().attr('title')).toBe('Demo')
    })

    it('renders the placeholder in the page language', () => {
        const $ = load(readPublic(root, 'video.html'))
        expect($('[data-consent-load]').first().text()).toBe('YouTube laden')
    })

    it('keeps ungated iframes and the surrounding content', () => {
        const $ = load(readPublic(root, 'video.html'))
        expect($('iframe[src="https://example.org/map"]')).toHaveLength(1)
        expect($('main > p').first().html()).toBe('Before the <strong>video</strong>.')
        expect($('main > p').last().text()).toBe('After the video.')
        expect(readPublic(root, 'plain.html')).not.toContain('nera-consent')
    })

    it('copies the runtime to public/_nera/', () => {
        const dir = path.join(root, 'public', '_nera')
        expect(fs.readdirSync(dir).sort()).toEqual(['consent.css', 'consent.js'])
    })
})
