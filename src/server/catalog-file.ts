import { readFileSync } from 'node:fs'
import { parseCatalog, type Catalog } from '../gameplay/catalog.ts'

export function loadCatalog(path = 'data/remake.json'): Catalog {
  return parseCatalog(JSON.parse(readFileSync(path, 'utf8')))
}
