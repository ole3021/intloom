import { findPackageJSON } from "node:module";
import { pathToFileURL } from "node:url";

export function installedPackageManifest(name: string, base: string) {
  try {
    return findPackageJSON(name, pathToFileURL(base));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ERR_MODULE_NOT_FOUND")
      throw error;
  }
}
