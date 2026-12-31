import fs from 'node:fs'
import ts from 'typescript'

// O código da interface não é compilado para o Node.
export function loadSource(path) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: 'ESNext', target: 'ES2022' } })
  return import(`data:text/javascript,${encodeURIComponent(outputText)}`)
}
