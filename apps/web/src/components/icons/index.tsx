import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import {
  ArrowRightIcon as PArrowRight,
  CheckIcon as PCheck,
  CaretDownIcon as PCaretDown,
  CaretRightIcon as PCaretRight,
  XIcon as PX,
  SignOutIcon as PSignOut,
  MinusIcon as PMinus,
  SidebarSimpleIcon as PSidebarSimple,
  PlusIcon as PPlus,
  ArrowClockwiseIcon as PArrowClockwise,
  StopIcon as PStop,
  ArrowUUpLeftIcon as PArrowUUpLeft,
  TextAaIcon as PTextAa,
  CodeIcon as PCode,
  PencilSimpleIcon as PPencilSimple,
  FilePlusIcon as PFilePlus,
  FileCodeIcon as PFileCode,
  FileIcon as PFile,
  FilesIcon as PFiles,
  FolderPlusIcon as PFolderPlus,
  FolderIcon as PFolder,
  FolderOpenIcon as PFolderOpen,
  GitBranchIcon as PGitBranch,
  GitDiffIcon as PGitDiff,
  AsteriskIcon as PAsterisk,
  FloppyDiskIcon as PFloppyDisk,
  MagnifyingGlassIcon as PMagnifyingGlass,
  TerminalWindowIcon as PTerminalWindow,
  TrashIcon as PTrash,
  UploadSimpleIcon as PUploadSimple,
  CubeIcon as PCube,
  RobotIcon as PRobot,
  LightningIcon as PLightning,
  ChatCircleIcon as PChatCircle,
  ImageSquareIcon as PImageSquare,
  LockIcon as PLock,
  PaperPlaneRightIcon as PPaperPlaneRight,
  ShieldWarningIcon as PShieldWarning,
  CircleNotchIcon as PCircleNotch,
  WrenchIcon as PWrench,
} from "@phosphor-icons/react";
import type { IconProps } from "./icon-base.js";

export type { IconProps } from "./icon-base.js";

/** Wrap a Phosphor icon (Kumo's icon set, the app-wide weight from IconContext) behind the app's IconProps. */
function wrap(Glyph: PhosphorIcon, defaultClass = "h-4 w-4", extra = "") {
  return function BrowcodeIcon({ className = defaultClass, accentColor: _accent, ...rest }: IconProps) {
    return (
      <Glyph
        aria-hidden="true"
        className={`shrink-0 ${extra} ${className}`.trim()}
        {...(rest as object)}
      />
    );
  };
}
export const ArrowRightIcon = wrap(PArrowRight,"h-4 w-4");
export const CheckIcon = wrap(PCheck,"h-4 w-4");
export const ChevronDownIcon = wrap(PCaretDown,"h-4 w-4");
export const ChevronRightIcon = wrap(PCaretRight,"h-4 w-4");
export const CloseIcon = wrap(PX,"h-4 w-4");
export const LogOutIcon = wrap(PSignOut,"h-4 w-4");
export const MinusIcon = wrap(PMinus,"h-4 w-4");
export const PanelLeftIcon = wrap(PSidebarSimple,"h-4 w-4");
export const PlusIcon = wrap(PPlus,"h-4 w-4");
export const RefreshIcon = wrap(PArrowClockwise,"h-4 w-4");
export const StopIcon = wrap(PStop,"h-4 w-4");
export const UndoIcon = wrap(PArrowUUpLeft,"h-4 w-4");
export const CaseSensitiveIcon = wrap(PTextAa,"h-4 w-4");
export const CodeIcon = wrap(PCode,"h-4 w-4");
export const EditIcon = wrap(PPencilSimple,"h-4 w-4");
export const FileAddIcon = wrap(PFilePlus,"h-4 w-4");
export const FileCodeIcon = wrap(PFileCode,"h-4 w-4");
export const FileIcon = wrap(PFile,"h-4 w-4");
export const FilesIcon = wrap(PFiles,"h-4 w-4");
export const FolderAddIcon = wrap(PFolderPlus,"h-4 w-4");
export const FolderIcon = wrap(PFolder,"h-4 w-4");
export const FolderOpenIcon = wrap(PFolderOpen,"h-4 w-4");
export const GitBranchIcon = wrap(PGitBranch,"h-4 w-4");
export const GitDiffIcon = wrap(PGitDiff,"h-4 w-4");
export const RegexIcon = wrap(PAsterisk,"h-4 w-4");
export const SaveIcon = wrap(PFloppyDisk,"h-4 w-4");
export const SearchIcon = wrap(PMagnifyingGlass,"h-4 w-4");
export const TerminalIcon = wrap(PTerminalWindow,"h-4 w-4");
export const TrashIcon = wrap(PTrash,"h-4 w-4");
export const UploadIcon = wrap(PUploadSimple,"h-4 w-4");
export const WorkspaceIcon = wrap(PCube,"h-4 w-4");
export const AgentBotIcon = wrap(PRobot,"h-4 w-4");
export const BoltIcon = wrap(PLightning,"h-4 w-4");
export const ChatIcon = wrap(PChatCircle,"h-4 w-4");
export const ImageAddIcon = wrap(PImageSquare,"h-4 w-4");
export const LockIcon = wrap(PLock,"h-4 w-4");
export const SendIcon = wrap(PPaperPlaneRight,"h-4 w-4");
export const ShieldAlertIcon = wrap(PShieldWarning,"h-4 w-4");
export const SpinnerIcon = wrap(PCircleNotch,"h-4 w-4", "animate-spin");
export const WrenchIcon = wrap(PWrench,"h-4 w-4");

