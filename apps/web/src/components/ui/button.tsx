import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center border-0 font-medium whitespace-nowrap shadow-xs ring-1 transition-[background-color,color,box-shadow,transform] duration-150 ease-[var(--ease-out-snappy)] outline-none select-none [-webkit-tap-highlight-color:transparent] focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-linear-to-b from-[color-mix(in_oklch,var(--primary),white_15%)] to-primary text-white ring-[color-mix(in_oklch,var(--primary),black_10%)] shadow-[inset_0_1px_0_0_color-mix(in_oklch,var(--primary),white_30%),0_1px_2px_0_rgb(0_0_0/0.05)] hover:from-[color-mix(in_oklch,var(--primary),white_30%)] hover:to-[color-mix(in_oklch,var(--primary),white_8%)] focus-visible:ring-[color-mix(in_oklch,var(--primary),black_10%)] disabled:opacity-70",
        outline:
          "bg-transparent text-foreground shadow-none ring-line hover:text-foreground hover:ring-foreground/25 aria-expanded:ring-foreground/25",
        secondary:
          "bg-card text-foreground ring-line hover:bg-muted aria-expanded:bg-card",
        ghost:
          "text-foreground shadow-none ring-0 hover:bg-muted aria-expanded:bg-muted",
        destructive:
          "bg-linear-to-b from-[color-mix(in_oklch,var(--destructive),white_15%)] to-destructive text-white ring-[color-mix(in_oklch,var(--destructive),black_10%)] shadow-[inset_0_1px_0_0_color-mix(in_oklch,var(--destructive),white_30%),0_1px_2px_0_rgb(0_0_0/0.05)] hover:from-[color-mix(in_oklch,var(--destructive),white_30%)] hover:to-[color-mix(in_oklch,var(--destructive),white_8%)]",
        link: "text-info-fg shadow-none ring-0 underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 gap-1.5 rounded-lg px-3 text-base leading-5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-5 gap-1 rounded-sm px-1.5 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-6.5 gap-1 rounded-md px-2 text-xs has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-2 rounded-lg px-4 text-base leading-5 has-data-[icon=inline-start]:pl-3.5",
        icon: "size-9 rounded-lg p-0",
        "icon-xs": "size-5 rounded-sm p-0 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-6.5 rounded-md p-0",
        "icon-lg": "size-10 rounded-lg p-0",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "default",
    },
  }
)
function Button({
  className,
  variant = "secondary",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
