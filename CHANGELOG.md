# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.1] - 2027-01-01

### Changed

-   The page's HTML is read with `parse5`, through `@nera-static/plugin-utils/dom` (`^1.21.0`), instead of `cheerio`, whose current release depends on a vulnerable `domutils`. What is held back until consent, and the markup around it, stay the same.

## [2.0.0] - 2026-12-01

### Removed

-   **BREAKING**: the `nera-consent-config` binary (`bin/publish-config.js`) and the `publish-config` script. `nera add consent` copies the default `config/consent.yaml` into a site that has none; to replace an existing one, copy `node_modules/@nera-static/plugin-consent/config/consent.yaml` by hand. `nera-consent`, which publishes the views, stays.
-   **BREAKING**: the package entry exports only the hooks `getAppData`, `getMetaData` and `getAssets`; the internal `ASSET_FILES` list is no longer exported.

### Changed

-   Requires Node.js 22.12.0 or later (`engines` was `^20.19.0 || >=22.0.0`). This documents the real floor: `@nera-static/core`, which the plugin runs in, already requires it.
-   The page language is trimmed: `lang: 'de '` counts as `de`, and a `lang` of spaces only as absent (then the site's `lang`, then `en`), in the placeholders `getMetaData` writes, in the keys of `app.consent.locales` and `app.consent.languages`, and in the lookups of the four views `banner`, `settings`, `notice` and `embed`. The rendered markup is unchanged for every page whose `lang` has no surrounding spaces. A copy of the views published by 1.x under `views/vendor/plugin-consent/` keeps the untrimmed lookup, so such a page would get the English texts there: re-publish the views (see Migration).
-   The core version check now runs in `getAppData` (it ran in `getMetaData`), still only when the site shows a consent UI. Its message reads `plugin-consent: @nera-static/core <version> is too old; it needs >= 4.13.0 (the getAssets hook, which ships the consent runtime). Update with …`.
-   A config value that is invalid and has no default to fall back to (such as `privacy_url: '  '`) warns `config/consent.yaml: invalid <key> <value>, ignoring it`; the warning said `using null` before. Every other warning keeps the `⚠️ plugin-consent:` prefix and its text.
-   `consent.css` writes its fallbacks as `#fff` and `0` (was `#ffffff` and `0px`); the computed values are the same.
-   Config, warnings, the core version check, value checks, HTML escaping, `base_path` handling, `srcset` parsing, text lookup per language and the page language come from `@nera-static/plugin-utils` (range `^1.10.0`, was `^1.6.1`). The markup contract, the views' markup and BEM classes, `app.consent`, the runtime's API and storage format and the asset paths are unchanged.
-   README follows the Nera plugin outline: Usage, Template Publishing, Styling (with the markup contract and the theming table), Generated Output (with `app.consent`), Contributing. Every part of the markup contract is still documented there.

### Fixed

-   A key every JavaScript object inherits, such as `constructor:` or `toString:`, in `config/consent.yaml` warns as an unknown key and is ignored; it was accepted silently.
-   A `srcset` in a gated `<video>` or `<audio>` is parsed as the HTML standard reads it: a comma inside a URL (`?t=1,2`) no longer splits it, and a comma with no whitespace before a second URL leaves one URL on the first host, as a browser reads it, instead of gating the element for the second.

### Migration from v1.x

Replace the config binary with `nera add` or a plain copy:

```bash
# before
npx nera-consent-config            # or: npx nera-consent-config --force
# after
nera add consent                   # copies config/consent.yaml when the site has none
cp node_modules/@nera-static/plugin-consent/config/consent.yaml config/   # overwrite, discarding your edits
```

Re-publish the views, so their language lookup matches `app.consent` (keep a copy of your edits first):

```bash
npx nera-consent --force
```

A site that imported `ASSET_FILES` from the package reads the asset paths from `getAssets()` instead.

## [1.1.0] - 2026-11-21

### Added

-   `google_consent_mode` in `config/consent.yaml` (default `false`): Google Consent Mode v2 signals in basic mode. `true` maps `analytics` → `analytics_storage` and `marketing` → `ad_storage`, `ad_user_data`, `ad_personalization`, for the categories the site configures; `signals: { <category>: [<signal>, …] }` replaces that mapping. Unknown signals, `necessary`, unconfigured categories and a signal mapped twice warn and are dropped; with nothing left to map the feature stays off, with a warning.
-   `app.consent.google` (`null` when off, else `{ signals, defaults }`).
-   The head view emits, before the gated scripts, one live inline script with the `dataLayer` / `gtag` stub and `gtag('consent', 'default', …)`, every mapped signal and the four v2 signals `denied`. Its new `data-consent-google` attribute (markup contract) carries the category → signals map.
-   The runtime sends `gtag('consent', 'update', …)` with every mapped signal `granted` or `denied`, on load from a stored choice and on every new choice, each time before the granted gated scripts activate; withdrawing a category sends `denied` at once.
-   README: "Google Consent Mode v2" — configuration, mapping, basic mode with a gated Google tag, why advanced mode is not configurable, and that a granted tag still sends data to Google.

## [1.0.3] - 2026-10-25

### Fixed

-   README: the markup contract names the `@nera-static/validate` release that reads it (1.6.0: `privacy-third-party` skips gated markup, `privacy-consent-leak` reports a marked element that still loads) instead of calling it a coming release.

## [1.0.2] - 2026-10-25

### Fixed

-   README: the gated media rules, the BEM element lists and the full `app.consent` shape are now documented in the README itself, which replaces the links to `ROADMAP.md` (no longer part of the repository); the internal decision ids (D3, D4, D8) are gone from the text.

## [1.0.1] - 2026-10-17

### Fixed

-   README: the markup contract no longer claims `@nera-static/validate` reads it already (that release is still to come), and "Known limitations" names `<object>` URLs given only through `<param>`, and gated media written inline in a Markdown paragraph.

## [1.0.0] - 2026-10-16

### Added

-   `ROADMAP.md`: the plugin's spec — legal floor, decisions, `config/consent.yaml` reference, `app.consent` shape, markup contract, storage format, public JS API, asset paths, slices and open questions.
-   `config/consent.yaml`: `revision`, `privacy_url`, `notice`, `categories` with `services` (`name`, `provider`, `purpose`, `privacy_url`, `cookies`, `hosts`, `scripts`) and `texts`; every key falls back with a warning, unknown keys are ignored, `necessary` and pre-selection cannot be configured. Publish the documented default with `npx nera-consent-config`.
-   `getAppData` writes `app.consent` (`mode`, `revision`, `storageKey`, `languages`, per-language `locales` with texts, categories and privacy URL, `scripts`, `hosts`); root-absolute URLs get `base_path`.
-   Built-in German and English texts, overridable per language through `texts` or `app.translations` (`consent.<key>`).
-   `getMetaData` replaces every iframe whose `src` host (or a subdomain of it) is in a service's `hosts` with a two-click placeholder: the iframe keeps its attributes, its URL moves to `data-consent-src`, a `srcdoc` is dropped, and nothing else in the page changes. `<embed>`, `<object>`, `<video>` and `<audio>` loading from such a host (through `src`, `data`, `poster`, or a media element's `<source>` / `<track>`) are gated the same way, their loading attributes moved to `data-consent-src` / `-data` / `-poster` / `-srcset`. A gated element the rewrite cannot reach (inside `<select>`) is reported with a warning naming the page and the host.
-   `getAssets` ships the runtime to `public/_nera/consent.js` and `public/_nera/consent.css`; the build fails on `@nera-static/core` older than 4.13.0.
-   The runtime (`consent.js`): reads and stores the choice in `localStorage` (`nera-consent`), shows the banner or the notice while there is no valid choice for the page's `revision`, activates gated scripts in document order and gated iframes and media once their category is granted, loads a single embed from its placeholder without storing anything, and reopens the settings dialog from any `data-consent-open` element. Once a choice hides the banner or notice, focus moves to the first visible `data-consent-open` element outside banner and dialog (the site's settings link); a dialog opened from elsewhere returns focus to its opener.
-   `window.neraConsent` (`open()`, `get()`, `has(id)`) and the `nera-consent:change` event on `document`.
-   The stylesheet (`consent.css`), themed through `--nera-consent-*` custom properties whose defaults reach at least 4.5:1 contrast; Accept all, Reject all and Settings share one button style.
-   Pug views `banner`, `settings`, `notice`, `head` (the configured scripts, gated) and `embed` (the `+consent-embed` mixin, the same placeholder as the iframe rewrite), published with `npx nera-consent` to `views/vendor/plugin-consent/`.
