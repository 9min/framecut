import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
const packages = JSON.parse(readFileSync('package-lock.json', 'utf-8')).packages
const notes = ['Framecut · third-party runtime dependencies', 'Source media credits are listed in ASSETS.md.']
for (const [location, entry] of Object.entries(packages)) {
  if (!location || entry.dev || entry.optional) continue
  const file = readdirSync(location).find((f) => /^licen[sc]e(\.(txt|md))?$/i.test(f))
  const name = location.split('node_modules/').at(-1)
  const source = 'https://www.npmjs.com/package/' + name + '/v/' + entry.version
  notes.push(
    name +
      ' ' +
      entry.version +
      ' · ' +
      entry.license +
      '\n' +
      source +
      '\n' +
      (file ? readFileSync(location + '/' + file, 'utf-8') : ''),
  )
}
writeFileSync('public/THIRD_PARTY_NOTICES.txt', notes.join('\n\n--------------------------\n\n'))
writeFileSync('public/ASSETS.md', readFileSync('ASSETS.md'))
