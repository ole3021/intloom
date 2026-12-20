import { type Drawing, icon, node, path, rect, text } from "./drawing.ts";

export function loading({ compact, t, svg }: Drawing) {
  const title = t(
    "From source to a retained installation",
    "从源码到保留的安装副本",
  );
  const description = t(
    "Compiler loads the compiled modules to read the selected definitions, then loads the assembled package to verify its definitions and files. Kernel retains the build and dependencies. Preview reads the manifest; execution loads the retained modules.",
    "Compiler 先加载编译后的模块，读取入口选中的定义，再加载组装好的包，核对定义和文件。Kernel 保留构建及依赖。预览只读清单，执行时加载保留的模块。",
  );
  const compile = t("Compile & inspect", "编译并检查定义");
  const inspect = t("Load the compiled modules", "在新进程中加载编译后的模块");
  const assemble = t("Assemble & verify", "组装并再次核验");
  const gather = t("Gather Skills and resources", "收集 Skill 和资源");
  const verify = t("Reload and check the build", "重新加载包，核对定义和文件");
  const select = t("Local build or npm package", "本地构建或已安装的 npm 包");
  const retain = t("Verify files and dependencies", "核验文件和依赖");
  const preview = t("Preview", "预览");
  const execute = t("Execution", "执行");
  const metadata = t(
    "Read metadata from loom.json",
    "读取 loom.json 中的元数据",
  );
  const modules = t("Load the retained modules", "加载保留的模块");

  if (compact) {
    return svg(
      540,
      title,
      description,
      icon("source", 29, 38),
      text(57, 32, "package.json + loom.yaml", "mono"),
      text(
        57,
        55,
        t("Selected TypeScript modules", "选定的 TypeScript 模块"),
        "sub",
      ),
      path("M29 58V82"),
      text(20, 106, "01", "key"),
      text(57, 106, compile, "label"),
      text(57, 130, inspect, "sub"),
      path("M29 118V159"),
      text(20, 184, "02", "key"),
      text(57, 184, assemble, "label"),
      text(57, 208, gather, "sub"),
      text(57, 230, verify, "sub"),
      path("M29 196V272H49"),
      rect(52, 252, 269, 103, true),
      text(66, 278, select, "body"),
      text(66, 309, t("Kernel retains a copy", "Kernel 保留安装副本"), "focus"),
      text(66, 334, retain, "sub"),
      path("M52 330H29V488", "wire"),
      path("M29 401H49"),
      path("M29 488H49"),
      node(52, 365, 269, preview, metadata, "eye"),
      node(52, 452, 269, execute, modules, "process"),
    );
  }
  return svg(
    415,
    title,
    description,
    icon("source", 35, 34),
    text(60, 40, "package.json  +  loom.yaml  +  TypeScript", "mono"),
    path("M35 54V72"),
    rect(22, 75, 298, 104),
    text(42, 106, "01", "key"),
    text(81, 106, compile, "label"),
    text(42, 136, inspect, "sub"),
    text(
      42,
      159,
      t("Read the selected definitions", "读取入口选中的定义"),
      "sub",
    ),
    path("M320 127H373"),
    rect(376, 75, 322, 104),
    text(396, 106, "02", "key"),
    text(435, 106, assemble, "label"),
    text(396, 136, gather, "sub"),
    text(396, 159, verify, "sub"),
    path("M537 179V198H173V216"),
    node(22, 219, 298, t("Selected package", "选中的软件包"), select, "box"),
    path("M320 255H373"),
    node(
      376,
      219,
      322,
      t("Kernel retains a copy", "Kernel 保留安装副本"),
      retain,
      "chip",
      true,
    ),
    path("M537 291V305H173V318"),
    path("M537 305V318"),
    node(22, 321, 298, preview, metadata, "eye"),
    node(376, 321, 322, execute, modules, "process"),
  );
}
