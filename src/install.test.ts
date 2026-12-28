import { expect, test } from "bun:test"
import { cp, mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { version } from "../package.json"
import { INSTALLABLE_DIRECTORIES, installAll, installAssets, type InstallableDirectory } from "./install.js"

async function withTempProject<T>(fn: (project: string) => Promise<T>): Promise<T> {
  const project = await mkdtemp(join(tmpdir(), "opencode-dev-team-test-"))
  try {
    return await fn(project)
  } finally {
    await rm(project, { recursive: true, force: true })
  }
}

function versionFile(project: string) {
  return join(project, ".opencode", "opencode-dev-team.version")
}

async function writeState(project: string, installed: InstallableDirectory[], pkgVersion = version) {
  const opencodeDir = join(project, ".opencode")
  await mkdir(opencodeDir, { recursive: true })
  await writeFile(versionFile(project), JSON.stringify({ version: pkgVersion, installed }, null, 2) + "\n", "utf8")
}

async function materialize(project: string, directory: InstallableDirectory, marker: string) {
  const dir = join(project, ".opencode", directory)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, "marker.md"), marker, "utf8")
}

test("INSTALLABLE_DIRECTORIES covers the bundled directories", () => {
  expect(INSTALLABLE_DIRECTORIES).toEqual([
    "agents",
    "commands",
    "knowledge",
    "references",
    "scripts",
    "skills",
    "subagents",
  ])
})

test("installAssets copies the directory into .opencode/", async () => {
  await withTempProject(async (project) => {
    await installAssets(project, "knowledge")

    const target = join(project, ".opencode", "knowledge", "decision-defaults.md")
    expect(await readFile(target, "utf8")).toBe(await readFile(join(import.meta.dir, "knowledge", "decision-defaults.md"), "utf8"))
  })
})

test("installAll installs every directory and writes the version file when none exists", async () => {
  await withTempProject(async (project) => {
    const installed = await installAll(project)
    expect(installed).toBe(INSTALLABLE_DIRECTORIES.length)

    for (const directory of INSTALLABLE_DIRECTORIES) {
      expect((await import("node:fs/promises")).default.stat(join(project, ".opencode", directory))).toBeDefined()
    }
    expect(JSON.parse(await readFile(versionFile(project), "utf8"))).toEqual({ version, installed: [...INSTALLABLE_DIRECTORIES] })
  })
})

test("installAll skips when the version matches and every directory is present", async () => {
  await withTempProject(async (project) => {
    await writeState(project, [...INSTALLABLE_DIRECTORIES])
    for (const directory of INSTALLABLE_DIRECTORIES) {
      await materialize(project, directory, `local edits in ${directory}`)
    }

    const installed = await installAll(project)
    expect(installed).toBe(0)
    expect(await readFile(join(project, ".opencode", "knowledge", "marker.md"), "utf8")).toBe("local edits in knowledge")
  })
})

test("installAll reinstalls a missing directory even when the version matches", async () => {
  await withTempProject(async (project) => {
    await writeState(project, [...INSTALLABLE_DIRECTORIES])
    for (const directory of INSTALLABLE_DIRECTORIES) {
      await materialize(project, directory, `local edits in ${directory}`)
    }
    await rm(join(project, ".opencode", "knowledge"), { recursive: true, force: true })

    const installed = await installAll(project)
    expect(installed).toBe(1)

    const target = join(project, ".opencode", "knowledge", "decision-defaults.md")
    expect(await readFile(target, "utf8")).toBe(await readFile(join(import.meta.dir, "knowledge", "decision-defaults.md"), "utf8"))
    expect(await readFile(join(project, ".opencode", "agents", "marker.md"), "utf8")).toBe("local edits in agents")
  })
})

test("installAll reinstalls an empty directory even when the version matches", async () => {
  await withTempProject(async (project) => {
    await writeState(project, [...INSTALLABLE_DIRECTORIES])
    for (const directory of INSTALLABLE_DIRECTORIES) {
      await materialize(project, directory, `local edits in ${directory}`)
    }
    // Simulate a failed install: the directory exists but is empty.
    await rm(join(project, ".opencode", "scripts"), { recursive: true, force: true })
    await mkdir(join(project, ".opencode", "scripts"), { recursive: true })

    const installed = await installAll(project)
    expect(installed).toBe(1)

    const target = join(project, ".opencode", "scripts", "plan_lint.py")
    expect(await readFile(target, "utf8")).toBe(await readFile(join(import.meta.dir, "scripts", "plan_lint.py"), "utf8"))
    expect(await readFile(join(project, ".opencode", "agents", "marker.md"), "utf8")).toBe("local edits in agents")
  })
})

test("installAssets removes the target directory it created when the copy fails", async () => {
  await withTempProject(async (project) => {
    const missing = "knowledge" as InstallableDirectory
    const sourceDir = join(import.meta.dir, missing)
    const backup = join(project, "knowledge-backup")
    await cp(sourceDir, backup, { recursive: true })
    try {
      await rm(sourceDir, { recursive: true, force: true })
      await expect(installAssets(project, missing)).rejects.toThrow()
      await expect(stat(join(project, ".opencode", missing))).rejects.toThrow()
    } finally {
      await rm(sourceDir, { recursive: true, force: true })
      await cp(backup, sourceDir, { recursive: true })
      await rm(backup, { recursive: true, force: true })
    }
  })
})

test("installAll reinstalls everything when the version differs", async () => {
  await withTempProject(async (project) => {
    await writeState(project, [...INSTALLABLE_DIRECTORIES], "0.0.0-stale")
    for (const directory of INSTALLABLE_DIRECTORIES) {
      await materialize(project, directory, "stale content")
    }

    const installed = await installAll(project)
    expect(installed).toBe(INSTALLABLE_DIRECTORIES.length)
    expect(await readFile(join(project, ".opencode", "knowledge", "decision-defaults.md"), "utf8")).toBe(
      await readFile(join(import.meta.dir, "knowledge", "decision-defaults.md"), "utf8"),
    )
    expect(JSON.parse(await readFile(versionFile(project), "utf8")).version).toBe(version)
  })
})

test("installAll treats a legacy plain-text version file as not installed", async () => {
  await withTempProject(async (project) => {
    const opencodeDir = join(project, ".opencode")
    await mkdir(opencodeDir, { recursive: true })
    await writeFile(versionFile(project), version, "utf8")

    const installed = await installAll(project)
    expect(installed).toBe(INSTALLABLE_DIRECTORIES.length)
    expect(JSON.parse(await readFile(versionFile(project), "utf8"))).toEqual({ version, installed: [...INSTALLABLE_DIRECTORIES] })
  })
})
