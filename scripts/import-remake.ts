// 从 VickScarlet/remake 上游（MIT）导入事件、天赋与按年龄的事件池，写入 data/remake.json。
// 用法：npm run import:remake
import { writeFile } from 'node:fs/promises'
import { readSheet } from './xlsx.ts'

const BASE = 'https://raw.githubusercontent.com/VickScarlet/remake/main/packages/data/src'

async function sheet(name: string) {
  const response = await fetch(`${BASE}/${name}.xlsx`)
  if (!response.ok) throw new Error(`下载 ${name}.xlsx 失败：${response.status}`)
  return readSheet(Buffer.from(await response.arrayBuffer()))
}

type Cell = string | number | undefined
type Row = Record<string, unknown>

// 第 1 行是列键（a:b 表示嵌套字段，k[] 表示数组），第 2 行是中文表头，第 3 行起是数据。
function objects(rows: Cell[][]): Row[] {
  const keys = rows[0] ?? []
  const result: Row[] = []
  for (const cells of rows.slice(2)) {
    if (!cells) continue
    const row: Row = {}
    keys.forEach((key, index) => {
      const value = cells[index]
      if (typeof key !== 'string' || value === undefined) return
      const list = key.endsWith('[]')
      const path = (list ? key.slice(0, -2) : key).replace(/^\$/, '').split(':')
      let target = row
      for (const part of path.slice(0, -1)) target = (target[part] ??= {}) as Row
      const last = path[path.length - 1] as string
      if (list) ((target[last] ??= []) as unknown[]).push(value)
      else target[last] = value
    })
    result.push(row)
  }
  return result
}

function numbers(value: unknown): Record<string, number> | undefined {
  if (!value) return undefined
  return Object.fromEntries(Object.entries(value as Row).map(([k, v]) => [k, Number(v)]))
}

function events(rows: Cell[][]) {
  const out: Record<string, unknown> = {}
  for (const row of objects(rows)) {
    const branch = ((row.branch as string[] | undefined) ?? []).map((item) => {
      const [condition, id] = String(item).split(':')
      return [condition, Number(id)]
    })
    out[String(row.id)] = {
      text: row.event,
      grade: Number(row.grade) || 0,
      post: row.postEvent,
      format: row.format ? true : undefined,
      effect: numbers(row.effect),
      noRandom: row.NoRandom ? true : undefined,
      include: row.include,
      exclude: row.exclude,
      branch: branch.length ? branch : undefined
    }
  }
  return out
}

function talents(rows: Cell[][]) {
  const out: Record<string, unknown> = {}
  for (const row of objects(rows)) {
    const replacement = row.replacement as { grade?: unknown; talent?: (string | number)[] } | undefined
    out[String(row.id)] = {
      name: row.name,
      description: row.description,
      condition: row.condition,
      max: Number(row.max) || 1,
      grade: Number(row.grade) || 0,
      exclusive: row.exclusive ? true : undefined,
      points: row.points ? Number(row.points) : undefined,
      effect: numbers(row.effect),
      exclude: (row.exclude as unknown[] | undefined)?.map(Number),
      replacement: replacement && {
        grade: replacement.grade ? Number(replacement.grade) : undefined,
        talent: replacement.talent?.map((item) => {
          const [id, weight] = String(item).split('*').map(Number)
          return [id, weight ?? 1]
        })
      }
    }
  }
  return out
}

// 年龄事件池：单元格为 "事件id*权重|层级"；层级大的先抽，0 层次之，负层级最后。
function ages(rows: Cell[][]) {
  const byAge = new Map<number, (string | number)[]>()
  for (const cells of rows.slice(2)) {
    if (!cells || typeof cells[0] !== 'number') continue
    const list = byAge.get(cells[0]) ?? []
    list.push(...(cells.slice(1).filter((cell) => cell !== undefined) as (string | number)[]))
    byAge.set(cells[0], list)
  }
  const out: Record<string, [number, number][][]> = {}
  for (const [age, cells] of byAge) {
    const positive: [number, number][][] = []
    const negative: [number, number][][] = []
    for (const cell of cells) {
      const [pair, levelText] = String(cell).split('|')
      const [id, weight] = (pair as string).split('*')
      const level = Number(levelText) || 0
      const target = level < 0 ? negative : positive
      ;(target[Math.abs(level)] ??= []).push([Number(id), Number(weight) || 1])
    }
    negative.shift()
    out[String(age)] = [...positive.reverse(), ...negative].map((level) => level ?? [])
  }
  return out
}

const data = {
  source: 'https://github.com/VickScarlet/remake (MIT)',
  events: events(await sheet('event')),
  talents: talents(await sheet('talent')),
  ages: ages(await sheet('age'))
}
await writeFile('data/remake.json', JSON.stringify(data))
console.log(`events=${Object.keys(data.events).length} talents=${Object.keys(data.talents).length} ages=${Object.keys(data.ages).length}`)
