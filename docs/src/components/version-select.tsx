'use client'

import { ChevronDown } from 'lucide-react'
import { useRouter } from 'next/navigation'

type VersionSelectProps = {
  current: string
  choices: { url: string; label: string }[]
}

export function VersionSelect({ current, choices }: VersionSelectProps) {
  const router = useRouter()
  return (
    <label className="relative inline-flex shrink-0 items-center">
      <span className="sr-only">Documentation version</span>
      <select
        className="cursor-pointer appearance-none rounded-md bg-transparent py-1.5 ps-2 pe-6 text-sm font-medium hover:bg-fd-accent focus-visible:outline-2 focus-visible:outline-fd-primary"
        value={current}
        onChange={(event) => router.push(event.target.value)}
      >
        {choices.map(({ url, label }) => (
          <option
            key={url}
            value={url}
          >
            {label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute end-1.5 size-3.5"
      />
    </label>
  )
}
