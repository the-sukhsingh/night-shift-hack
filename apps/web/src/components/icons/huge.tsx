import {
  AiBrain01Icon,
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowMoveDownRightIcon,
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  Attachment01Icon,
  BotIcon,
  Cancel01Icon,
  CancelCircleIcon,
  CheckListIcon,
  CheckmarkCircle02Icon,
  CircleIcon,
  ComputerTerminal01Icon,
  Copy01Icon,
  DashedLineCircleIcon,
  File01Icon,
  File02Icon,
  FileCodeIcon,
  Flag01Icon,
  Folder01Icon,
  FolderSearchIcon,
  GitCompareIcon,
  Globe02Icon,
  Image01Icon,
  Layers01Icon,
  LeftToRightListBulletIcon,
  Loading03Icon,
  Message01Icon,
  PencilEdit02Icon,
  PlayIcon,
  RecordIcon,
  RotateLeft01Icon,
  Route01Icon,
  Search01Icon,
  SecurityCheckIcon,
  SecurityWarningIcon,
  SourceCodeIcon,
  TestTube01Icon,
  Tick02Icon,
  UnavailableIcon,
  Undo02Icon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type HugeiconsProps, type IconSvgElement } from "@hugeicons/react";

export type HugeIconProps = Omit<HugeiconsProps, "ref" | "icon"> & {
  /** Accepted for Phosphor call sites; Hugeicons has a single stroke style. */
  weight?: string;
};

/**
 * Wraps a Hugeicons glyph as a component with the Lucide/Phosphor call shape
 * (`<Icon className="size-4" />`), so swapping icon sets only touches imports.
 * Size defaults to 1em like Phosphor; a size-* class overrides it.
 */
function huge(icon: IconSvgElement, name: string) {
  function Icon({ size = "1em", strokeWidth = 1.5, weight: _weight, ...rest }: HugeIconProps) {
    return <HugeiconsIcon icon={icon} size={size} strokeWidth={strokeWidth} aria-hidden {...rest} />;
  }
  Icon.displayName = name;
  return Icon;
}

export const AiBrain = huge(AiBrain01Icon, "AiBrain");
export const AlertCircle = huge(AlertCircleIcon, "AlertCircle");
export const ArrowDown = huge(ArrowDown01Icon, "ArrowDown");
export const ArrowMoveDownRight = huge(ArrowMoveDownRightIcon, "ArrowMoveDownRight");
export const ArrowRight = huge(ArrowRight01Icon, "ArrowRight");
export const ArrowUpRight = huge(ArrowUpRight01Icon, "ArrowUpRight");
export const Attachment = huge(Attachment01Icon, "Attachment");
export const Bot = huge(BotIcon, "Bot");
export const Cancel = huge(Cancel01Icon, "Cancel");
export const CancelCircle = huge(CancelCircleIcon, "CancelCircle");
export const CheckList = huge(CheckListIcon, "CheckList");
export const CheckmarkCircle = huge(CheckmarkCircle02Icon, "CheckmarkCircle");
export const Circle = huge(CircleIcon, "Circle");
export const Terminal = huge(ComputerTerminal01Icon, "Terminal");
export const Copy = huge(Copy01Icon, "Copy");
export const DashedCircle = huge(DashedLineCircleIcon, "DashedCircle");
export const File = huge(File01Icon, "File");
export const FileText = huge(File02Icon, "FileText");
export const FileCode = huge(FileCodeIcon, "FileCode");
export const Flag = huge(Flag01Icon, "Flag");
export const Folder = huge(Folder01Icon, "Folder");
export const FolderSearch = huge(FolderSearchIcon, "FolderSearch");
export const GitCompare = huge(GitCompareIcon, "GitCompare");
export const Globe = huge(Globe02Icon, "Globe");
export const Image = huge(Image01Icon, "Image");
export const Layers = huge(Layers01Icon, "Layers");
export const ListBullet = huge(LeftToRightListBulletIcon, "ListBullet");
export const Loading = huge(Loading03Icon, "Loading");
export const Message = huge(Message01Icon, "Message");
export const PencilEdit = huge(PencilEdit02Icon, "PencilEdit");
export const Play = huge(PlayIcon, "Play");
export const Record = huge(RecordIcon, "Record");
export const RotateLeft = huge(RotateLeft01Icon, "RotateLeft");
export const Route = huge(Route01Icon, "Route");
export const Search = huge(Search01Icon, "Search");
export const SecurityCheck = huge(SecurityCheckIcon, "SecurityCheck");
export const SecurityWarning = huge(SecurityWarningIcon, "SecurityWarning");
export const SourceCode = huge(SourceCodeIcon, "SourceCode");
export const TestTube = huge(TestTube01Icon, "TestTube");
export const Tick = huge(Tick02Icon, "Tick");
export const Unavailable = huge(UnavailableIcon, "Unavailable");
export const Undo = huge(Undo02Icon, "Undo");
export const Wrench = huge(Wrench01Icon, "Wrench");
