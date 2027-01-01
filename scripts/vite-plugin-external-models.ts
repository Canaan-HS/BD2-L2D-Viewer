import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import type { Dirent } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { parse as parseYaml } from 'yaml'
import type { Plugin } from 'vite'

import { readSpineVersion } from '../src/spine/readSpineVersion.ts'

const CONFIG_FILE = 'external-models.yaml'
const FILE_ROUTE = '/external-models/file/'
const MAX_SCAN_DEPTH = 32
const IMAGE_FILE = /\.(?:png|webp|jpe?g)$/i
const SKELETON_FILE = /\.(?:skel|json)$/i

type Mode = 'separate' | 'replace'

interface Root {
  dir: string
  mode: Mode
}

interface Model {
  id: string
  name: string
  stem: string
  mode: Mode
  format: 'binary' | 'json'
  version: string
  skeleton: string
  atlas: string
  pages: Record<string, string>
  backgrounds: string[]
  date: string
  added: number
}

const shortHash = (value: string) => createHash('sha1').update(value).digest('hex').slice(0, 12)
const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

export default function externalModelsPlugin(): Plugin {
  return {
    name: 'bd2-external-models',
    apply: 'serve',
    configureServer(server) {
      const configPath = path.join(server.config.root, CONFIG_FILE)
      const folders = new Map<string, string>()
      const modelFiles = new Map<string, { skeleton: string, atlas: string, pages: Array<[string, string]> }>()

      function fileUrl(dir: string, relative: string) {
        const id = shortHash(dir)
        folders.set(id, dir)
        return FILE_ROUTE + id + '/' + relative.split('/').map(encodeURIComponent).join('/')
      }

      async function collect(dir: string, mode: Mode, depth: number, out: Map<string, Model>): Promise<void> {
        const dirents = await readdir(dir, { withFileTypes: true }).catch(() => [] as Dirent[])
        const children = depth >= MAX_SCAN_DEPTH
          ? []
          : dirents.filter(item => item.isDirectory() && !item.name.startsWith('.'))

        await Promise.all([
          addModels(dir, mode, dirents, out),
          ...children.map(item => collect(path.join(dir, item.name), mode, depth + 1, out)),
        ])
      }

      async function addModels(dir: string, mode: Mode, dirents: Dirent[], out: Map<string, Model>) {
        const files = dirents.filter(item => item.isFile()).map(item => item.name)
        const atlases = files.filter(name => /\.atlas$/i.test(name)).sort()
        const unused = files.filter(name => SKELETON_FILE.test(name)).sort()
        if (!atlases.length || !unused.length) return

        const byName = new Map(files.map(name => [name.toLowerCase(), name]))
        const pairs: Array<{ atlas: string, skeleton: string }> = []

        for (const atlas of atlases) {
          const stem = atlas.slice(0, -'.atlas'.length).toLowerCase()
          const found =
            unused.find(name => name.toLowerCase() === `${stem}.skel`) ??
            unused.find(name => name.toLowerCase() === `${stem}.json`) ??
            unused.find(name => /\.skel$/i.test(name)) ??
            unused[0]
          if (!found) break
          unused.splice(unused.indexOf(found), 1)
          pairs.push({ atlas, skeleton: found })
        }

        const models = await Promise.all(pairs.map(async ({ atlas, skeleton }, index) => {
          try {
            const format = /\.skel$/i.test(skeleton) ? 'binary' as const : 'json' as const
            const skeletonPath = path.join(dir, skeleton)
            const [bytes, atlasText, info] = await Promise.all([
              readFile(skeletonPath),
              readFile(path.join(dir, atlas), 'utf8'),
              stat(skeletonPath),
            ])
            const version = format === 'binary'
              ? readSpineVersion(bytes, format)
              : /"spine"\s*:\s*"([^"]+)"/.exec(bytes.toString('utf8'))?.[1] ?? ''

            const pages = atlasText.replace(/^\uFEFF/, '').split(/\r?\n/)
              .filter(line => !/^\s/.test(line) && IMAGE_FILE.test(line.trim()))
              .flatMap(line => {
                const page = line.trim()
                const file = byName.get(page.replace(/\\/g, '/').split('/').pop()!.toLowerCase())
                return file ? [[page, file] as [string, string]] : []
              })

            const name = index === 0 ? path.basename(dir) : `${path.basename(dir)}_${index + 1}`
            const id = shortHash(skeletonPath)
            modelFiles.set(id, {
              skeleton: skeletonPath,
              atlas: path.join(dir, atlas),
              pages: pages.map(([page, file]) => [page, path.join(dir, file)]),
            })

            const model: Model = {
              id,
              name,
              stem: skeleton.replace(SKELETON_FILE, '').toLowerCase(),
              mode,
              format,
              version,
              skeleton: fileUrl(dir, skeleton),
              atlas: fileUrl(dir, atlas),
              pages: Object.fromEntries(pages.map(([page, file]) => [page, fileUrl(dir, file)])),
              backgrounds: [] as string[],
              date: info.mtime.toISOString().slice(0, 10),
              // Copying keeps the old mtime but gives a new creation time.
              added: Math.round(Math.max(info.birthtimeMs, info.mtimeMs)),
            }

            return { model, used: pages.map(([, file]) => file.toLowerCase()) }
          } catch (error) {
            console.warn(`[external-models] Skipped ${path.join(dir, atlas)}: ${error instanceof Error ? error.message : error}`)
            return null
          }
        }))

        const found = models.filter(item => item !== null)
        const backgrounds = await collectBackgrounds(dir, dirents, new Set(found.flatMap(item => item.used)))

        for (const { model } of found) {
          model.backgrounds = backgrounds.map(file => fileUrl(dir, file))
          out.set(model.id, model)
        }
      }

      async function collectBackgrounds(dir: string, dirents: Dirent[], used: Set<string>) {
        const usable = (name: string) => IMAGE_FILE.test(name) && !used.has(name.toLowerCase())
        const found = dirents
          .filter(item => item.isFile() && usable(item.name) && /back/i.test(item.name))
          .map(item => item.name)

        for (const item of dirents) {
          if (!item.isDirectory() || item.name.toLowerCase() !== 'textures') continue
          const nested = await readdir(path.join(dir, item.name), { withFileTypes: true }).catch(() => [] as Dirent[])
          found.push(...nested.filter(file => file.isFile() && usable(file.name)).map(file => `${item.name}/${file.name}`))
        }

        return found.sort((a, b) => a.localeCompare(b))
      }

      async function readRoots(): Promise<Root[]> {
        let config: unknown
        try {
          config = parseYaml(await readFile(configPath, 'utf8'))
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
            console.warn(`[external-models] Failed to read ${CONFIG_FILE}: ${error instanceof Error ? error.message : error}`)
          return []
        }

        const { paths, mode } = (Array.isArray(config) ? { paths: config } : config ?? {}) as { paths?: unknown[], mode?: unknown }
        const toMode = (value: unknown): Mode => value === 'replace' ? 'replace' : 'separate'

        return (paths ?? []).flatMap(item => {
          const entry = typeof item === 'string' ? { path: item } : item as { path?: unknown, mode?: unknown } | null
          return typeof entry?.path === 'string' && entry.path.trim()
            ? [{ dir: path.resolve(entry.path.trim()), mode: toMode(entry.mode ?? mode) }]
            : []
        })
      }

      async function list() {
        const models = new Map<string, Model>()

        for (const root of await readRoots()) {
          if (!await stat(root.dir).catch(() => null)) {
            console.warn(`[external-models] Configured path not found: ${root.dir}`)
            continue
          }
          await collect(root.dir, root.mode, 0, models)
        }

        return [...models.values()].sort((a, b) => a.name.localeCompare(b.name))
      }

      async function matchKey(id: string) {
        const files = modelFiles.get(id)
        if (!files) return ''

        const hash = async (file: string) => sha256(await readFile(file))
        const pages = [...files.pages].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        const [skeleton, atlas, ...hashes] = await Promise.all([files.skeleton, files.atlas, ...pages.map(([, file]) => file)].map(hash))

        return sha256(JSON.stringify([skeleton, atlas, pages.map(([page], index) => [page, hashes[index]])]))
      }

      server.middlewares.use('/external-models', (req, res) => {
        const notFound = () => {
          res.statusCode = 404
          res.end('Not found')
        }

        const handle = async () => {
          const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)

          if (pathname === '/list') {
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify(await list()))
            return
          }

          if (pathname.startsWith('/key/')) {
            res.end(await matchKey(pathname.slice('/key/'.length)))
            return
          }

          const [, folder, relative] = /^\/file\/([^/]+)\/(.+)$/s.exec(pathname) ?? []
          const dir = folders.get(folder ?? '')
          const file = dir && relative ? path.resolve(dir, relative) : ''
          if (!dir || !file.startsWith(path.resolve(dir) + path.sep)) return notFound()

          res.setHeader('Content-Type', IMAGE_FILE.test(file) ? 'image/' + path.extname(file).slice(1).toLowerCase() : 'application/octet-stream')
          createReadStream(file).on('error', notFound).pipe(res)
        }

        handle().catch(error => {
          res.statusCode = 500
          res.end(`[external-models] ${error instanceof Error ? error.message : String(error)}`)
        })
      })
    },
  }
}
