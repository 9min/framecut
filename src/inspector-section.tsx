import { type ReactNode, useState } from 'react'

// Keep the native disclosure and keyboard controls. Construct the fields
// on first use, then preserve their draft values while the panel is closed.
export function InspectorSection({
  className,
  heading,
  children,
}: {
  className: string
  heading: ReactNode
  children: () => ReactNode
}) {
  const [ready, mount] = useState(false)
  const reveal = () => mount(true)
  return (
    <details
      className={className}
      onToggle={(event) => {
        if (event.currentTarget.open) reveal()
      }}
    >
      <summary onClick={reveal}>{heading}</summary>
      {ready && children()}
    </details>
  )
}
