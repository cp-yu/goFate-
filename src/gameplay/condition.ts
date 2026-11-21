// remake 的条件表达式：属性比较与集合包含，用 & | 连接，可嵌套括号，自左向右求值。
// 例：(MNY<8)|(TLT?[1012])、AGE?[50]、EVT![20000]
type Node = string | Node[]

function parse(condition: string): Node[] {
  const root: Node[] = []
  const stack: Node[][] = [root]
  let cursor = 0
  const take = (end: number) => {
    const text = condition.substring(cursor, end).trim()
    cursor = end
    if (text) stack[0]?.push(text)
  }
  for (let i = 0; i < condition.length; i += 1) {
    const ch = condition[i]
    if (ch === '(') {
      take(i)
      cursor += 1
      const sub: Node[] = []
      stack[0]?.push(sub)
      stack.unshift(sub)
    } else if (ch === ')') {
      take(i)
      cursor += 1
      stack.shift()
    } else if (ch === '|' || ch === '&') {
      take(i)
      take(i + 1)
    }
  }
  take(condition.length)
  return root
}

const cache = new Map<string, Node[]>()

export type Flat = Record<string, unknown>

export function check(flat: Flat, condition: string): boolean {
  let tree = cache.get(condition)
  if (!tree) {
    tree = parse(condition)
    cache.set(condition, tree)
  }
  return evaluate(flat, tree)
}

function evaluate(flat: Flat, node: Node): boolean {
  if (!Array.isArray(node)) return atom(flat, node)
  if (node.length === 0) return true
  if (node.length === 1) return evaluate(flat, node[0] as Node)
  let result = evaluate(flat, node[0] as Node)
  for (let i = 1; i < node.length; i += 2) {
    const operator = node[i]
    const next = node[i + 1]
    if (next === undefined) return false
    if (operator === '&') {
      if (result) result = evaluate(flat, next)
    } else if (operator === '|') {
      if (result) return true
      result = evaluate(flat, next)
    } else {
      return false
    }
  }
  return result
}

function atom(flat: Flat, condition: string): boolean {
  let i = condition.search(/[><!?=]/)
  if (i === -1) return false
  const prop = condition.substring(0, i)
  const double = condition[i + 1] === '='
  const symbol = condition.substring(i, (i += double ? 2 : 1))
  const text = condition.substring(i)
  const value = flat[prop]
  const operand: number | number[] = text.startsWith('[') ? (JSON.parse(text) as number[]) : Number(text)
  const list = Array.isArray(operand) ? operand : undefined
  const hasAny = (): boolean => {
    if (!list) return false
    if (value instanceof Set) return list.some((item) => value.has(item))
    if (Array.isArray(value)) return value.some((item) => list.includes(item))
    return list.includes(value as number)
  }
  switch (symbol) {
    case '>':
      return ((value as number) ?? 0) > (operand as number)
    case '<':
      return ((value as number) ?? 0) < (operand as number)
    case '>=':
      return ((value as number) ?? 0) >= (operand as number)
    case '<=':
      return ((value as number) ?? 0) <= (operand as number)
    case '=':
      if (value instanceof Set) return value.has(operand)
      if (Array.isArray(value)) return value.includes(operand)
      return ((value as number) ?? 0) == operand
    case '!=':
      if (value instanceof Set) return !value.has(operand)
      if (Array.isArray(value)) return !value.includes(operand)
      return ((value as number) ?? 0) != operand
    case '?':
      return hasAny()
    case '!':
      return !hasAny()
    default:
      return false
  }
}
