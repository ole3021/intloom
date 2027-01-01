export const command = {
  overview: ({ name }: { name: string }) => `${name} [Loom | project | Run ID]
${name} open [target] [--data-dir DIR]
${name} <command> [arguments]

Project      project init   project add   project remove
             project list   project status
Develop      loom init   loom inspect   loom build
Use a Loom   loom list   loom info   run   receipt
Manage       loom install   loom versions   loom use   loom remove
             loom upgrade   loom migrate
Manage Runs  runs   state   answer   wait   result   history
             pause   resume   cancel   abandon
Settings     config show   config model   config inherit   config set
Connections  provider catalog   provider list   provider show
             provider add   provider update   provider remove
             provider login   provider logout   provider models
Service      kernel status   kernel start   kernel stop   kernel restart
             kernel upgrade

--json          Write one JSON object without prompting
-V, --version   Show the version
help <command>  Show usage, e.g. ${name} help run`,
  next: "Next",
  installCli:
    "To use intloom in your terminal, install it once with npm or Bun:",
  more: "Details",
  usage: "Usage",
  flags: "Options",
  arguments: "Arguments",
  commands: "Commands",
  aliases: "Aliases",
  byDefault: "Default",
  separator: "Separator",
  help: "Show usage.",
  helpAll: "Include hidden commands.",
  version: "Show the version.",
  escape: "Treat all following values as positional arguments.",
  loomInitHint: ({ name }: { name: string }) =>
    `Use ${name} loom init DIR to create a Loom source project.`,
  loomUsageHint: ({ name }: { name: string }) =>
    `Use ${name} loom init DIR for a standalone Loom or add --usage project for a project-only Loom. Use --project DIR to select an Intloom project in commands such as project add.`,
  projectInit:
    "Initialize an Intloom project in an existing directory (default: current).",
  projectAdd:
    "Enable NAME[@RANGE] or a build directory such as ./dist. Missing npm packages install globally with npm install -g.",
  projectRemove: "Disable a project-only Loom and keep its files.",
  projectList: "List enabled Looms and their installations.",
  projectStatus:
    "Check each operation, its models and shared project requirements.",
  projectPaths: "File operations",
  existingPaths: "Existing paths",
  confirmPaths:
    "Enable this Loom with the existing paths? This does not grant overwrite access.",
  acceptPaths: "Acknowledge existing paths after review.",
  projectResult: {
    created: "Project created",
    ready: "Project ready",
    removed: "Disabled",
    added: "Enabled",
    "confirmation-required": "Review existing paths and retry with --confirm.",
  },
  duplicateRoot: "Use either DIR or --project DIR.",
  description: "Build Looms and manage local Runs.",
  uuid: "Provide the full UUID.",
  positiveInteger: "Enter a positive integer.",
  nonempty: "Provide a nonempty value.",
  checkValue: "Check the value.",
  invalidOptions: "Check the options for this command.",
  unknownCommand: "Unknown command. Check the list of commands.",
  invalidArguments: "Invalid command or arguments.",
  invalidJson: "Input must contain valid JSON.",
  invalidEncoding: "Input must be valid UTF-8.",
  missingAnswer: "An answer is required.",
  singleAnswer: "Supply one answer, or /custom followed by its text.",
  confirmation: "Use /true or /false to answer a confirmation.",
  unknownSlash:
    "Unknown or unavailable answer command. Use // for a literal slash.",
  choicesArray: "Supply a JSON array of choices.",
  choiceOnly: "Only choice questions accept --choice and --custom.",
  customUnavailable: "This question does not allow custom choices.",
  singleOnly: "Select exactly one option.",
  envName: "Pass a variable name to --env without its value.",
  missingEnv: "Environment variable not set",
  invalidTarget:
    "Expected an npm package name or name@exact-version. Use ./ for a local path.",
  invalidPackage: "Provide a valid Loom package name with --name.",
  destinationExists:
    "Cannot initialize this directory. Resolve these conflicts first:",
  showJson: "Write one JSON object without prompting.",
  dataDir:
    "Kernel data directory (~/.intloom, or ~/.intloom-dev for intloom-dev).",
  projectDir: "Choose a project directory.",
  workDirFlag: "Use this working directory for a standalone Run.",
  inputFile: "Read the complete JSON input from a file or - for stdin.",
  globalModulesDir: "Select the service’s global npm modules directory.",
  envFlag: "Pass a variable by name for this Code execution. Repeatable.",
  forceFlag: "Cancel all active Runs of this instance and wait for cleanup.",
  requestId: "Request UUID supplied to run or returned in its receipt.",
  requestIdFlag: "Unique ID for this submission. Defaults to a new UUID.",
  requestIdLabel: "Request ID",
  receipt: "Look up a submission by request ID.",
  receiptOverview:
    "Use the same Kernel data directory as the run command. A missing receipt can still appear later. This command never resubmits a Run.",
  receiptPending: "No receipt yet. The request may still be in progress.",
  checkReceipt: "Check receipt",
  submissionUnknown:
    "Could not confirm acceptance. Check the receipt before submitting again.",
  duplicateRequest:
    "This request ID was already accepted. No new Run was created.",
  runId: "Run ID returned on acceptance.",
  sourceDir: "Loom source directory.",
  init: "Create a Loom source project with a Code entry. Existing files are preserved. Install dependencies separately.",
  loomUsage:
    "Runs independently by default (standalone). Choose project to require enabling the Loom in each project.",
  nameFlag:
    "npm package name. Defaults to the existing package name or the directory name.",
  created: "Created",
  installNeeded: "Dependency not installed",
  afterInstall: "After installing",
  loomInspect:
    "Check sources and preview entries and Workflow paths without replacing dist or starting a Run. Use --json for full schemas.",
  inspectLabel: "Inspection",
  build: "Build a distributable npm package.",
  sourceDefault: "Loom source directory. Defaults to the current directory.",
  buildLabel: "Build",
  hint: "Hint",
  previousBuild:
    "The previous build is still in dist. Rebuild successfully before testing your changes.",
  projectPreview:
    "Static preview. Enable this build in a project before running it.",
  buildId: "Build ID",
  entryId: "Entry",
  operation: "Operation",
  entries: "Operations",
  chooseEntry: "Choose an operation",
  entryFlag: "Choose an operation by entry ID.",
  requireEntry: "Specify --entry ID. Available operations:",
  invalidEntry: "Use a named export identifier for --entry.",
  filterEntry: "Filter by Loom entry ID.",
  failedStep: "Failed Step",
  built: "Built",
  checked: "Check passed",
  distUnchanged: "dist unchanged",
  compilerWarning: "Warning",
  invalidInstalled: "Specify an installed package name without a version.",
  packageTarget: "Standalone npm package name with an optional exact version.",
  exactVersion:
    "Specify a managed package as NAME@VERSION with an exact version.",
  perRun: "Working directory  Created for each Run",
  workDirRequired:
    "Working directory required. Specify --work-dir DIR with run.",
  workDir: "Working directory",
  specified: "this request",
  project: "Project",
  global: "Global",
  standalone: "Runs independently",
  projectOnly: "Requires a project",
  store: "Data storage",
  binding: "Selected version and source",
  host: "Host",
  requiredPurposes: "Required model purposes",
  missingPurposes: "Missing model purposes",
  loom: "Develop, find and manage Looms.",
  loomInstall: "Install a standalone Loom into this Kernel data directory.",
  installOverview:
    "The first explicit install selects the default. Further installs keep the current default. npm install scripts are disabled. Review packages before using them.",
  fromGlobal:
    "Import the existing global npm installation and keep its settings and storage.",
  loomVersions:
    "List managed versions, defaults and shared storage compatibility.",
  loomUse:
    "Select a default version and apply any pending shared storage migrations.",
  loomRemove:
    "Remove a managed version and keep Run history, settings and data.",
  removedLoom: "Removed",
  loomMigrate: "Migrate a local build or project-only Loom’s shared storage.",
  migrationOverview:
    "Runs pending migrations on a copy and keeps the original data as a backup. Complete or cancel open Runs before migrating.",
  migrateManaged:
    "Select the installed version with loom use NAME@VERSION to apply its migrations.",
  storeStatus: {
    ready: "Ready",
    "migration-required": "Migration required",
    incompatible: "Incompatible",
  },
  loomList:
    "List installed or project-enabled Looms without installing any packages.",
  noneEnabled: "No Looms enabled",
  noneInstalled: "No compatible Looms found",
  loomUpgrade: "Upgrade the default standalone Loom to npm’s latest release.",
  upgradeTarget: "Installed standalone npm package name without a version.",
  upgradeOverview:
    "Checks the latest tag and selects the update after any shared storage migrations succeed. The global npm directory stays unchanged. No Run is created.",
  upgraded: "Upgraded",
  currentLoom: "No newer release",
  restartToUpgrade:
    "The running Kernel does not support Loom upgrades. Let active Runs finish, then restart it with the updated CLI.",
  npmDirectory: "Global npm directory",
  npmPermission:
    "npm access denied. Check write access to the installation directory and npm cache.",
  installDirectory: "Installation directory",
  unavailable: "Unavailable",
  example: "Example",
  loomInfo:
    "Inspect the source, version, inputs, permissions and requirements.",
  onlyInputs: "Show only the input description and argument examples.",
  lookupTarget: "Installed NAME, NAME@VERSION or built directory.",
  input: "Input",
  permissions: "Declared permissions",
  none: "None",
  scopeLoom: "Choose an installed Loom or a local build.",
  scopeError: "Only config show --effective accepts both --project and --loom.",
  workDirScopeError:
    "Use --work-dir only with --effective --loom for a standalone Loom.",
  settingsObject:
    "Use the settings object from config show. Check the scope and model references and omit credentials.",
  replaced: "Replaced all settings",
  cleared: "Cleared settings",
  effectiveSettings: "Effective settings",
  noEffective: "No effective models",
  savedSettings: "Saved settings",
  noSettings: "No settings at this scope",
  config: "Manage global, project or Loom settings.",
  configModel: "Select one model for a purpose in this scope.",
  configInherit: "Clear just one purpose to restore inheritance.",
  modelPurpose: "Choose default, reasoning or coding.",
  modelId: "Model ID from provider models. Keep any slashes.",
  modelEffort:
    "Save a model level, @author (automatic when omitted) or @service (omit the parameter).",
  runEffort: "Choose a level, @author or @service for all Agents in this Run.",
  stepEffort:
    "Override an Agent by static step path, e.g. documents.review.check. Omit loop indexes. Repeat for different steps.",
  clearEffort: "Discard this Run's temporary effort choices on continuation.",
  stepEffortSyntax:
    "Use --step-effort STEP=LEVEL with a nonempty step path and value.",
  duplicateStepEffort: "Specify --step-effort only once per step.",
  invalidEffort: "Choose a model effort level, @author or @service.",
  clearEffortConflict:
    "Use --clear-effort on its own or replace the choices with --effort or --step-effort.",
  effortInputsConflict: "Omit --inputs to preview reasoning effort.",
  effort: {
    preview: "Reasoning effort preview",
    request: "Requested effort",
    reported: "Reported effort",
    tokens: "Reasoning tokens",
    unreported: "Not reported",
    coverage: (reported: number, total: number) =>
      `${reported}/${total} Agent executions reported`,
    supported: "Available levels",
    service_default: "Service default",
    single: "This step",
    run: "This Run",
    agent: "Agent suggestion",
    step: "Step suggestion",
    global: "Global setting",
    project: "Project setting",
    loom: "Loom setting",
    host: "Host setting",
    missing_model: "Model unavailable",
    unsupported_effort: "Unsupported effort",
    unsupported_adapter: "Adapter cannot set reasoning effort",
    unknown_effort: "Level not verified",
    unknown_suggestion: "Suggested level not verified. Using service default.",
    unsupported_suggestion:
      "Suggested level unsupported. Using service default.",
  },
  modelSaved: "Model saved",
  modelCleared: "Model override cleared",
  configShow:
    "Read saved settings or inspect effective values and their sources.",
  effective:
    "Show effective models, their sources and any missing requirements for the selected Loom.",
  configSet:
    "Replace the entire scope. An empty object {} clears its overrides.",
  settingsFile: "Complete settings JSON file or - for stdin.",
  provider: "Manage provider connections, authorization and models.",
  providerCatalog: "List templates or inspect a template's fields and catalog.",
  providerList: "List connections, optionally filtered by template.",
  providerShow: "Inspect a connection, its target and authorization status.",
  providerModels:
    "List enabled models, reasoning choices and other candidates.",
  providerRefresh:
    "Refresh the account catalog. A failed refresh exits with code 1.",
  providerSources: {
    account: "Account catalog",
    shared: "Shared catalog",
    manual: "Manual models",
  },
  catalogStatus: {
    not_loaded: "Not loaded",
    synced: "Synced",
    stale: "Refresh failed. Showing cached models.",
    error: "Could not load account models.",
  },
  providerAdd: "Create a connection. Use provider login to authorize it.",
  providerUpdate:
    "Change selected fields, or replace the connection with --input-file.",
  providerRemove:
    "Remove the connection. Log out first to clear local authorization.",
  providerLogin: "Authorize this connection in the provider process.",
  providerLogout:
    "Clear the provider's local authorization for this connection.",
  providerStdin: "Pass piped stdin directly to the API key provider.",
  providerType: "Template ID from provider catalog.",
  providerInstance: "Connection ID (instance) from provider list.",
  providerId: "Connection ID. Generated when omitted.",
  providerName: "Display name. Changing it preserves model references.",
  providerUrl: "API root URL including any version path.",
  providerAuth: "Authentication method allowed by the template.",
  providerProtocol: "Request protocol allowed by the template.",
  providerOrg: "Organization ID for templates that support it.",
  providerProject: "Project ID for templates that support it.",
  providerModel: "Enable just these model IDs. Repeat for multiple models.",
  providerAllModels: "Follow the template's model catalog.",
  providerNoModels: "Disable every model.",
  providerFile:
    "Complete connection settings as JSON without credentials, or - for stdin.",
  providerFileConflict: "Choose --input-file or individual connection options.",
  providerModelConflict: "Choose --model, --all-models or --no-models.",
  providerEditMissing: "Specify a change or supply --input-file.",
  providerObject:
    "Supply one connection object without credentials or unknown fields.",
  providerUnknown: "Template not found. Check provider catalog.",
  providerMissing: "Connection not found. Check provider list.",
  providerEmpty: "No connections",
  providerNoAuth: "This connection needs no authorization.",
  providerPipeRequired:
    "Pipe the API key to provider login --stdin or log in from a terminal.",
  providerPipeOnly: "Use --stdin only with a piped API key.",
  providerBrowser: "Start browser authorization in a terminal without --json.",
  providerAuthorized: "Authorized",
  providerRequired: "Login required",
  providerAnonymous: "No authorization required",
  providerSignedOut: "Signed out locally",
  providerRemoved: "Connection removed",
  providerSaved: "Connection saved",
  providerEnabled: "Enabled models",
  catalogDefault: "Catalog default",
  providerCandidates: "Other candidates",
  providerFixed: "Fixed",
  providerAdvanced: "Advanced",
  ready: "Kernel ready",
  instance: "Instance",
  dataDirLabel: "Data directory",
  stopped: "Kernel stopped",
  notStarted: "Kernel is not running",
  blockedStop: "Kernel still running. This instance has active Runs.",
  blockedRestart: "Kernel restart blocked. This instance has active Runs.",
  viewRuns: "View Runs",
  forceWarning: "--force cancels every active Run on this instance",
  kernel: "Manage the local Kernel service.",
  kernelStatus: "Probe the service without starting it.",
  kernelStart: "Start or reuse the local service.",
  kernelStop: "Stop an idle service. Cancelling active Runs requires --force.",
  kernelRestart:
    "Restart this Kernel. A newer client follows the Kernel upgrade procedure.",
  kernelUpgrade: "Switch to the Kernel shipped with this client.",
  kernelUpgradeOverview:
    "Use --plan to review affected Runs. --wait leaves the service running until idle. --confirm pauses active Workflows and terminates standalone Code and Agent Runs. Retrying an uncommitted Step may repeat external operations.",
  kernelDraining: "Kernel stopping",
  upgradePlan: "Review the upgrade without changing the service.",
  upgradeFlagConflict: "Choose only one of --plan, --wait and --confirm.",
  upgradeBusy: "The Kernel is processing requests. Wait until it is idle.",
  upgradeAction: {
    pause: "Pause and retry",
    terminate: "Terminate",
    wait: "Wait",
  },
  upgradeChoice: "Review the Kernel upgrade",
  waitForRuns: "Wait for active Runs to finish",
  proceedUpgrade: "Accept the effects shown above and upgrade",
  confirmUpgrade:
    "Confirm the upgrade, including any listed terminations and Step retries.",
  keepKernel: "Keep the current Kernel",
  supplyEnv: "Supply the environment again to resume",
  upgradeReport: "Upgrade at startup",
  retryRisk:
    "Retrying an uncommitted Step can repeat file writes, storage changes, model calls and external operations.",
  skip: "Skip",
  defer: "Defer",
  typeText: "Enter text",
  blank: "No text entered",
  submitBlank: "Submit empty text",
  yes: "Yes",
  no: "No",
  custom: "Custom",
  customOption: "Custom choice",
  textOnly: "Only text questions accept --text and --text-file.",
  utf8Answer: "The answer must be valid UTF-8 text.",
  answer: "Submit one answer by question ID.",
  answerOverview:
    "Get the question ID from state. Omit the answer to use arrow keys and Space in a terminal. --json requires an answer.",
  answerRules:
    "Choose a positional answer or flags. Skip, defer and custom choices require permission from the question.",
  answerForms:
    "Supports /true, /false, /skip, /defer, /custom TEXT and JSON arrays of choices.",
  answerSlash:
    "Use // for a literal leading slash. --text preserves the original text.",
  yesFlag: "Answer yes to a confirmation.",
  noFlag: "Answer no to a confirmation.",
  textFlag: "Text answer.",
  textFile: "Read UTF-8 text from a file or - for stdin.",
  choiceFlag: "Use a stable option value. Repeat for multiple selections.",
  customFlag: "Supply a custom choice. Repeat for multiple selections.",
  skipFlag: "Skip this question.",
  deferFlag: "Defer this question and keep its ID.",
  questionId: "Question ID from state.",
  answerValue: "Answer or slash command for this question.",
  customValue: "Custom text after /custom for a single choice.",
  answerConflict: "Choose one way to answer.",
  provideAnswer:
    "Provide an answer such as --yes, --text TEXT or --choice VALUE.",
  missingQuestion: "Question not found",
  answered: "Already answered",
  skipped: "Skipped",
  cancelled: "Cancelled",
  acceptedAnswer: "Answer accepted",
  deferred: "Deferred",
  correctAnswer: "Correct your answer",
  answerAgain: "Answer again",
  completed: "Completed",
  failed: "Failed",
  preparing: "Preparing",
  pausing: "Pausing",
  paused: "Paused",
  unsupportedRecord: "This record has an unsupported format.",
  resumeAbandoned: "Continuation given up",
  pause: "Pause a Workflow and stop its current attempt.",
  abandon: "Give up continuation for a failed Workflow.",
  abandonWarning:
    "Permanently give up continuation for this failed Workflow and preserve its result and history.",
  confirmAbandon:
    "Use --confirm to permanently give up continuation for this failed Workflow.",
  resumeRequired:
    "The answer was saved. Resume the Workflow after restoring any missing resources or environment variables.",
  userPause: "Paused by the user",
  upgradePause: "Paused for Kernel upgrade",
  running: "Running",
  cancelling: "Cancelling",
  finalizing: "Finalizing",
  finished: "Ended",
  interrupted: "Interrupted",
  step: "Step",
  noQuestions: "No pending questions",
  cannotAnswer: "Answers cannot be submitted right now.",
  viewResult: "View result",
  text: "Text",
  confirm: "Confirmation",
  single: "Single choice",
  multiple: "Multiple choice",
  available: "Available",
  partial: "Partially available",
  correction: "Correction",
  reply: "Answer",
  later: "Check later",
  noValue: "No business value returned",
  written: "Created",
  overwritten: "Overwritten",
  undeclared: "Undeclared",
  allOutputs: "Complete",
  incomplete: "Incomplete",
  declared: "Declared outputs",
  inspect: "Investigate",
  pending: "Pending",
  submitted: "Submitted",
  rejected: "Rejected",
  stepStarted: "Started",
  stepCommitted: "Committed",
  runCreated: "Run created",
  question: "Question",
  submission: "Answer",
  file: "File",
  component: "Component execution",
  tool: "Tool",
  interruption: "Interruption",
  modelWarning: "Model warning",
  noCompletion: "No completion recorded",
  returned: "Returned",
  noFailures: "No failures recorded",
  noHistory: "No history yet",
  failures: "Failures",
  historyHighlights: "Key events",
  wholeInput: "Full input  --input JSON or --input-file FILE",
  required: "Required",
  optional: "Optional",
  noInput: "No input needed",
  or: "or",
  orSeparator: " or ",
  fieldSyntax: "--field requires KEY=VALUE.",
  duplicateField: "Each input field may be supplied only once.",
  noMatchingFields:
    "Fields do not match the input description. Check loom info TARGET --inputs.",
  ambiguousField: "Ambiguous field type. Use --input-file FILE.",
  pathCount: ({ key, min, max }: { key: string; min: number; max: number }) =>
    `Expected path count for ${key}: ${min === max ? min : `${min}–${max}`}.`,
  complexInput: "Complex fields require --input JSON or --input-file FILE.",
  inputMode: "Choose an input method",
  selectDirectory: "Choose a directory",
  selectFile: "Choose a file",
  typeInteger: "Enter an integer",
  typeNumber: "Enter a number",
  values: "Values",
  runs: "List Runs newest first with filters and pagination.",
  runsOverview:
    "open includes all unfinished Runs. --active lists Runs scheduled by this instance.\nKeep the same filters when passing nextCursor.",
  active: "Only list Runs scheduled by this instance.",
  filterLoom: "Filter by Loom package name without a version.",
  phase: "Filter by execution phase.",
  status: "Filter by Run status.",
  limit: "Page size 1–1000. Default 10 in text and 100 in JSON.",
  limitError: "--limit requires an integer from 1 to 1000.",
  cursor: "Use nextCursor from the previous page.",
  emptyRuns: "No matching Runs",
  all: "All",
  lastPage: "End of list",
  nextPage: "Next page",
  view: "View",
  state:
    "Read one snapshot and its questions. Full JSON may include drafts and closed questions.",
  questions: "Show pending and deferred questions without drafts.",
  runNotFound: "Run not found",
  history:
    "Read the history, a single history entry or a component execution for this Run.",
  historyOverview:
    "Text shows key events. --json returns all summaries in order.\nChoose one of --failures, --entry or --execution. Explicit details may contain inputs or answers.",
  filterFailures: "Show only records with failed status.",
  entry: "Read the full record of a single event.",
  execution: "Read a component’s input and return value.",
  historyConflict: "Choose only one of --failures, --entry or --execution.",
  noEntry: "History entry not found for this Run",
  noExecution: "Component execution not found for this Run",
  fileNotRecorded: "No record of this file in the Run",
  fileOutside: "File outside the working directory",
  fileUnavailable: "File currently unreadable",
  result: "Read the final result once. Exit 3 means it is not ready yet.",
  wait: "Wait without answering. Exit 3 for a question, pause, interruption or timeout.",
  timeout: "Stop waiting after this many seconds without cancelling the Run.",
  timeoutRange: "Use a whole number of seconds from 1 to 2147483.",
  timedOut: "Wait timed out. The Run was left unchanged.",
  resultOverview:
    "Read the result once. Exit 3 means it is not ready yet.\nChoose one of --value, --files, --outputs or --locate.\nReceipts describe past writes. --locate checks current readability separately.",
  value: "Read the full business value.",
  files: "List recorded file writes.",
  outputs: "Show declared outputs, paths and checks.",
  locate:
    "Check a recorded absolute file path. Exit 0 when currently readable.",
  resultConflict: "Choose one of --value, --files, --outputs or --locate.",
  locateAbsolute: "--locate requires an absolute path from a file receipt.",
  readable: "Currently readable",
  notReady: "Result not ready",
  cancelRequested: "Cancellation requested",
  cancelAlready: "Cancellation already requested",
  finishing: "Finalizing",
  cancel: "Request cancellation. Check result for the final reason.",
  resume:
    "Continue an eligible Workflow under the same ID. Uncommitted steps may run again.",
  resumeOverview:
    "Continue an eligible Workflow under the same ID. Uncommitted steps may run again.\nSupply fresh environment variables for this attempt.\nEffort choices persist on this Run. Supplying any new choices replaces the full set.",
  resumed: "Continuation accepted",
  run: "Run a Loom, answer questions in the terminal and see the result.",
  detach:
    "Return the receipt on acceptance. Check progress with state or wait.",
  leftRunning:
    "Stopped waiting. The Run was not cancelled and may still incur charges.",
  checkRun: "Check progress",
  cancelRun: "Cancel the Run",
  emptyResult:
    "Run completed without a return value or recorded file delivery.",
  targetOverview:
    "Choose a built directory or npm package. Missing bare names are installed. Running an exact version keeps the current default.\nWithout --entry ID, run selects the sole operation or the author's default. If several operations have no default, choose one in a terminal or pass --entry ID in scripts, pipes and JSON mode.",
  inputOverview:
    "Choose full JSON or field flags. Input defaults to {}. In a terminal you can fill in required fields and answer questions as you go.",
  runOverview:
    "By default, run waits for the result, including with --json. Pipes, --input-file - and --json skip prompts.\nExit 3 when an answer or continuation is needed. Ctrl+C stops waiting. The Run may still incur charges.\nIf acceptance is unclear, check receipt REQUEST_ID before submitting again.",
  packageFlag:
    "Select an installed NAME or NAME@VERSION. Projects require a bare name.",
  prompt: "Set the prompt field.",
  field: "Set a top-level field. Repeatable.",
  fileFlag: "Append to the files array. Repeatable.",
  folderFlag: "Append to the folders array. Repeatable.",
  inputFlag: "Complete JSON input. Cannot be used with --input-file.",
  attachFile: "Attach a file to a Code or Workflow entry. Repeatable.",
  attachDir: "Attach a directory to a Code or Workflow entry. Repeatable.",
  target: "Built directory or npm name with an optional exact version.",
  targetConflict:
    "Choose exactly one of TARGET, --source DIR and --package NAME.",
  projectNeedsPackage: "--project requires --package or --source.",
  sourceBinding:
    "For a project-only Loom, enable this build with project add first and use --project DIR. Omit --project for standalone Looms.",
  loopProgress: (
    current: number | undefined,
    completed: number,
    total: number,
  ) =>
    `${current ? `Current ${current} · ` : ""}Completed ${completed}/${total}`,
  repeatProgress: (
    current: number | undefined,
    completed: number,
    max: number,
  ) =>
    `${current ? `Round ${current} · ` : ""}Completed ${completed} · limit ${max}`,
  modelStats:
    "Agent Executions / generations / corrections / requests / tool calls",
  durations: "Elapsed / execution / waiting / paused / model (ms)",
  knownTokens: "Known tokens (input / output / total)",
  incompleteUsage: "incomplete usage",
  projectWorkDir:
    "A project-only Loom uses its project directory. Omit --work-dir.",
  inputConflict: "Use only one of --input and --input-file.",
  fieldConflict:
    "Do not combine full JSON with --prompt, --field, --file or --folder.",
  npmOnly: "--global-modules-dir applies only to npm packages.",
  needsWorkDir:
    "This Loom requires a working directory. Specify --work-dir DIR.",
  configure: "Check configuration",
  setupModels: "Select the operation and press m to configure models",
  missingModelConfig: "Missing model configuration",
  accepted: "Run accepted",
  invalid: "Invalid arguments",
  cancelledInput: "Input cancelled  Nothing submitted",
  noPrompts: "This terminal cannot prompt. Supply the input as arguments.",
  multipleKeys: "↑↓ Move   Space Toggle   Enter Submit   Esc Cancel",
  oneKeys: "↑↓ Choose   Enter Confirm   Esc Cancel",
  textKeys: "Enter Confirm   Esc Cancel",
  readableDir: "Select a readable directory",
  readableFile: "Select a readable file",
  openDirectory: "Press Tab to enter the directory and choose a file",
  pathKeys: "↑↓ Choose   Tab Complete   Enter Confirm   Esc Cancel",
  typeDir: "Enter a directory path",
  typeFile: "Enter a file path",
  noMatches: "No matches",
  pickOne: "Press Space to select at least one option",
  deferOnly: "Choose Skip or Defer on its own",
  listSep: ", ",
  migrateModel: "Use config set --input-file FILE to save model settings.",
  invalidValue: ({ name, expected }: { name: string; expected: string }) =>
    `Invalid ${name}. ${expected}`,
  enumFlag: ({ name, values }: { name: string; values: string }) =>
    `--${name} accepts ${values}.`,
  missingFlag: ({ name }: { name: string }) => `Provide a value for --${name}.`,
  onceFlag: ({ name }: { name: string }) => `Specify --${name} only once.`,
  missingArgument: ({ name }: { name: string }) => `Missing argument ${name}.`,
  tooManyArguments: ({ count }: { count: number }) =>
    `Too many positional arguments. Maximum ${count}.`,
  suggestOption: ({ options }: { options: string }) =>
    `Unknown option. Try ${options}.`,
  suggestCommand: ({ options }: { options: string }) =>
    `Unknown command. Try ${options}.`,
  helpUsage: ({ name }: { name: string }) =>
    `Usage  ${name} help [command [subcommand]]`,
  groupUsage: ({ name, verb }: { name: string; verb: string }) =>
    `${name} ${verb} <subcommand> [options]`,
  compilerFailed: ({
    action,
    count,
    dir,
  }: {
    action: string;
    count: number;
    dir: string;
  }) =>
    `${action} failed  ${count} ${count === 1 ? "issue" : "issues"}  ${dir}`,
  loomCount: ({ count }: { count: number }) =>
    `${count} ${count === 1 ? "Loom" : "Looms"}`,
  settingsChange: ({ label, change }: { label: string; change: string }) =>
    `${change}  ${label}`,
  textHint: ({ actions }: { actions: string }) =>
    `Enter text or press Enter on a blank line to choose ${actions}`,
  questionClosed: ({
    label,
    questionId,
  }: {
    label: string;
    questionId: string;
  }) => `Question  ${label}  ${questionId}`,
  pendingQuestions: ({ count }: { count: number }) =>
    `${count} ${count === 1 ? "question" : "questions"} pending`,
  moreChars: ({ count }: { count: number }) =>
    `${count} more ${count === 1 ? "character" : "characters"}`,
  fileCount: ({ count }: { count: number }) => `File receipts  ${count}`,
  moreFiles: ({ count }: { count: number }) =>
    `${count} more ${count === 1 ? "file" : "files"}`,
  moreIssues: ({ count }: { count: number }) =>
    `${count} more ${count === 1 ? "issue" : "issues"}`,
  moreRecords: ({ count }: { count: number }) =>
    `${count} more ${count === 1 ? "record" : "records"}`,
  historyCount: ({ label, count }: { label: string; count: number }) =>
    `${label}  ${count}`,
  booleanExpected: ({ key }: { key: string }) =>
    `${key} requires true or false.`,
  integerExpected: ({ key }: { key: string }) => `${key} requires an integer.`,
  numberExpected: ({ key }: { key: string }) => `${key} requires a number.`,
  scalarExpected: ({ key, example }: { key: string; example: string }) =>
    `Use ${example} for ${key}.`,
  noPaths: ({ key, example }: { key: string; example: string }) =>
    `${key} does not accept paths. Use ${example}.`,
  runCount: ({ count }: { count: number }) =>
    `${count} ${count === 1 ? "Run" : "Runs"} on this page`,
  missingModelHint: "Check missing model purposes",
  interruptedBy: ({ signal }: { signal: string }) => `Interrupted (${signal})`,
};
export type CommandMessages = typeof command;
