import { deepStrictEqual, ok } from 'node:assert'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { listPackage } from '@electron/asar'
import { Arch, build, Platform } from 'electron-builder'
import { assertNotDarkBuild } from '../../../dark-build-switches.cjs'
import { applyWindowsInstallerArchiveFilter } from '../../../windows-package-architecture.cjs'
import { resolve7zaPath } from '../../archives/seven-zip/resolve-7za-path.mjs'
import { verifyProductionTestSeamsInTarget } from '../../desktop-build/output-contracts/verify-production-test-seams.mjs'
import { verifyWindowsInstallerArchive } from './verify-windows-installer-archive.cjs'

const root = resolve(import.meta.dirname, '../../../..')
const output = join(root, 'out')
const dist = join(root, 'dist/remote-only-win')
const renderer = join(output, 'renderer')
const entry = 'remote-only.html'
// Chromium's native UI for the supported Orca locales, including regional variants.
const electronLanguages = [
  'de',
  'en-GB',
  'en-US',
  'es',
  'es-419',
  'fr',
  'ja',
  'ko',
  'pt-BR',
  'pt-PT',
  'ru',
  'tr',
  'zh-CN',
  'zh-TW'
]

function stageClient(appDir) {
  const { version, author } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const metadata = {
    name: 'orca-remote',
    productName: 'Orca Remote',
    description: 'Orca remote-only desktop client',
    author,
    version,
    main: 'main/remote-only.js'
  }
  writeFileSync(join(appDir, 'package.json'), JSON.stringify(metadata))
  copyFileSync(join(root, 'LICENSE'), join(appDir, 'LICENSE'))
  mkdirSync(join(appDir, 'main'))
  copyFileSync(join(output, metadata.main), join(appDir, metadata.main))

  // Follow Vite's static and lazy imports without shipping the other desktop entry points.
  const manifest = JSON.parse(readFileSync(join(renderer, '.vite/manifest.json'), 'utf8'))
  // The remote page uses inline English. Its protocol doesn't serve desktop JSON catalogs.
  const desktopCatalogs = new Set(
    Object.values(manifest)
      .filter(({ src }) => /^src\/i18n\/locales\/[\w-]+\.json$/.test(src))
      .map(({ file }) => file)
  )
  const chunks = new Set([entry])
  const assets = new Set()
  for (const key of chunks) {
    const chunk = manifest[key]
    if (!chunk || (chunk.isEntry && key !== entry)) {
      throw new Error(`Unexpected remote-only renderer dependency: ${key}`)
    }
    // A shared desktop startup chunk can otherwise pull in entire lazy pages.
    for (const lazy of chunk.dynamicImports ?? []) {
      if (
        key !== entry ||
        !(
          lazy === 'src/remote-only/HostSessions.tsx' ||
          /^_WebConnect-[\w-]+\.js$/.test(lazy) ||
          lazy === 'src/web/pairing/WebConnect.tsx'
        )
      ) {
        throw new Error(`Unexpected remote-only lazy dependency: ${key} → ${lazy}`)
      }
    }
    for (const dependency of [...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])]) {
      chunks.add(dependency)
    }
    for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
      if (!/^assets\/[\w.-]+\.[\w]+$/.test(file)) {
        throw new Error(`Invalid remote-only renderer asset: ${file}`)
      }
      if (!desktopCatalogs.has(file)) {
        assets.add(file)
      }
    }
  }
  const target = join(appDir, 'renderer')
  mkdirSync(join(target, 'assets'), { recursive: true })
  for (const file of [entry, ...assets]) {
    copyFileSync(join(renderer, file), join(target, file))
  }
  verifyProductionTestSeamsInTarget(appDir, 'Orca Remote')
}

async function verifyPortableZip(file, unpacked) {
  const sevenZip = await resolve7zaPath()
  execFileSync(sevenZip, ['t', '-tzip', file])
  const asar = join('resources', 'app.asar')
  const expected = readFileSync(join(unpacked, asar))
  const archived = execFileSync(sevenZip, ['e', '-tzip', '-so', file, asar], {
    maxBuffer: expected.length
  })
  ok(archived.equals(expected), 'Portable ZIP does not contain the verified remote-only ASAR')
}

const {
  values: { portable }
} = parseArgs({ options: { portable: { type: 'boolean' } } })
assertNotDarkBuild([join(output, 'main'), renderer])
if (!portable) {
  applyWindowsInstallerArchiveFilter()
}
const staging = mkdtempSync(join(output, 'remote-only-win-'))
try {
  const appDir = join(staging, 'app')
  mkdirSync(appDir)
  stageClient(appDir)
  // Use a clean ZIP target. Electron Builder's "portable" target is an NSIS self-extractor.
  const buildDir = portable ? join(staging, 'zip') : dist
  const artifacts = await build({
    projectDir: root,
    targets: Platform.WINDOWS.createTarget(portable ? 'zip' : 'nsis', Arch.x64),
    publish: 'never',
    config: {
      appId: 'com.stablyai.orca.remote',
      directories: {
        app: appDir,
        buildResources: 'resources/build',
        output: buildDir
      },
      publish: null,
      electronLanguages,
      // npmRebuild: false still collects host dependencies from the workspace root.
      beforeBuild: async () => false,
      afterPack({ appOutDir }) {
        deepStrictEqual(readdirSync(join(appOutDir, 'resources')), ['app.asar'])
        deepStrictEqual(
          readdirSync(appOutDir).filter((name) => /\.exe$/i.test(name)),
          ['Orca Remote.exe']
        )
        const archive = join(appOutDir, 'resources', 'app.asar')
        const packaged = listPackage(archive).map((path) => path.slice(1))
        deepStrictEqual(packaged.sort(), readdirSync(appDir, { recursive: true }).sort())
        deepStrictEqual(
          readdirSync(join(appOutDir, 'locales')).sort(),
          electronLanguages.map((language) => `${language}.pak`).sort()
        )
      },
      win: {
        signExecutable: false,
        artifactName: portable
          ? 'orca-remote-windows-${version}-${arch}-portable.${ext}'
          : 'orca-remote-windows-${version}-${arch}-setup.${ext}'
      },
      nsis: {
        differentialPackage: false,
        packElevateHelper: false,
        runAfterFinish: false
      },
      async artifactBuildCompleted({ file, target }) {
        if (target?.name === 'nsis' && file.endsWith('.exe')) {
          await verifyWindowsInstallerArchive(file)
        }
      }
    }
  })
  if (portable) {
    const zip = artifacts.find((file) => file.endsWith('.zip'))
    ok(zip, 'Missing remote-only portable ZIP')
    await verifyPortableZip(zip, join(buildDir, 'win-unpacked'))
    mkdirSync(dist, { recursive: true })
    const destination = join(dist, basename(zip))
    renameSync(zip, destination)
    console.log(`Verified portable ZIP: ${destination}`)
  }
} finally {
  rmSync(staging, { recursive: true, force: true })
}
