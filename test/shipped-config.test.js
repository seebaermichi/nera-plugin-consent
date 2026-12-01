import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadYaml } from '@nera-static/test-utils'
import { defaults, normalizeConfig } from '../src/config.js'

const shipped = fileURLToPath(new URL('../config/consent.yaml', import.meta.url))

afterEach(() => {
    vi.restoreAllMocks()
})

describe('config/consent.yaml', () => {
    it('reads without a warning and yields the defaults (notice mode)', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        expect(normalizeConfig(loadYaml(shipped))).toEqual(defaults())
        expect(warn).not.toHaveBeenCalled()
    })
})
