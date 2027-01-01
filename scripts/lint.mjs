import ts from 'typescript'
import path from 'node:path'
import { readFileSync } from 'node:fs'
const config = ts.parseJsonConfigFileContent(
  JSON.parse(readFileSync('tsconfig.json', 'utf8')),
  ts.sys,
  process.cwd()
)
const program = ts.createProgram(config.fileNames, config.options)
const checker = program.getTypeChecker()
const layers = {
  core: [],
  shared: ['core'],
  main: ['core', 'shared', 'server'],
  renderer: ['core', 'shared'],
  mobile: ['renderer', 'shared', 'core'],
  preload: ['shared'],
  server: ['shared', 'core']
}
const diagnostics = ts.getPreEmitDiagnostics(program)
if (diagnostics.length) {
  console.error(
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (f) => f,
      getCurrentDirectory: process.cwd,
      getNewLine: () => '\n'
    })
  )
  process.exitCode = 1
}
for (const source of program.getSourceFiles()) {
  const file = path.relative(process.cwd(), source.fileName).split(path.sep).join('/')
  const layer = file.split('/')[0]
  if (source.isDeclarationFile || !layers[layer]) continue
  function lint(node) {
    const fail = (message) => {
      console.error(file, source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, message)
      process.exitCode = 1
    }
    const specifier =
      node.moduleSpecifier ??
      (ts.isCallExpression(node) &&
      ['require', 'require.resolve', 'import'].includes(node.expression.getText(source))
        ? node.arguments[0]
        : undefined)
    if (specifier && ts.isStringLiteral(specifier)) {
      const dep = specifier.text
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), dep))
      const dest = target.split('/')[0]
      if (dep.startsWith('.') && layers[dest] && dest !== layer && !layers[layer].includes(dest))
        fail('Layer violation ' + dep)
      if (layer === 'core' && !dep.startsWith('.') && dep !== 'zod') fail('Core must be portable')
      if (['renderer', 'mobile'].includes(layer) && /^(electron|node:|pg$)/.test(dep))
        fail('Privileged renderer')
    }
    if (ts.isCatchClause(node) && node.block.statements.length === 0) fail('Unhandled exception')
    if (ts.isIdentifier(node) && node.text === 'localStorage' && file !== 'renderer/shell/preferences.ts')
      fail('Use preferencesStore')
    if (node.kind === ts.SyntaxKind.AnyKeyword) fail('Validate unknown inputs')
    if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isConditionalExpression(node)) {
      const test = node.expression ?? node.condition
      if (checker.getTypeAtLocation(test).getProperty('then')) fail('Await the asynchronous condition')
    }
    if (
      ts.isAwaitExpression(node) &&
      ts.isCallExpression(node.expression) &&
      checker.getTypeAtLocation(node.expression).flags & ts.TypeFlags.Void
    )
      fail('Awaited synchronous void call')
    ts.forEachChild(node, lint)
  }
  lint(source)
}
if (!process.exitCode) console.log('Type, unused code and layer checks passed')
