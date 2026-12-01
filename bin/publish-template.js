#!/usr/bin/env node

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { publishTemplates } from '@nera-static/plugin-utils'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pluginName = 'plugin-consent'
const sourceDir = path.resolve(__dirname, '../views/')
const force = process.argv.includes('--force')

const templateFiles = ['banner.pug', 'settings.pug', 'notice.pug', 'head.pug', 'embed.pug']

const result = publishTemplates({
    pluginName,
    sourceDir,
    templateFiles,
    force,
})

process.exit(result ? 0 : 1)
