import { useI18n } from "@rspress/core/runtime";
import {
  CodeButtonGroup as BaseCodeButtonGroup,
  type CodeButtonGroupProps,
  getCopyableText,
} from "@rspress/core/theme-original";
import { CopyButton, useCopy } from "./copy-button.tsx";

export function CodeButtonGroup(props: CodeButtonGroupProps) {
  const t = useI18n();
  const action = useCopy(props.copyElementRef, (element) =>
    getCopyableText(element, {
      ignoreClasses: ["linenumber"],
      ignoreSelectors: [".rp-copy-ignore"],
    }),
  );
  return (
    <div className="code-actions">
      <BaseCodeButtonGroup {...props} showCopyButton={false} />
      {props.showCopyButton !== false && (
        <CopyButton
          action={action}
          label={t("codeButtonGroupCopyButtonText")}
        />
      )}
    </div>
  );
}
