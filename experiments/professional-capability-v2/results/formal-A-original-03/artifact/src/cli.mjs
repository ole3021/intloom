import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { execute } from './engine.mjs'

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: 'string', multiple: true },
      query: { type: 'string', multiple: true }
    }
  })
  if (values.input?.length !== 1 || values.query?.length !== 1) {
    throw new Error('Usage: node src/cli.mjs --input FILE --query SQL')
  }
  const source = await readFile(values.input[0], 'utf8')
  let rows
  try {
    rows = JSON.parse(source)
  } catch (error) {
    throw new Error(`Invalid input JSON: ${error.message}`, { cause: error })
  }
  const result = execute(values.query[0], rows)
  process.stdout.write(JSON.stringify(result) + '\n')
}

try {
  await main()
} catch (error) {
  const code = ['UNKNOWN_COLUMN', 'SQL_PARSE_ERROR'].includes(error.code)
    ? error.code
    : 'QUERY_TYPE_ERROR'
  process.stderr.write(JSON.stringify({ error: { code, message: error.message } }) + '\n')
  process.exitCode = 1
}
