import { spawn } from 'node:child_process'

const children = []
function run(name, command, args, color) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false })
  const tag = `[${name}] `
  const forward = (stream, out) => {
    stream.setEncoding('utf8')
    let buffer = ''
    stream.on('data', (chunk) => {
      buffer += chunk
      let index
      while ((index = buffer.indexOf('\n')) >= 0) {
        out.write(`${color}${tag}${buffer.slice(0, index + 1)}\x1b[0m`)
        buffer = buffer.slice(index + 1)
      }
    })
  }
  forward(child.stdout, process.stdout)
  forward(child.stderr, process.stderr)
  children.push(child)
  return child
}

run('server', process.execPath, ['--watch', 'src/server/main.ts'], '\x1b[36m')
run('web', process.execPath, ['node_modules/vite/bin/vite.js'], '\x1b[35m')

const stop = () => {
  for (const child of children) child.kill('SIGTERM')
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const child of children) child.on('exit', (code) => process.exit(code ?? 0))
