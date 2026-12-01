# @nera-static/plugin-consent

[![Test](https://github.com/seebaermichi/nera-plugin-consent/actions/workflows/test.yml/badge.svg)](https://github.com/seebaermichi/nera-plugin-consent/actions/workflows/test.yml)
[![npm version](https://img.shields.io/npm/v/@nera-static/plugin-consent)](https://www.npmjs.com/package/@nera-static/plugin-consent)

A plugin for the [Nera](https://github.com/seebaermichi/nera) static site generator that adds a consent banner and a settings dialog, and keeps scripts and embeds inert until the visitor agrees, all configured in `config/consent.yaml`. A site that loads nothing it needs consent for gets only a short info notice.

📖 **Documentation:** [nera.js.org](https://nera.js.org)

> Requires `@nera-static/core` **4.13.0 or later** (see [Compatibility](#-compatibility)).

**The texts this plugin ships are defaults, not legal advice.** The plugin implements a technical floor (below). It does not make your site compliant with any law; check your texts, your services and your privacy policy yourself or with someone qualified to advise you.

## ✨ Features

- A banner with **Accept all, Reject all and Settings** on the first layer, in a fixed order and one shared button style
- A settings dialog (native `<dialog>`) listing every category and service with provider, purpose, cookies and privacy link
- Gated scripts: configured once, emitted inert (`type="text/plain"`) and run only after consent, in document order
- Gated embeds: an `<iframe>`, `<embed>`, `<object>`, `<video>` or `<audio>` from a configured host in your Markdown becomes a two-click placeholder at build time, with no live `src`
- No categories configured → only an info notice ("only technically necessary cookies"), or nothing at all
- Bump `revision` to ask every visitor again
- Optional Google Consent Mode v2 signals (`default` all denied, `update` from the visitor's choice) for sites with Google tags
- German and English texts built in, any other language by config
- A small vanilla runtime and stylesheet, themed through `--nera-consent-*` custom properties, with no third-party library

### What the config cannot change

These hold whatever `config/consent.yaml` says. No key exists that weakens them; a key that tries is warned about and ignored.

- Reject all is on the first layer, as visible and as easy to use as Accept all.
- No category is pre-selected. "Strictly necessary" is the only always-on category; it is implicit and cannot be listed or switched off.
- Nothing gated runs or loads before consent. Every built page starts with gated scripts inert and gated iframes and media without a live loading attribute.
- Consent can be withdrawn at any time through the settings link, without a rebuild.
- A `revision` bump asks every visitor again.

## 🚀 Installation

```bash
nera add consent
```

`nera add` installs the package, copies the documented `config/consent.yaml` into your site and publishes the views to `views/vendor/plugin-consent/` (see [Template Publishing](#️-template-publishing)). By hand:

```bash
npm install @nera-static/plugin-consent
cp node_modules/@nera-static/plugin-consent/config/consent.yaml config/
npx nera-consent
```

Nera detects the plugin on `nera build`. `config/consent.yaml` is optional: without it the site is in notice mode. `nera add` keeps a `config/consent.yaml` that already exists; to start over from the plugin's current default, and discard your edits, copy the file by hand as above.

## 🧩 Usage

Plugins cannot touch layouts, so wiring the views and the runtime into your layout is the one manual step:

```pug
doctype html
html(lang=meta.lang || app.lang)
    head
        link(rel='stylesheet' href='/_nera/consent.css')
        include /vendor/plugin-consent/head
        script(src='/_nera/consent.js' defer)
    body
        main
            != content
        footer
            a(href='/privacy.html' data-consent-open) Privacy settings
        include /vendor/plugin-consent/banner
        include /vendor/plugin-consent/settings
        include /vendor/plugin-consent/notice
```

- `head` emits your configured scripts, inert. Put it inside `<head>`.
- `banner`, `settings` and `notice` go at the end of `<body>`. Each renders only in its own mode, so include all three.
- `consent.js` and `consent.css` are copied to `public/_nera/` on every build and get `base_path` and asset hashing like any other asset. Load the runtime with `defer`.
- While the banner or notice shows, `consent.css` sets `padding-bottom` on `html[data-consent-reserve] body` so the page can scroll clear of it. That rule overrides your own `body` `padding-bottom` for as long as either shows.

Then place the [settings link](#the-settings-link) and, once your site loads something that needs consent, add its categories (see [Configuration](#️-configuration)).

## ⚙️ Configuration

Every key is optional and falls back to a default, with a build warning when a value has the wrong type. Unknown keys are warned about and ignored.

```yaml
# Bump to ask every visitor again (integer ≥ 1). Default: 1.
revision: 1

# Your privacy policy. Root-absolute (base_path is applied) or absolute,
# one URL for all languages or one per language. Without it the banner has
# no privacy link, and the build warns.
privacy_url:
    de: /datenschutz.html
    en: /en/privacy.html

# Show the info notice when there are no categories. Default: true.
# false → no consent UI at all. Ignored, with a warning, once a category exists.
notice: true

# Optional categories, in display order. None → notice mode.
categories:
    - id: analytics                 # [a-z][a-z0-9-]*; `necessary` is reserved
      label: Statistics             # optional for analytics, media, marketing,
                                    # functional (built in); else the id shows
      description: Helps us …       # optional
      services:                     # at least one
          - name: Matomo            # required
            provider: Example GmbH, Berlin   # required
            purpose: Counts visits without profiles.   # required
            privacy_url: https://example.com/privacy   # optional
            cookies:                # optional, listed in the dialog
                - name: _pk_id
                  duration: 13 months
                  purpose: Recognises returning visitors.
            hosts:                  # optional: embed hosts gated by this service
                - matomo.example.com
            scripts:                # optional: emitted gated by the head view
                - src: https://matomo.example.com/matomo.js
                  async: true       # optional: async | defer | module
                - inline: |
                      var _paq = window._paq = window._paq || [];

# Optional text overrides per language (see "Texts").
texts:
    fr:
        banner_title: Cookies et contenus externes

# Google Consent Mode v2 signals (see "Google Consent Mode v2"). Default: false.
google_consent_mode: true
```

`label`, `description`, `purpose`, `privacy_url` and a cookie's `duration` and `purpose` take one text or one text per language (`{ de: …, en: … }`).

What is checked:

- A category needs a valid, unique id and at least one valid service, else it is dropped with a warning. A category with id `necessary` is dropped.
- A service needs `name`, `provider` and `purpose`, else it is dropped. A cookie needs a `name`.
- A host is a bare host name: no scheme, path or port.
- A script has exactly one of `src` and `inline`.
- There are no keys to pre-select a category, to hide, rename, reorder or style a banner button, to list `necessary`, or to change the storage key.

**Adding a service or a category to a site that already shows the banner does not ask returning visitors again by itself — bump `revision`.** Adding the first category to a site in notice mode does ask again.

### Embeds in your pages

Paste the embed code into your Markdown as usual:

```html
<iframe src="https://www.youtube-nocookie.com/embed/abc" title="Our video" width="560" height="315" allowfullscreen></iframe>
```

When the host of its `src` equals a configured `hosts` entry or is a subdomain of it (`www.youtube.com` matches `youtube.com`; `notyoutube.com` does not), the build replaces it with the two-click placeholder below. Everything else in the page stays byte for byte as it was. Iframes from your own site (root-absolute or relative `src`) are never gated.

`<embed>`, `<object>`, `<video>` and `<audio>` are gated the same way when they load from a configured host — through `src`, `data` or `poster`, or for video and audio through a `<source>` or `<track>` child. Their loading attributes become `data-consent-src`, `data-consent-data`, `data-consent-poster` and `data-consent-srcset` until consent, and the same placeholder follows them. An element mixing services of two categories fails the build: split it into one element per category. Images (`<img>`, `<picture>`) are not gated. Details: [Gated media](#gated-media).

A gated iframe loses a `srcdoc` attribute, which would otherwise render before consent. An iframe or media element the build cannot reach, such as one inside a `<select>`, keeps its live `src`; the build warns with the page and the host, so move it out or use the mixin below.

To place an embed in a Pug view instead, use the mixin from the published `embed` view. It renders exactly the same placeholder:

```pug
include /vendor/plugin-consent/embed

+consent-embed({
    category: 'media',
    service: 'YouTube',
    src: 'https://www.youtube-nocookie.com/embed/abc',
    attributes: { title: 'Our video', width: 560, height: 315, allowfullscreen: true },
})
```

Pass the iframe's attributes in `attributes`, not as Pug attributes. `category` and `service` must name a configured service; otherwise the build fails rather than render a live iframe.

"Load YouTube" in a placeholder loads that one embed for the current page view and stores nothing. Lasting consent for the category comes from the banner or the settings dialog, which the placeholder links to.

### Your own gated scripts

Anything you can configure under `scripts` you can also write by hand, anywhere in a page or view, in the same form (see [Markup contract](#markup-contract)). The runtime treats both alike.

## The settings link

Visitors must be able to change or withdraw their choice at any time, so place a link or button that reopens the settings dialog, typically in the footer. Any element with `data-consent-open` does it, without inline JavaScript:

```pug
a(href='/privacy.html' data-consent-open) Privacy settings
```

```html
<button type="button" data-consent-open>Privacy settings</button>
```

On a link, the `href` is the fallback: without the dialog on the page (or without JavaScript) the link simply goes to your privacy page. From your own scripts, call `window.neraConsent.open()`.

The link also receives keyboard focus once a choice hides the banner, so a keyboard user lands next to the way back instead of at the top of the page: the runtime focuses the first visible `data-consent-open` element outside the banner, the dialog and embed placeholders.

## Google Consent Mode v2

Sites that load Google tags (gtag.js, Google Tag Manager) for visitors in the EEA are expected by Google to send Consent Mode v2 signals: a `default` state before any Google tag runs and an `update` once the visitor chooses. The plugin sends both when you turn it on. It is off by default; without the key the plugin writes nothing to `dataLayer`.

```yaml
# The default mapping, restricted to the categories you configure:
#   analytics → analytics_storage
#   marketing → ad_storage, ad_user_data, ad_personalization
google_consent_mode: true

# Or your own mapping, which replaces the default one. A signal may be one
# name or a list.
# google_consent_mode:
#     signals:
#         analytics: [analytics_storage]
#         marketing: [ad_storage, ad_user_data, ad_personalization]
#         functional: functionality_storage
```

Known signals: `ad_storage`, `ad_user_data`, `ad_personalization`, `analytics_storage`, `functionality_storage`, `personalization_storage`, `security_storage`. Each signal belongs to one category.

What is checked: a value that is neither `true`/`false` nor a map, or a `signals` that is not a map, warns and turns the feature off. An unknown signal, the category `necessary`, a category you have not configured, and a signal an earlier category already maps warn and are dropped. When nothing is left to map (always so without categories), the feature is off, with a warning.

What the plugin sends:

- **`default`.** The head view (`views/vendor/plugin-consent/head.pug`) emits one live inline script before the gated scripts: the `dataLayer` / `gtag` stub and `gtag('consent', 'default', …)` with every mapped signal plus `ad_storage`, `ad_user_data`, `ad_personalization` and `analytics_storage` set to `denied`. No signal is ever granted by default. Keep the head include above every Google tag in your layout.
- **`update`.** The runtime sends `gtag('consent', 'update', …)` with every mapped signal `granted` or `denied`, on page load when a valid choice is stored and on every new choice, each time before the granted gated scripts run. Withdrawing a category sends `denied` at once. Without a stored choice nothing is sent, and without the default script on the page the runtime sends no update.

**Basic mode only.** Put the Google tag itself under `scripts` of the service it belongs to, like any other gated script: it stays inert until its category is granted, so Google receives nothing before consent, and the signals tell it what the visitor agreed to once it loads.

```yaml
categories:
    - id: analytics
      services:
          - name: Google Analytics
            provider: Google Ireland Limited, Dublin
            purpose: Counts visits and how pages are used.
            privacy_url: https://policies.google.com/privacy
            scripts:
                - src: https://www.googletagmanager.com/gtag/js?id=G-XXXXXXX
                  async: true
                - inline: |
                      gtag('js', new Date());
                      gtag('config', 'G-XXXXXXX');
google_consent_mode: true
```

**Advanced mode is not configurable.** In Google's advanced mode the tag loads before consent and sends cookieless pings while consent is denied. You could only get it by placing the Google tag ungated in your layout yourself. That sends data to Google (at least the visitor's IP address) before the visitor has chosen anything, and `nera build --check` reports the ungated tag (`privacy-third-party`). The plugin offers no key for it.

Consent Mode does not make Google tags harmless: once a category is granted, the tag loads and sends data to Google as it always does. The signals only tell Google which consent the visitor gave. Name Google in your categories and your privacy policy as for any other service. This section describes what the plugin does, not what the law requires of your site — it is not legal advice.

## Texts and languages

Each text resolves per page language (`meta.lang`, else `app.lang`; surrounding spaces are trimmed, and a blank value counts as absent), first hit wins:

1. `config/consent.yaml` → `texts.<lang>.<key>`
2. `app.translations[<lang>]['consent.<key>']` (your `config/app.yaml` translations)
3. the built-in `<lang>` text (`de`, `en`)
4. the built-in `en` text

| key | English default |
|---|---|
| `banner_title` | Cookies and external content |
| `banner_text` | This site can load content and services from third parties. … |
| `accept_all` / `reject_all` / `settings` | Accept all / Reject all / Settings |
| `dialog_title` / `dialog_text` | Privacy settings / Choose which categories you agree to. … |
| `save` / `close` | Save selection / Close |
| `necessary_label` / `necessary_description` / `always_active` | Strictly necessary / Required for the site to work, … / Always active |
| `service_provider` / `service_purpose` / `service_privacy` | Provider / Purpose / Privacy policy of the provider |
| `cookies_heading` / `cookie_name` / `cookie_duration` / `cookie_purpose` | Cookies / Name / Duration / Purpose |
| `notice_text` / `notice_dismiss` | This site uses only technically necessary cookies. / Got it |
| `placeholder_text` | This content is provided by {service}. Loading it connects to {provider}. |
| `placeholder_load` / `placeholder_settings` | Load {service} / Privacy settings |
| `privacy_link` | Privacy policy |

`{service}` and `{provider}` are filled in per embed. An empty override is warned about and ignored, so no label can be blanked out. Categories with the ids `analytics`, `media`, `marketing` and `functional` have built-in German and English labels and descriptions; a category's own `label` and `description` always win.

A French site, for example:

```yaml
texts:
    fr:
        banner_title: Cookies et contenus externes
        accept_all: Tout accepter
        reject_all: Tout refuser
        settings: Paramètres
```

## JavaScript API

The runtime exposes `window.neraConsent`:

| member | returns | |
|---|---|---|
| `open()` | `undefined` | opens the settings dialog, stored choice ticked |
| `get()` | `{ categories, revision, timestamp, mode }` or `null` | a copy of the current valid choice |
| `has(id)` | boolean | `true` for `necessary`; else whether `id` is granted |

After every stored choice it dispatches `nera-consent:change` on `document`, with the choice as `event.detail`:

```js
document.addEventListener('nera-consent:change', (event) => {
    if (event.detail.categories.includes('analytics')) {
        // start something that is not a gated script
    }
})
```

The choice is stored in `localStorage` under `nera-consent`, as JSON:

```json
{ "categories": ["analytics"], "revision": 1, "timestamp": "2026-10-16T10:00:00.000Z", "mode": "banner" }
```

`timestamp` records when the choice was made. When storage is blocked (a private window, say), the choice holds for the current page view only and the banner shows again on the next one.

## 🛠️ Template Publishing

`nera add consent` publishes the views for you. To publish them by hand, run from the site's root:

```bash
npx nera-consent
```

This copies `banner.pug`, `settings.pug`, `notice.pug`, `head.pug` and `embed.pug` to `views/vendor/plugin-consent/` (`theme/views/vendor/…` on a site with a `theme/` folder). Publishing skips a `vendor/plugin-consent/` folder that already exists, so your edits are never silently overwritten; `npx nera-consent --force` overwrites it. A copy published by an older release keeps its old markup: re-publish after an update to pick up changes to the views.

## 🎨 Styling

The banner, dialog, notice and placeholder are styled by `public/_nera/consent.css` through `--nera-consent-*` custom properties ([Theming](#theming)). Classes are yours to change in your published views; the `data-consent*` attributes of the [Markup contract](#markup-contract) are not.

### Markup contract

The attributes below and the BEM classes are public contract (`@nera-static/validate` 1.6.0 and later read them: `privacy-third-party` skips gated markup, and `privacy-consent-leak` reports an element marked `data-consent` that still loads); renaming any of them is a major release. The runtime binds to the `data-consent*` attributes only, never to classes: restyle or rename classes in your published views freely, but keep every `data-consent*` attribute.

#### Gated scripts

```html
<script type="text/plain" data-consent="analytics" data-src="https://matomo.example.com/matomo.js" async></script>
<script type="text/plain" data-consent="analytics">var _paq = window._paq || [];</script>
<script type="text/plain" data-consent="analytics" data-type="module" data-src="/js/stats.js"></script>
```

- `type="text/plain"` makes the element inert until the runtime activates it.
- `data-consent="<category id>"` — required; the category whose consent activates it.
- `data-src` — the script URL (root-absolute values get `base_path`); absent for an inline script.
- `data-type="module"` — activated as `type="module"`.
- Every other attribute (`async`, `defer`, `integrity`, `crossorigin`, `nonce`, `id`, `data-*` …) is copied to the activated script unchanged.

#### Google Consent Mode default

```html
<script data-consent-google="{&quot;analytics&quot;:[&quot;analytics_storage&quot;]}">window.dataLayer = window.dataLayer || []; function gtag() { dataLayer.push(arguments) } gtag('consent', 'default', {"ad_storage":"denied",…});</script>
```

- `data-consent-google` — JSON map of category id → Consent Mode signals (`app.consent.google.signals`). The runtime sends `gtag('consent', 'update', …)` from it; without this element on the page it sends nothing.
- The script is live (no `type`), emitted by the head include **before** the gated scripts, so the `default` runs before any Google tag.

Only with `google_consent_mode` on (see [Google Consent Mode v2](#google-consent-mode-v2)).

#### Gated iframes

```html
<div class="nera-consent-embed" data-consent-embed data-consent="media">
    <iframe data-consent="media" data-consent-src="https://www.youtube-nocookie.com/embed/abc" title="…" width="560" height="315" allow="…" hidden></iframe>
    <div class="nera-consent-embed__placeholder">
        <p class="nera-consent-embed__text">… connects to <strong>Google Ireland Limited</strong> …</p>
        <button class="nera-consent-embed__load" type="button" data-consent-load>…</button>
        <a class="nera-consent-embed__privacy" href="https://policies.google.com/privacy" rel="noopener">…</a>
        <button class="nera-consent-embed__settings" type="button" data-consent-open>…</button>
    </div>
</div>
```

The build writes it on one line; it is shown indented here.

#### Gated media

```html
<div class="nera-consent-embed" data-consent-embed data-consent="media">
    <video data-consent="media" controls data-consent-poster="https://cdn.example.com/p.jpg" hidden>
        <source data-consent-src="https://cdn.example.com/v.webm" type="video/webm">
        <track data-consent-src="https://cdn.example.com/c.vtt" kind="captions">
        …fallback content…
    </video>
    <div class="nera-consent-embed__placeholder">…the same controls as for an iframe…</div>
</div>
```

- **Which elements.** Besides `<iframe>`, the build gates `<embed>`, `<object>`, `<video>` and `<audio>`. An element is gated when any URL it loads through a loading attribute has a configured host, matched exactly as for iframes: `embed[src]`, `object[data]`, `video[src]`, `video[poster]`, `audio[src]`, and for `<video>` / `<audio>` also their child `<source src>`, `<source srcset>` (every candidate URL) and `<track src>`.
- **Inert form.** Every loading attribute of a gated element and of its `<source>` / `<track>` children is renamed in place to `data-consent-<name>` (`data-consent-src`, `data-consent-data`, `data-consent-poster`, `data-consent-srcset`), own-host ones included, so nothing of the element loads before consent. The element gets `data-consent="<category>"` and `hidden`; children get neither. Every other attribute stays, in source order.
- **Wrapper and controls.** The same `div.nera-consent-embed` wrapper and placeholder as for an iframe; the placeholder follows the element. The element's fallback content is kept as is, except that gated elements inside it are gated in turn, each with its own placeholder.
- **Mixed categories fail the build.** An element whose gated URLs belong to services of different categories cannot be gated by one `data-consent`, so the build fails with the page, the tag and the categories. Split such an element into one per category.
- **Not gated:** `<img>`, `<picture>` and its `<source srcset>`, CSS `url()`, `<link>`. Own-host and relative URLs never gate an element. The `+consent-embed` mixin renders iframes only.
- **Runtime.** Activating a gated element (consent, or its placeholder's load button) drops `hidden`, sets every `data-consent-<name>` back as `<name>` (on a media element its `<source>` / `<track>` children first) and calls `load()` on `<video>` / `<audio>`. A placeholder's load button activates only the element directly in its wrapper, never a gated element nested in that element's fallback.

#### Runtime hooks

| attribute | on | meaning |
|---|---|---|
| `data-consent="<id>"` | gated script, gated iframe or media element, embed wrapper | category that activates it |
| `data-src` | gated script | script URL |
| `data-type="module"` | gated script | activate as a module |
| `data-consent-src` | gated iframe, `<embed>`, `<video>`, `<audio>`, their `<source>` / `<track>` | the `src` |
| `data-consent-data` | gated `<object>` | the `data` URL |
| `data-consent-poster` | gated `<video>` | the `poster` URL |
| `data-consent-srcset` | `<source>` in a gated `<video>` / `<audio>` | the `srcset` |
| `data-consent-embed` | placeholder wrapper | one two-click embed |
| `data-consent-load` | button in a placeholder | load this one embed now |
| `data-consent-open` | any element | open the settings dialog |
| `data-consent-banner` | banner root | carries `data-consent-revision` and `data-consent-categories` (space-separated ids) |
| `data-consent-notice` | notice root | carries `data-consent-revision` |
| `data-consent-dialog` | the settings `<dialog>` | |
| `data-consent-accept-all` / `data-consent-reject-all` | buttons in banner and dialog | grant all / only necessary |
| `data-consent-save` | button in the dialog | store exactly the ticked categories |
| `data-consent-category="<id>"` | checkbox in the dialog | one category |
| `data-consent-dismiss` | "Got it" in the notice | store the notice as seen |
| `data-consent-state="active"` | gated script / iframe / media element, set by the runtime | already activated (never twice) |
| `data-consent-google` | the Consent Mode default `<script>` (head include) | category → signals map the runtime sends `update` from |

#### BEM blocks

`nera-consent` (the banner; `nera-consent--notice` for the notice), `nera-consent-dialog` (the settings dialog) and `nera-consent-embed` (the placeholder). All styling uses `--nera-consent-*` custom properties (see [Theming](#theming)). The elements, as the published views render them:

- **`section.nera-consent`** (`views/banner.pug`, `data-consent-banner`, `aria-labelledby` → the title, rendered `hidden`): `h2.__title#nera-consent-title`, `p.__text` (`banner_text`, then `a.__link` → privacy page, left out without `privacy_url`), `div.__actions` with exactly three `button.__button` in fixed order: Accept all (`data-consent-accept-all`), Reject all (`data-consent-reject-all`), Settings (`data-consent-open`). No modifier on any of them.
- **`section.nera-consent.nera-consent--notice`** (`views/notice.pug`, `data-consent-notice`, `aria-labelledby` → its text, rendered `hidden`): `p.__text#nera-consent-notice-text` (`notice_text` + `a.__link`), `div.__actions` with one `button.__button` (`data-consent-dismiss`).
- **`dialog.nera-consent-dialog`** (`views/settings.pug`, `data-consent-dialog`, `aria-labelledby` → its title): one `form.__form[method=dialog]` holding `button.__close[type=submit]` (× with `aria-label`/`title` = `close`), `h2.__title#nera-consent-dialog-title`, `p.__text` (+ `a.__link`), then one `div.__category` per category: first `necessary` (its checkbox `checked disabled`, no `data-consent-category`, `span.__status` "(Always active)"), then each configured one: `label.__label` wrapping `input.__checkbox[type=checkbox][data-consent-category]` (never `checked` in the markup) and the label text, `p.__description` when there is one, and per service `div.__service` with `h3.__service-name`, `dl.__details` (provider, purpose), `p > a.__link` (the service's privacy link, when set) and `table.__table` (caption `cookies_heading`, columns name/duration/purpose; only when the service lists cookies). Last `div.__actions` with three `button.__button`: Accept all, Reject all, Save selection (`data-consent-save`).
- **`div.nera-consent-embed`**: the placeholder under [Gated iframes](#gated-iframes) (`views/embed.pug` renders it too).

`views/head.pug` emits no classes: only the [Google Consent Mode default](#google-consent-mode-default) script (when on) and the gated `<script>` elements of [Gated scripts](#gated-scripts), inline code raw with `</script` and `<!--` escaped (`<\/script`, `<\!--`) so it cannot end the element.

### Theming

Every color and size comes from a `--nera-consent-*` custom property with the default as its fallback, so you can set them anywhere, `:root` included, regardless of stylesheet order:

```css
:root {
    --nera-consent-bg: var(--surface);
    --nera-consent-fg: var(--ink);
    --nera-consent-button-bg: var(--accent);
    --nera-consent-button-fg: var(--on-accent);
}
```

| Property | Default | Used for |
| --- | --- | --- |
| `--nera-consent-font` | `inherit` | font of banner, dialog and placeholder |
| `--nera-consent-font-size` | `1rem` | font size |
| `--nera-consent-bg` | `#fff` | banner and dialog background |
| `--nera-consent-fg` | `#1f2937` | banner and dialog text |
| `--nera-consent-border` | `#6b7280` | borders of banner, dialog, categories and placeholder |
| `--nera-consent-radius` | `0.5rem` | corners of banner, dialog, categories and placeholder |
| `--nera-consent-shadow` | `0 0.5rem 2rem rgb(0 0 0 / 0.2)` | banner shadow |
| `--nera-consent-max-width` | `40rem` | banner width |
| `--nera-consent-dialog-width` | `40rem` | dialog width |
| `--nera-consent-z-index` | `1000` | banner stacking |
| `--nera-consent-backdrop` | `rgb(0 0 0 / 0.5)` | dialog backdrop |
| `--nera-consent-button-bg` | `#1f2937` | all buttons (and checkboxes) |
| `--nera-consent-button-fg` | `#fff` | button text |
| `--nera-consent-button-radius` | `0.375rem` | button corners |
| `--nera-consent-link` | `#1d4ed8` | links in banner and dialog |
| `--nera-consent-focus` | `#1d4ed8` | focus ring |
| `--nera-consent-placeholder-bg` | `#f3f4f6` | placeholder background |
| `--nera-consent-placeholder-fg` | `#1f2937` | placeholder text |
| `--nera-consent-placeholder-link` | `#1d4ed8` | placeholder link |
| `--nera-consent-banner-height` | `0` | set by the runtime while the banner shows, so the page can scroll clear of it — do not set it yourself |

Every default text pair reaches a contrast of at least 4.5:1, focus ring and borders at least 3:1. Keep that when you change them. Accept all, Reject all and Settings share one set of button properties on purpose: there is no way to style one of them apart. For dark mode, redefine the properties in your own media query.

## 📊 Generated Output

- **Assets.** `getAssets` copies the runtime to `public/_nera/consent.js` and the stylesheet to `public/_nera/consent.css` on every build; they get `base_path` and asset hashing like any other asset.
- **Pages.** Gated embeds in your Markdown are rewritten to the placeholder of [Gated iframes](#gated-iframes) and [Gated media](#gated-media); every other byte of a page stays as it was. Nothing is added to `meta`.
- **Views.** The published views render the banner, the settings dialog, the notice and the gated scripts of the [Markup contract](#markup-contract), in the page's language.
- **`app.consent`.** The data below, for your own views and your privacy page.

### `app.consent`

`getAppData` adds `app.consent` for your own views and your privacy page, keeping every other `app` key:

```js
app.consent = {
    mode: 'banner',               // 'banner' with ≥ 1 category, else 'notice' ('none' with `notice: false`)
    revision: 1,
    storageKey: 'nera-consent',
    languages: ['de', 'en'],      // app.lang, every meta.lang (trimmed), every `texts` language, always `en`
    locales: {
        de: {
            privacyUrl: '/datenschutz.html',   // base_path applied; null when unset
            texts: { banner_title: '…', /* every key under "Texts and languages" */ },
            categories: [{
                id: 'analytics', label: '…', description: '…',
                services: [{
                    name, provider, purpose, privacyUrl,
                    cookies: [{ name, duration, purpose }],
                }],
            }],
        },
        en: { /* same shape */ },
    },
    scripts: [                    // language-independent, document order
        { category: 'analytics', service: 'Matomo', src: 'https://…', async: true, defer: false, module: false },
        { category: 'analytics', service: 'Matomo', inline: 'var _paq = …', async: false, defer: false, module: false },
    ],
    hosts: [{ category: 'media', service: 'YouTube', host: 'youtube.com' }],
    google: null,                 // or, with google_consent_mode on:
    // google: {
    //     signals: { analytics: ['analytics_storage'] },     // category → signals, category order
    //     defaults: { ad_storage: 'denied', ad_user_data: 'denied',
    //                 ad_personalization: 'denied', analytics_storage: 'denied' },
    // },
}
```

Renaming or restructuring any of these keys is a major release. To list your services on the privacy page:

```pug
- const consentLocale = app.consent.locales[meta.lang || app.lang] || app.consent.locales.en
each category in consentLocale.categories
    h3= category.label
    each service in category.services
        p #{service.name} (#{service.provider}): #{service.purpose}
```

## Known limitations

- **Withdrawing takes effect from the next page load.** A script that already ran cannot be unloaded; the narrower choice is stored at once.
- **Google Consent Mode v2** runs in basic mode only; advanced mode (the tag loading before consent) is not configurable, see [Google Consent Mode v2](#google-consent-mode-v2).
- The plugin sees your pages' content, not your layout: iframes written directly into a Pug view are not rewritten. Use the `+consent-embed` mixin there.
- `<object>` URLs given only through `<param name="movie">` (or `src`, `url`, `code`) are not gated; give the `<object>` a `data` attribute.
- A gated `<video>`, `<audio>` or `<embed>` written inline in a Markdown paragraph ends up inside `<p>`, and the browser splits that paragraph around the placeholder (extra spacing only). Put its opening tag alone on a line, after a blank line, so Markdown keeps it as a block.

## 🧩 Compatibility

- **`@nera-static/core` 4.13.0 or later** (the `getAssets` hook, which copies the runtime into `public/`). On an older core the build stops with a message naming the required version. With `notice: false` and no categories the check is skipped.
- Node.js 22.12.0 or later, like `@nera-static/core`.
- `@nera-static/validate`: `nera build --check` reports an embed or script that is still ungated (`privacy-third-party`); gated ones are not reported.

## 🧪 Development

```bash
npm install
npx vitest run
npm run lint
```

`npm run test:watch` runs Vitest in watch mode. `npm run lint` runs [`nera-stan`](https://www.npmjs.com/package/@nera-static/stan), the Nera style check. The runtime tests run in happy-dom; the fixture tests build `test/site/` with the real `@nera-static/core` in a temp directory and check the output with `@nera-static/validate`.

## 🤝 Contributing

See the [Nera contributing guide](https://github.com/seebaermichi/nera/blob/main/CONTRIBUTING.md) and the [style guide](https://nera.js.org/docs/style-guide/).

## 📦 License

MIT, see [LICENSE](LICENSE).
