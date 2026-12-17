import { dirname, relative, resolve, sep } from "node:path"
import { defineConfig } from "tsup"
import ts from "typescript"

const sourceDir = resolve("src")
const { config, error } = ts.readConfigFile("tsconfig.json", ts.sys.readFile)
if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"))

const paths: Record<string, string[]> = config.compilerOptions.paths
const aliases = Object.entries(paths)
  .filter(([pattern]) => pattern.startsWith("@") && pattern.endsWith("/*"))
  .map(([pattern, [target]]) => ({
    prefix: pattern.slice(0, -1),
    outputDir: relative(sourceDir, resolve(target.slice(0, -1))),
  }))

function rewriteAliases(code: string, file: string, outDir: string) {
  // O Node resolve os caminhos relativos no build, que emite um arquivo por módulo.
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const replacements: { start: number; end: number; text: string }[] = []

  function visit(node: ts.Node) {
    let specifier: ts.Node | undefined
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      specifier = node.moduleSpecifier
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      specifier = node.arguments[0]
    }

    if (specifier && ts.isStringLiteralLike(specifier)) {
      const name = specifier.text
      const alias = aliases.find(({ prefix }) => name.startsWith(prefix))
      if (alias) {
        const target = resolve(outDir, alias.outputDir, name.slice(alias.prefix.length))
        const path = relative(dirname(file), target).split(sep).join("/")
        const importPath = path.startsWith("./") || path.startsWith("../") ? path : `./${path}`
        replacements.push({
          start: specifier.getStart(source),
          end: specifier.end,
          text: JSON.stringify(importPath),
        })
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(source)
  for (const { start, end, text } of replacements.reverse()) {
    code = code.slice(0, start) + text + code.slice(end)
  }
  return code
}

export default defineConfig({
  entry: ["src/**/*.ts", "!**/*.{d.ts,spec.ts,test.ts}"],
  outDir: "build",
  format: ["esm"],
  target: "esnext",
  clean: true,
  splitting: false,
  bundle: false,
  plugins: [
    {
      name: "relative-path-aliases",
      renderChunk(code, { path }) {
        return { code: rewriteAliases(code, path, this.options.outDir) }
      },
    },
  ],
})
