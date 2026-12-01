import { fileURLToPath } from 'node:url'

/** The runtime files `getAssets` hands to core, and where they land in `public/`. */
export const ASSET_FILES = [
    { file: 'consent.js', to: '_nera/consent.js' },
    { file: 'consent.css', to: '_nera/consent.css' },
]

/**
 * Each runtime file as core copies it: `consent.js` and `consent.css` to
 * `public/_nera/`, always, so the layout's links never point at missing files.
 *
 * @returns {{ from: string, to: string }[]}
 */
export function assetEntries() {
    return ASSET_FILES.map(({ file, to }) => ({
        from: fileURLToPath(new URL(`../assets/${file}`, import.meta.url)),
        to,
    }))
}
