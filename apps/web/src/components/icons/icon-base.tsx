import type { SVGProps } from "react";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children" | "ref"> {
  /** Kept for call-site compatibility. Kumo icons are single-color and follow currentColor. */
  accentColor?: string;
}
