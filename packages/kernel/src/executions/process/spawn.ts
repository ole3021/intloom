export type RegisterProcess = () => (
  pid: number | undefined,
  active: boolean,
) => void;

export function spawnTracked<T extends { readonly pid?: number | undefined }>(
  spawn: () => T,
  register?: RegisterProcess,
) {
  const record = register?.();
  let child: T;
  try {
    child = spawn();
  } catch (error) {
    record?.(undefined, false);
    throw error;
  }
  return {
    child,
    started() {
      if (child.pid !== undefined) record?.(child.pid, true);
    },
    closed() {
      record?.(child.pid, false);
    },
  };
}
