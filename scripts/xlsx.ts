// 最小 xlsx 读取：只支持单工作表、共享字符串与数字，足够读取 remake 的数据表。
import { inflateRawSync } from 'node:zlib'

function unzip(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  let end = buf.length - 22
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end -= 1
  if (end < 0) throw new Error('不是有效的 zip 文件')
  const count = buf.readUInt16LE(end + 10)
  let offset = buf.readUInt32LE(end + 16)
  for (let i = 0; i < count; i += 1) {
    const method = buf.readUInt16LE(offset + 10)
    const size = buf.readUInt32LE(offset + 20)
    const nameLength = buf.readUInt16LE(offset + 28)
    const extraLength = buf.readUInt16LE(offset + 30)
    const commentLength = buf.readUInt16LE(offset + 32)
    const local = buf.readUInt32LE(offset + 42)
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLength)
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(dataStart, dataStart + size)
    files.set(name, method === 0 ? data : inflateRawSync(data))
    offset += 46 + nameLength + extraLength + commentLength
  }
  return files
}

function decode(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&')
}

function textOf(xml: string): string {
  return [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1] ?? '')).join('')
}

function columnIndex(ref: string): number {
  let index = 0
  for (const ch of ref.replace(/\d+/g, '')) index = index * 26 + ch.charCodeAt(0) - 64
  return index - 1
}

/** 读取第一个工作表，返回按行排列的单元格；空单元格为 undefined。 */
export function readSheet(buf: Buffer): (string | number | undefined)[][] {
  const files = unzip(buf)
  const shared = [...(files.get('xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1] ?? ''))
  const sheet = files.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? ''
  const rows: (string | number | undefined)[][] = []
  for (const row of sheet.matchAll(/<row [^>]*?r="(\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells: (string | number | undefined)[] = []
    for (const cell of (row[2] ?? '').matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cell[1] ?? ''
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1]
      if (!ref) continue
      const type = /t="(\w+)"/.exec(attrs)?.[1]
      const body = cell[2] ?? ''
      const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
      let value: string | number | undefined
      if (type === 's' && raw !== undefined) value = shared[Number(raw)]
      else if (type === 'inlineStr') value = textOf(body)
      else if (type === 'str' && raw !== undefined) value = decode(raw)
      else if (raw !== undefined) value = Number(raw)
      if (value !== undefined && value !== '') cells[columnIndex(ref)] = value
    }
    rows[Number(row[1]) - 1] = cells
  }
  return rows
}
