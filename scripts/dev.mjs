// 同时启动服务端（自动重启）与 Vite 开发服务器。
import { spawn } from 'node:child_process'

const children = ['dev:server', 'dev:web'].map((script) => spawn('npm', ['run', script], { stdio: 'inherit' }))
const stop = () => children.forEach((child) => child.kill())
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
children.forEach((child) => child.on('exit', stop))
