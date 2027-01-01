'use strict'

const fs = require('node:fs')
const path = require('node:path')
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8').trimEnd()
function update(file, pattern, content) {
  const original = read(file)
  const updated = original.replace(pattern, () => content)
  if (!pattern.test(original)) throw Error('Missing generated section in ' + file)
  if (process.argv.includes('--check')) {
    if (original !== updated) throw Error('Run node gui/embed.js to update ' + file)
  } else fs.writeFileSync(path.join(root, file), updated + '\n')
}

// Keep the standalone browser demo on the same resolver as the brain.
const demo = `// DEMO START
${read('gui/demo.js')}

const phraseBook = (() => {
  const module = {}
  {
${read('daemon/protocol.js')}
  }
  const dependencies = {'./protocol': module.exports, './palette.json': ${read('daemon/palette.json')}}
  const require = name => dependencies[name]
${read('daemon/phrases.js')}
  return module.exports
})()
// DEMO END`
update('gui/index.html', /\/\/ DEMO START[\s\S]*?\/\/ DEMO END/, demo)

// Render the Markdown table for Pages and check every row against the brain.
const {resolve, phrases} = require('../daemon/phrases')
const rows = read('docs/PHRASES.md').split('## Phrase table')[1].split('\n')
  .filter(line => line.startsWith('| ')).slice(2)
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const names = new Set()
const table = rows.map(line => {
  const [, phrase, action] = line.split('|').map(value => value.trim())
  const result = resolve(phrase)
  if (result.phrase !== phrase || result.action !== action || names.has(phrase))
    throw Error('Check the phrase table entry for ' + phrase)
  names.add(phrase)
  return `<tr><th scope="row">${escape(phrase)}</th><td>${escape(action)}</td></tr>`
})
if (names.size !== phrases().length) throw Error('The phrase table is incomplete.')
update('docs/index.html', /<!-- PHRASES START -->[\s\S]*?<!-- PHRASES END -->/,
  ['<!-- PHRASES START -->', ...table, '<!-- PHRASES END -->'].join('\n'))
