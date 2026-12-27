import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { version } from "../package.json"

const VERSION_FILE = "opencode-dev-team.version"

/**
 * Bundled directories that live next to the plugin entrypoint and are
 * installed into the project's `.opencode/` directory so opencode
 * discovers them in the project.
 */
export const INSTALLABLE_DIRECTORIES = [
  "agents",
  "commands",
  "knowledge",
  "references",
  "skills",
  "subagents",
] as const

export type InstallableDirectory = (typeof INSTALLABLE_DIRECTORIES)[number]

/**
 * Copies the bundled `directory` into <project>/.opencode/<directory>/
 * so that opencode auto-discovers it in the project.
 *
 * Installation runs only when the recorded version (the semaphore file
 * .opencode/opencode-dev-team.version) differs from the current package
 * version. Delete that file to force a re-install.
 *
 * Returns true when files were (re)installed, false when already up to date.
 */
export async function installAssets(projectDirectory: string, directory: InstallableDirectory): Promise<boolean> {
  const opencodeDir = join(projectDirectory, ".opencode")
  const sourceDir = join(import.meta.dir, directory)
  const targetDir = join(opencodeDir, directory)
  const versionFile = join(opencodeDir, VERSION_FILE)

  try {
    const installedVersion = await readFile(versionFile, "utf8")
    if (installedVersion.trim() === version) return false
  } catch {
    // No version file yet: install below.
  }

  await mkdir(targetDir, { recursive: true })
  await cp(sourceDir, targetDir, {
    recursive: true,
    force: true,
    filter: (src) => !src.endsWith(".DS_Store"),
  })
  await writeFile(versionFile, version, "utf8")
  return true
}

/**
 * Installs all bundled directories into <project>/.opencode/. A failure on
 * one directory does not prevent the others from being installed.
 *
 * Returns the number of directories that were (re)installed.
 */
export async function installAll(projectDirectory: string): Promise<number> {
  let installed = 0
  for (const directory of INSTALLABLE_DIRECTORIES) {
    try {
      if (await installAssets(projectDirectory, directory)) installed++
    } catch {
      // Skip a directory we cannot install rather than breaking plugin setup.
    }
  }
  return installed
}
