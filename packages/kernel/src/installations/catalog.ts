import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { PackageIdentity } from "@intloom/loom-sdk/framework";
import { rcompare } from "semver";
import { LoomError } from "../errors.ts";
import { managedDataKey, packageDirectory } from "../paths.ts";
import { transaction } from "../persistence/database.ts";
import type { storeGenerations } from "../store/migrations.ts";
import type { LoomInstallation, ManagedLoomBinding } from "./contracts.ts";
import type { BoundLoom } from "./compiled.ts";

export function installationCatalog(
  database: DatabaseSync,
  root: string,
  stores: ReturnType<typeof storeGenerations>,
) {
  function origin(name: string) {
    const row = database
      .prepare(
        "SELECT imported_from, default_version FROM loom_catalog WHERE name=?",
      )
      .get(name);
    if (row)
      return {
        importedFrom: row.imported_from as string | null,
        version: row.default_version as string | null,
      };
  }
  function location(
    { name, version }: PackageIdentity,
    importedFrom?: string | null,
  ) {
    return {
      source: "managed" as const,
      directory: join(packageDirectory(root, name, version), "loom"),
      ...(importedFrom && { importedFrom }),
    };
  }
  function find(name: string, version?: string) {
    const previous = origin(name);
    const selected = version ?? previous?.version;
    if (!selected) return;
    const row = database
      .prepare("SELECT * FROM loom_packages WHERE name=? AND version=?")
      .get(name, selected);
    if (!row) return;
    const identity = { name, version: selected };
    return {
      ...identity,
      ...location(identity, previous?.importedFrom),
      default: previous?.version === selected,
      installationId: String(row.installation_id),
      buildId: String(row.build_id),
    };
  }
  function list(name?: string): LoomInstallation[] {
    const rows = database
      .prepare(`SELECT p.*,c.imported_from,c.default_version FROM loom_packages p
      JOIN loom_catalog c ON p.name=c.name WHERE (? IS NULL OR p.name=?)`)
      .all(name ?? null, name ?? null);
    return rows
      .map((row) => {
        const identity = {
          name: String(row.name),
          version: String(row.version),
        };
        const { directory, importedFrom } = location(
          identity,
          row.imported_from as string | null,
        );
        const scope = managedDataKey(identity.name, importedFrom);
        return {
          ...identity,
          directory,
          ...(importedFrom && { importedFrom }),
          buildId: String(row.build_id),
          default: row.default_version === row.version,
          store: stores.status(scope, JSON.parse(String(row.migrations))),
        };
      })
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name) || rcompare(a.version, b.version),
      );
  }
  function register(
    loom: ManagedLoomBinding & { buildId: string; installationId: string },
    bound: BoundLoom,
    makeDefault: boolean,
  ) {
    const { name, version } = loom;
    database
      .prepare(
        "INSERT OR IGNORE INTO loom_catalog(name,imported_from) VALUES(?,?)",
      )
      .run(name, loom.importedFrom ?? null);
    database
      .prepare(
        "INSERT INTO loom_packages(name,version,build_id,installation_id,migrations) VALUES(?,?,?,?,?) ON CONFLICT(name,version) DO NOTHING",
      )
      .run(
        name,
        version,
        loom.buildId,
        loom.installationId,
        JSON.stringify(Object.keys(bound.migrations)),
      );
    if (makeDefault)
      database
        .prepare("UPDATE loom_catalog SET default_version=? WHERE name=?")
        .run(version, name);
  }
  function remove({ name, version }: PackageIdentity) {
    const selected = find(name, version);
    if (!selected)
      throw new LoomError(
        "load",
        `No managed installation of ${name}@${version}`,
      );
    if (selected.default && list(name).length > 1)
      throw new LoomError(
        "validation",
        "Choose a different default version before removing this one",
      );
    transaction(database, () => {
      database
        .prepare(
          "UPDATE loom_catalog SET default_version=NULL WHERE name=? AND default_version=?",
        )
        .run(name, version);
      database
        .prepare("DELETE FROM loom_packages WHERE name=? AND version=?")
        .run(name, version);
    });
  }
  return {
    origin,
    location,
    find,
    list,
    register,
    remove,
    add: (commit: () => void) => transaction(database, commit),
  };
}
export type InstallationCatalog = ReturnType<typeof installationCatalog>;
