import { deepStrictEqual } from 'node:assert'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { listPackage } from '@electron/asar'
import { Arch, build, Platform } from 'electron-builder'
import { assertNotDarkBuild } from '../../../dark-build-switches.cjs'
import { applyWindowsInstallerArchiveFilter } from '../../../windows-package-architecture.cjs'
import { verifyProductionTestSeamsInTarget } from '../../desktop-build/output-contracts/verify-production-test-seams.mjs'
import { verifyWindowsInstallerArchive } from './verify-windows-installer-archive.cjs'

const root = resolve(import.meta.dirname, '../../../..')
const output = join(root, 'out')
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

assertNotDarkBuild([join(output, 'main'), renderer])
applyWindowsInstallerArchiveFilter()
const appDir = mkdtempSync(join(output, 'remote-only-win-'))
try {
  stageClient(appDir)
  await build({
    projectDir: root,
    targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
    publish: 'never',
    config: {
      appId: 'com.stablyai.orca.remote',
      directories: {
        app: appDir,
        buildResources: 'resources/build',
        output: 'dist/remote-only-win'
      },
      publish: null,
      electronLanguages,
      // npmRebuild: false still collects host dependencies from the workspace root.
      beforeBuild: async () => false,
      afterPack({ appOutDir }) {
        const archive = join(appOutDir, 'resources', 'app.asar')
        const packaged = listPackage(archive).map((path) => path.slice(1))
        deepStrictEqual(packaged.sort(), readdirSync(appDir, { recursive: true }).sort())
        deepStrictEqual(
          readdirSync(join(appOutDir, 'locales')).sort(),
          electronLanguages.map((language) => `${language}.pak`).sort()
        )
      },
      win: { signExecutable: false },
      nsis: {
        artifactName: 'orca-remote-windows-${version}-${arch}-setup.${ext}',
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
} finally {
  rmSync(appDir, { recursive: true, force: true })
}
