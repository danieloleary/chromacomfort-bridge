'use strict'

const fs = require('node:fs')
const path = require('node:path')
const file = path.join(__dirname, 'index.html')
const html = fs.readFileSync(file, 'utf8')
const demo = fs.readFileSync(path.join(__dirname, 'demo.js'), 'utf8').trim()
const updated = html.replace(/\/\/ DEMO START[\s\S]*?\/\/ DEMO END/, () => '// DEMO START\n' + demo + '\n// DEMO END')
if (process.argv.includes('--check')) {
  if (html !== updated) throw Error('Run node gui/embed.js to update the embedded simulator.')
} else fs.writeFileSync(file, updated)
