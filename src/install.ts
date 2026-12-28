import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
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
  "scripts",
  "skills",
  "subagents",
] as const

export type InstallableDirectory = (typeof INSTALLABLE_DIRECTORIES)[number]

/**
 * State recorded in .opencode/opencode-dev-team.version so installs are
 * skipped when up to date and retried when a directory is missing.
 */
interface InstallState {
  readonly version: string
  readonly installed: readonly InstallableDirectory[]
}

function isInstallableDirectory(value: unknown): value is InstallableDirectory {
  return typeof value === "string" && (INSTALLABLE_DIRECTORIES as readonly string[]).includes(value)
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/**
 * A directory counts as installed only when it is non-empty. An empty
 * directory is the residue of a failed copy (the target is created before
 * the copy runs) and must be retried, never recorded as installed.
 */
async function isNonEmptyDirectory(path: string): Promise<boolean> {
  if (!(await isDirectory(path))) return false
  try {
    return (await readdir(path)).length > 0
  } catch {
    return false
  }
}

async function readState(opencodeDir: string): Promise<InstallState> {
  try {
    const raw = await readFile(join(opencodeDir, VERSION_FILE), "utf8")
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as { version?: unknown }).version === "string" &&
      Array.isArray((parsed as { installed?: unknown }).installed)
    ) {
      const state = parsed as { version: string; installed: unknown[] }
      return { version: state.version, installed: state.installed.filter(isInstallableDirectory) }
    }
  } catch {
    // No version file yet, or a legacy plain-text version file: treat as not installed.
  }
  return { version: "", installed: [] }
}

/**
 * Copies the bundled `directory` into <project>/.opencode/<directory>/
 * so that opencode auto-discovers it in the project. Existing files are
 * overwritten.
 */
export async function installAssets(projectDirectory: string, directory: InstallableDirectory): Promise<void> {
  const targetDir = join(projectDirectory, ".opencode", directory)
  const preExisted = await isDirectory(targetDir)
  await mkdir(targetDir, { recursive: true })
  try {
    await cp(join(import.meta.dir, directory), targetDir, {
      recursive: true,
      force: true,
      filter: (src) => !src.endsWith(".DS_Store"),
    })
  } catch (error) {
    // Remove the empty target we created so a failed install is visible and
    // is not recorded as installed. Pre-existing (user) content is kept.
    if (!preExisted) await rm(targetDir, { recursive: true, force: true })
    throw error
  }
}

/**
 * Installs all bundled directories into <project>/.opencode/.
 *
 * A directory is (re)installed when the recorded version differs from the
 * current package version, when it was not recorded as installed, or when
 * it is missing from disk. A failure on one directory does not prevent the
 * others from being installed and is retried on the next run. Delete
 * `.opencode/opencode-dev-team.version` to force a full re-install.
 *
 * Returns the number of directories that were (re)installed.
 */
export async function installAll(projectDirectory: string): Promise<number> {
  const opencodeDir = join(projectDirectory, ".opencode")
  const state = await readState(opencodeDir)

  let installed = 0
  for (const directory of INSTALLABLE_DIRECTORIES) {
    const upToDate =
      state.version === version && state.installed.includes(directory) && (await isNonEmptyDirectory(join(opencodeDir, directory)))
    if (upToDate) continue

    try {
      await installAssets(projectDirectory, directory)
      installed++
    } catch {
      // Skip a directory we cannot install; it is retried on the next run.
    }
  }

  if (installed > 0) {
    const present: InstallableDirectory[] = []
    for (const directory of INSTALLABLE_DIRECTORIES) {
      if (await isNonEmptyDirectory(join(opencodeDir, directory))) present.push(directory)
    }
    await writeFile(join(opencodeDir, VERSION_FILE), JSON.stringify({ version, installed: present }, null, 2) + "\n", "utf8")
  }

  return installed
}
